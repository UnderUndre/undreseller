import { sql } from '@payloadcms/db-postgres'
import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { hasMinimumRole } from '@/access/roles'
import { getFeatureSettings } from '@/globals/FeatureSettings'
import { emitTelemetryEvent } from '@/lib/ops/telemetry'
import { stripeGateway } from '@/lib/payments/stripeGateway'

export const dynamic = 'force-dynamic'

/**
 * Staff-issued Payment Links for tips & add-ons (spec 018 FR-018-10).
 * - Requires OPERATOR+ role (403 otherwise)
 * - Strictly offline-only: rejects orders without a bookable product (`FIAT_NOT_ALLOWED_FOR_DIGITAL`)
 * - Requires Completed Visit (`slot_reservations.visit_closed_at IS NOT NULL`)
 * - Enforces `amountMinor <= FeatureSettings.paymentLinkMaxMinor`
 * - Idempotent on `(order_id, kind)`: identical replay returns existing link; mismatched replay returns 409
 * - 24h TTL + AuditEvents entry
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  if (!user || !hasMinimumRole(user.roles, 'OPERATOR')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 })
  }

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }

  const orderId = Number(body.orderId)
  const kind = body.kind === 'tip' || body.kind === 'add_on' ? body.kind : null
  const amountMinor = Number(body.amountMinor)
  const currency =
    typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : 'USD'

  if (!Number.isInteger(orderId) || orderId <= 0 || !kind) {
    return NextResponse.json({ error: 'INVALID_REQUEST' }, { status: 422 })
  }
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
    return NextResponse.json({ error: 'INVALID_AMOUNT' }, { status: 422 })
  }
  if (!/^[A-Z]{3}$/.test(currency)) {
    return NextResponse.json({ error: 'INVALID_CURRENCY' }, { status: 422 })
  }

  const settings = await getFeatureSettings(payload)
  if (amountMinor > settings.paymentLinkMaxMinor) {
    return NextResponse.json(
      {
        error: 'AMOUNT_OVER_LIMIT',
        maxMinor: settings.paymentLinkMaxMinor,
      },
      { status: 422 },
    )
  }

  const db: any = payload.db

  // Check reservation & offline-only classifier
  const slotRes = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT sr.id, sr.item_id, sr.visit_closed_at
      FROM slot_reservations sr
      WHERE sr.order_id = ${orderId}
      LIMIT 1
    `,
  })
  const slot = slotRes.rows?.[0] as
    | { id: number; item_id: string | null; visit_closed_at: string | null }
    | undefined

  if (!slot) {
    return NextResponse.json(
      { error: 'FIAT_NOT_ALLOWED_FOR_DIGITAL', message: 'Payment links are restricted to offline bookable services' },
      { status: 422 },
    )
  }

  if (slot.item_id) {
    const prod = (await payload
      .findByID({ collection: 'products', id: String(slot.item_id), depth: 0, overrideAccess: true })
      .catch(() => null)) as unknown as { bookable?: boolean; title?: string } | null
    if (!prod || prod.bookable !== true) {
      return NextResponse.json(
        { error: 'FIAT_NOT_ALLOWED_FOR_DIGITAL', message: 'Digital or non-bookable products cannot use fiat payment links' },
        { status: 422 },
      )
    }
  }

  if (!slot.visit_closed_at) {
    return NextResponse.json(
      { error: 'VISIT_NOT_COMPLETED', message: 'Payment links can only be issued after a completed visit' },
      { status: 422 },
    )
  }

  // Idempotency check on (order_id, kind)
  const existing = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT id, amount_minor, currency, stripe_payment_link_id, url, status, expires_at
      FROM payment_links
      WHERE order_id = ${orderId} AND kind = ${kind}
      LIMIT 1
    `,
  })
  const existingRow = existing.rows?.[0] as
    | {
        id: number
        amount_minor: number
        currency: string
        stripe_payment_link_id: string
        url: string
        status: string
        expires_at: string
      }
    | undefined

  if (existingRow) {
    if (
      Number(existingRow.amount_minor) === amountMinor &&
      String(existingRow.currency).toUpperCase() === currency
    ) {
      return NextResponse.json(
        {
          id: Number(existingRow.id),
          url: String(existingRow.url),
          status: String(existingRow.status),
          expiresAt: new Date(existingRow.expires_at).toISOString(),
          deduped: true,
        },
        { status: 200 },
      )
    }
    return NextResponse.json(
      { error: 'PAYMENT_LINK_CONFLICT', message: 'A payment link with different parameters already exists for this order and kind' },
      { status: 409 },
    )
  }

  if (!stripeGateway.createPaymentLink) {
    return NextResponse.json({ error: 'GATEWAY_UNSUPPORTED' }, { status: 502 })
  }

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
  const title = kind === 'tip' ? `Tip for order #${orderId}` : `Add-on for order #${orderId}`
  const createdLink = await stripeGateway.createPaymentLink({
    orderId,
    kind,
    amountMinor,
    currency,
    title,
    expiresAt,
  })

  const inserted = await db.drizzle.transaction(async (trx: any) => {
    const ins = await trx.execute(sql`
      INSERT INTO payment_links (
        order_id, kind, amount_minor, currency, stripe_payment_link_id, url,
        status, created_by_user_id, expires_at, created_at, updated_at
      )
      VALUES (
        ${orderId}, ${kind}, ${amountMinor}, ${currency}, ${createdLink.id}, ${createdLink.url},
        'ACTIVE', ${Number(user.id)}, ${expiresAt.toISOString()}::timestamptz, now(), now()
      )
      RETURNING id
    `)
    const linkId = Number((ins.rows[0] as { id: number }).id)

    await trx.execute(sql`
      INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
      VALUES (
        'payment_link.created',
        ${String(user.id)},
        'ORDER',
        ${String(orderId)},
        ${JSON.stringify({ linkId, kind, amountMinor, currency })}::jsonb,
        now(),
        now()
      )
    `)
    return linkId
  })

  emitTelemetryEvent(payload, 'payment_link.created', {
    linkId: inserted,
    orderId,
    kind,
    amountMinor,
  })

  return NextResponse.json(
    {
      id: inserted,
      url: createdLink.url,
      status: 'ACTIVE',
      expiresAt: expiresAt.toISOString(),
      deduped: false,
    },
    { status: 201 },
  )
}
