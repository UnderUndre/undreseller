import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { BookingError, createBooking } from '@/lib/booking/bookingService'
import { hashToken } from '@/lib/booking/tokens'
import { compositeIdempotencySeed, deriveComposite } from '@/lib/booking/compositeService'
import { resolveAvailability } from '@/lib/availability/resolver'
import {
  createIntent,
  IntentError,
  verifyIntentBooking,
} from '@/lib/booking/intentService'
import {
  computeTrustToken,
  trustCookieAttributes,
  TRUST_COOKIE_NAME,
  verifyTrustToken,
} from '@/lib/booking/trustCookie'
import { isBlacklisted } from '@/lib/telegram/blacklist'
import { auditHoneypotHit, honeypotFilled } from '@/lib/security/honeypot'
import { checkRateLimit, clientIpFrom } from '@/lib/security/rateLimiter'

/**
 * Public booking endpoint, two-phase trust gate (spec 007 FR-702, research D3):
 * - no intentId  → phase 1: validate + composite RL (F3) → BookingIntent + OTP
 *   email → 202. A valid trust cookie for the SAME email skips the OTP phase
 *   entirely (F1) → direct 201.
 * - intentId+otp → phase 2: verify (attempts ≤ 5 → dead) → ALL booking params
 *   hydrate from the DB intent (F5) → createBooking → CAS consumed after
 *   success (F4) → 201 + trust cookie mint.
 * - intentId without otp → 400 (resend has its own endpoint).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const ip = clientIpFrom(req)
  const rl = checkRateLimit(ip ? `booking:${ip}` : null)
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'RATE_LIMITED', retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    )
  }

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }

  const payload = await getPayload({ config: configPromise })

  // Honeypot (FR-703): a filled hidden field = bot → silent 200, zero effects.
  if (honeypotFilled(body)) {
    await auditHoneypotHit(payload, 'booking')
    return NextResponse.json({ ok: true }, { status: 200 })
  }

  const productId = typeof body.productId === 'string' ? body.productId : null
  // 014 FR-1402 (composite intake): `items` is an array of product ids (1..6).
  // Mutual exclusion (fix AG-F5/contract §1): `productId` AND `items` together
  // → 400 — one canonical entry point per request.
  const rawItems = body.items
  const items =
    rawItems === undefined || rawItems === null
      ? null
      : Array.isArray(rawItems) && rawItems.every((v) => typeof v === 'string' && v.length > 0)
        ? (rawItems as string[])
        : null
  if (rawItems !== undefined && rawItems !== null && items === null) {
    return NextResponse.json(
      { error: 'VALIDATION_FAILED', message: 'items must be an array of product ids' },
      { status: 400 },
    )
  }
  if (items !== null && (items.length === 0 || items.length > 6)) {
    return NextResponse.json(
      { error: 'VALIDATION_FAILED', message: 'items must contain 1..6 product ids' },
      { status: 400 },
    )
  }
  if (productId && items !== null) {
    return NextResponse.json(
      { error: 'VALIDATION_FAILED', message: 'pass either productId or items, not both' },
      { status: 400 },
    )
  }
  const start = typeof body.start === 'string' ? body.start : null
  const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : ''
  const customerPhone = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : ''
  const customerEmail = typeof body.customerEmail === 'string' ? body.customerEmail.trim() : ''
  const resourceId = typeof body.resourceId === 'string' ? body.resourceId : undefined
  const intentId = typeof body.intentId === 'string' ? body.intentId : null
  const otp = typeof body.otp === 'string' ? body.otp : null
  // 008 T812 (F-BE-02): a client-supplied idempotencyKey is IGNORED — the key
  // is server-derived (verified email + product + start) so that sequential or
  // guessed keys can never resolve another customer's booking. Spec 003
  // FR-301 (review F7) still holds: paymentMode is equally unread.
  void body.idempotencyKey
  // Spec 003 FR-301 (review F7) still holds: a client-supplied paymentMode is
  // ignored by design. In phase 2 EVERY param comes from the DB intent (F5) —
  // nothing in this body can influence the booked slot or customer data
  // (spec 014: the composite basket hydrates from `booking_intents.items_json`).

  // ---- Phase 2: intentId + otp -------------------------------------------
  if (intentId) {
    if (!otp) {
      return NextResponse.json(
        { error: 'VALIDATION_FAILED', required: ['otp'], hint: 'POST /api/booking/resend for a new code' },
        { status: 400 },
      )
    }
    try {
      const result = await verifyIntentBooking(payload, { intentId, otp })
      const res = bookingResponse(result.booking, 201)
      // F1: mint the trust cookie on a verified booking (both fresh and
      // replayed — the replay re-proved email ownership above).
      res.cookies.set(TRUST_COOKIE_NAME, computeTrustToken(result.email), trustCookieAttributes())
      return res
    } catch (err: unknown) {
      return errorResponse(err)
    }
  }

  // ---- Phase 1: no intentId ----------------------------------------------
  if ((!productId && items === null) || !start || !customerName || !customerPhone || !customerEmail) {
    return NextResponse.json(
      {
        error: 'VALIDATION_FAILED',
        required: ['productId | items', 'start', 'customerName', 'customerPhone', 'customerEmail'],
      },
      { status: 400 },
    )
  }
  if (customerName.length > 200 || customerPhone.length > 50) {
    return NextResponse.json({ error: 'VALIDATION_FAILED' }, { status: 400 })
  }
  let customerNotes: string | null = null
  if (body.customerNotes !== undefined && body.customerNotes !== null) {
    if (typeof body.customerNotes !== 'string') {
      return NextResponse.json({ error: 'VALIDATION_FAILED' }, { status: 400 })
    }
    const trimmedNotes = body.customerNotes.trim()
    if (trimmedNotes.length > 2000) {
      return NextResponse.json({ error: 'VALIDATION_FAILED' }, { status: 400 })
    }
    customerNotes = trimmedNotes.length > 0 ? trimmedNotes : null
  }

  // F1 trust cookie: valid cookie for the SAME email → skip the OTP phase.
  // A valid cookie authorizes ONLY its own email — mismatch → OTP flow.
  const trust = verifyTrustToken(req.cookies.get(TRUST_COOKIE_NAME)?.value)
  if (trust && trust.email === customerEmail) {
    try {
      if (await isBlacklisted(payload, { phone: customerPhone })) {
        return NextResponse.json({ error: 'BLACKLISTED', message: 'This phone is not allowed to book' }, { status: 403 })
      }
      // 008 T821 (SEC-A-08): Grid validation on the trust-cookie fast path too!
      // Arbitrary/unverified slots or non-active resources cannot bypass the grid.
      // 014 FR-1403 (fix AG-F3.1): the composite basket is derived SERVER-SIDE
      // and validated against the container grid (Σ duration + max buffers).
      const startIso = new Date(start).toISOString()
      const date = startIso.slice(0, 10)
      const bookingItemIds = items ?? [productId as string]

      let compositeOverride: { durationMin: number; bufferBeforeMin: number; bufferAfterMin: number } | undefined
      if (items !== null) {
        const docs = await payload.find({
          collection: 'products',
          where: { id: { in: bookingItemIds } },
          limit: 6,
          overrideAccess: true,
          depth: 0,
        })
        const byId = new Map<string, Record<string, unknown>>(
          docs.docs.map((d) => [String(d.id), d as unknown as Record<string, unknown>]),
        )
        const rows = bookingItemIds.map((id) => {
          const d = (byId.get(String(id)) ?? {}) as Record<string, unknown>
          return {
            id: String(id),
            title: (d.title as string) ?? '',
            durationMin: (d.durationMin as number) ?? 0,
            priceInUSD: (d.priceInUSD as number) ?? 0,
            depositAmount: (d.depositAmount as number) ?? 0,
            addOn: d.addOn === true,
            paymentMode: (d.paymentMode as string) ?? 'NONE',
            bufferBeforeMin: (d.bufferBeforeMin as number) ?? 0,
            bufferAfterMin: (d.bufferAfterMin as number) ?? 0,
            outCallEnabled: d.outCallEnabled === true,
          }
        })
        // Legacy parity (fix AG-F5.2): a single-item basket keeps the old codes.
        if (bookingItemIds.length === 1) {
          const doc = byId.get(String(bookingItemIds[0]))
          if (!doc) return NextResponse.json({ error: 'SERVICE_NOT_FOUND' }, { status: 404 })
          if (doc.bookable !== true) return NextResponse.json({ error: 'SERVICE_NOT_BOOKABLE' }, { status: 422 })
        }
        const derived = deriveComposite(bookingItemIds, rows)
        if (!derived.ok) {
          return NextResponse.json({ error: derived.code, message: derived.message }, { status: 422 })
        }
        compositeOverride = {
          durationMin: derived.composite.totalDurationMin,
          bufferBeforeMin: derived.composite.bufferBeforeMin,
          bufferAfterMin: derived.composite.bufferAfterMin,
        }
      }

      const grid = await resolveAvailability(payload, {
        productId: compositeOverride ? bookingItemIds[0] : (productId as string),
        date,
        resourceId: resourceId ? String(resourceId) : undefined,
        now: new Date(),
        composite: compositeOverride,
      })
      if (!grid.ok) {
        if (grid.code === 'SERVICE_NOT_FOUND') return NextResponse.json({ error: 'SERVICE_NOT_FOUND' }, { status: 404 })
        if (grid.code === 'SERVICE_NOT_BOOKABLE') return NextResponse.json({ error: 'SERVICE_NOT_BOOKABLE' }, { status: 422 })
        return NextResponse.json({ error: 'RESOURCE_NOT_FOUND' }, { status: 422 })
      }
      const slot = grid.slots.find((s) => s.start === startIso)
      if (!slot) {
        return NextResponse.json({ error: 'SLOT_NOT_AVAILABLE', message: 'The requested time is not an available slot' }, { status: 422 })
      }

      const channel =
        body.channel === 'telegram' || body.channel === 'embed'
          ? (body.channel as 'telegram' | 'embed')
          : 'web'
      const locale = body.locale === 'en' ? 'en' : 'ru'
      const intakeResponses =
        body.intakeResponses && typeof body.intakeResponses === 'object' && !Array.isArray(body.intakeResponses)
          ? (body.intakeResponses as Record<string, unknown>)
          : null
      const messagingOptIn = body.messagingOptIn === true

      const serverIdempotencyKey = hashToken(
        `booking-idem:${customerEmail}:${compositeIdempotencySeed(bookingItemIds)}:${startIso}`,
      )
      const result = await createBooking(payload, {
        productId: bookingItemIds[0],
        items: items ?? undefined,
        resourceId: grid.resourceId,
        start,
        customerName,
        customerPhone,
        customerEmail,
        customerNotes,
        idempotencyKey: serverIdempotencyKey,
        clientIp: ip,
        channel,
        locale,
        intakeResponses,
        messagingOptIn,
      })
      const res = bookingResponse(result, 201)
      // Sliding window: every verified booking re-issues the cookie (F1).
      res.cookies.set(TRUST_COOKIE_NAME, computeTrustToken(customerEmail), trustCookieAttributes())
      return res
    } catch (err: unknown) {
      return errorResponse(err)
    }
  }

  // OTP path: create the intent (composite RL F3 + future/grid guard + cap
  // live intents per email live inside the service).
  try {
    const intent = await createIntent(payload, {
      productId: items !== null ? items[0] : (productId as string),
      items: items ?? undefined,
      start,
      customerName,
      customerPhone,
      customerEmail,
      customerNotes,
      resourceId,
      ip: ip!,
    })
    return NextResponse.json(
      {
        intentId: String(intent.intentId),
        expiresAt: intent.expiresAt,
        emailSent: intent.emailSent,
      },
      { status: 202 },
    )
  } catch (err: unknown) {
    return errorResponse(err)
  }
}

function bookingResponse(
  result: Awaited<ReturnType<typeof createBooking>>,
  status: number,
): NextResponse {
  return NextResponse.json(
    {
      reservationId: result.reservationId,
      orderId: result.orderId,
      accessToken: result.accessToken,
      cancelToken: result.cancelToken,
      rescheduleToken: result.rescheduleToken,
      status: result.status,
      scheduleVersion: result.scheduleVersion,
      // 014 FR-1402/1404 (additive, fix AG-F2): itemized basket + container
      // duration + the FULL basket cost as a derived value — `orders.amount`
      // itself stays the 003/012 chargeable canon and is not re-exposed here.
      ...(result.items ? { items: result.items, totalDurationMin: result.totalDurationMin } : {}),
      ...(result.totalPriceInUSD !== undefined ? { totalPriceInUSD: result.totalPriceInUSD } : {}),
      ...(result.totalDepositInUSD !== undefined ? { totalDepositInUSD: result.totalDepositInUSD } : {}),
      payment: {
        mode: result.paymentMode,
        paymentIntentId: result.paymentIntentId ?? null,
        clientSecret: result.clientSecret ?? null,
      },
    },
    { status },
  )
}

function errorResponse(err: unknown): NextResponse {
  if (err instanceof IntentError) {
    const headers = err.retryAfterSec ? { 'Retry-After': String(err.retryAfterSec) } : undefined
    return NextResponse.json(
      { error: err.code, message: err.message, ...(err.retryAfterSec ? { retryAfterSec: err.retryAfterSec } : {}) },
      { status: err.status, headers },
    )
  }
  if (err instanceof BookingError) {
    return NextResponse.json({ error: err.code, message: err.message }, { status: err.status })
  }
  const pgCode = (err as { code?: string }).code
  if (pgCode === '23505') {
    return NextResponse.json({ error: 'DUPLICATE_IDEMPOTENCY_KEY' }, { status: 409 })
  }
  return NextResponse.json({ error: 'INTERNAL' }, { status: 500 })
}
