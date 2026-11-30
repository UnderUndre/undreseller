import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'
import { getServerSideURL } from '@/utilities/getURL'

import { checkRateLimit, clientIpFrom } from '@/lib/security/rateLimiter'

/**
 * Package purchase — Wave 1 (spec 016 FR-1604, contracts §1):
 * authenticated client picks a CURRENT active package version; we mint a
 * Stripe Checkout session (mode=payment) carrying purchase metadata. The GRANT
 * is coded in the webhook dispatcher (fix AG-F1: payment_intent.succeeded /
 * checkout.session.completed with `membership_purchase` metadata → membership
 * + grant) — money and credits can never diverge because fulfillment happens
 * only on the verified gateway event. Subscription purchases are Wave 2
 * (XIV gate) and are rejected here.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  // Origin check (FR-1713): reject cross-origin requests
  const origin = req.headers.get('origin')
  const siteUrl = getServerSideURL().replace(/\/$/, '')
  if (origin && origin !== siteUrl) {
    return NextResponse.json({ error: 'ORIGIN_FORBIDDEN' }, { status: 403 })
  }

  const ip = clientIpFrom(req)
  const rl = checkRateLimit(ip ? `memberships-purchase:${ip}` : null)
  if (!rl.allowed) {
    return NextResponse.json({ error: 'RATE_LIMITED', retryAfterSec: rl.retryAfterSec }, { status: 429 })
  }

  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401 })
  }

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const planVersionId = body.planVersionId
  if (typeof planVersionId !== 'string' && typeof planVersionId !== 'number') {
    return NextResponse.json({ error: 'VALIDATION_FAILED' }, { status: 400 })
  }

  let version: { id: number; plan: unknown; visitsCount: unknown; priceMinor: unknown; currency: unknown } | null = null
  try {
    version = await payload.findByID({
      collection: 'plan-versions',
      id: Number(planVersionId),
      depth: 1,
      overrideAccess: true,
    }) as { id: number; plan: unknown; visitsCount: unknown; priceMinor: unknown; currency: unknown } | null
  } catch (err) {
    // Payload throws on not found - check error name/message
    if (err instanceof Error && (err.name === 'NotFound' || err.message.includes('Not Found') || err.message.includes('not found'))) {
      return NextResponse.json({ error: 'PLAN_VERSION_NOT_FOUND' }, { status: 404 })
    }
    throw err
  }
  if (!version) {
    return NextResponse.json({ error: 'PLAN_VERSION_NOT_FOUND' }, { status: 404 })
  }
  const plan = version.plan as Record<string, unknown> | null
  if (!plan) {
    return NextResponse.json({ error: 'PLAN_NOT_FOUND' }, { status: 404 })
  }
  const currentVersionId = Number((plan.currentVersion as { id?: number } | undefined)?.id ?? 0)
  if (currentVersionId !== Number(version.id)) {
    return NextResponse.json({ error: 'PLAN_VERSION_SUPERSEDED' }, { status: 409 })
  }
  if (plan.active !== true) {
    return NextResponse.json({ error: 'PLAN_INACTIVE' }, { status: 409 })
  }
  if (plan.grantSource === 'subscription') {
    // Wave 2 gate (Constitution XIV): not purchasable until the W1 pilot passes.
    return NextResponse.json({ error: 'SUBSCRIPTION_NOT_AVAILABLE' }, { status: 409 })
  }
  const visitsCount = Number(version.visitsCount ?? 0)
  const priceMinor = Number(version.priceMinor ?? 0)
  if (visitsCount <= 0 || priceMinor <= 0) {
    return NextResponse.json({ error: 'VALIDATION_FAILED' }, { status: 422 })
  }

  const { stripeGateway } = await import('@/lib/payments/stripeGateway')
  try {
    const createCheckout = stripeGateway.createPackageCheckoutSession
    if (!createCheckout) {
      return NextResponse.json({ error: 'PAYMENT_INIT_FAILED' }, { status: 502 })
    }
    const session = await createCheckout({
      planVersionId: Number(version.id),
      clientId: Number(user.id),
      priceMinor,
      currency: String(version.currency ?? 'USD'),
      title: String(plan.title ?? 'Package'),
    })
    return NextResponse.json({ type: 'package', checkoutUrl: session.url }, { status: 201 })
  } catch (err) {
    payload.logger.error({ err, message: 'package checkout session creation failed' })
    return NextResponse.json({ error: 'PAYMENT_INIT_FAILED' }, { status: 502 })
  }
}
