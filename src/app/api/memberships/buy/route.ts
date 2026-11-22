import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

/**
 * GET /api/memberships/buy?versionId=… (spec 016 FR-1604): convenience entry —
 * auth gate → creates the package checkout session server-side → 302 to the
 * hosted Stripe page (or the e2e fake URL). Guests bounce to login.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  const origin = req.nextUrl.origin
  if (!user) {
    return NextResponse.redirect(`${origin}/login?redirect=/memberships`, 302)
  }
  const versionId = Number(req.nextUrl.searchParams.get('versionId'))
  if (!Number.isInteger(versionId) || versionId <= 0) {
    return NextResponse.redirect(`${origin}/memberships?purchase=invalid`, 302)
  }
  const version = await payload.findByID({
    collection: 'plan-versions',
    id: versionId,
    depth: 1,
    overrideAccess: true,
  })
  const plan = version.plan as unknown as Record<string, unknown> | null
  const priceMinor = Number(version.priceMinor ?? 0)
  const visitsCount = Number(version.visitsCount ?? 0)
  if (!plan || plan.grantSource !== 'package' || plan.active !== true || priceMinor <= 0 || visitsCount <= 0) {
    return NextResponse.redirect(`${origin}/memberships?purchase=unavailable`, 302)
  }
  const { stripeGateway } = await import('@/lib/payments/stripeGateway')
  try {
    const createCheckout = stripeGateway.createPackageCheckoutSession
    if (!createCheckout) {
      return NextResponse.redirect(`${origin}/memberships?purchase=failed`, 302)
    }
    const session = await createCheckout({
      planVersionId: versionId,
      clientId: Number(user.id),
      priceMinor,
      currency: String(version.currency ?? 'USD'),
      title: String(plan.title ?? 'Package'),
    })
    return NextResponse.redirect(session.url, 302)
  } catch (err) {
    payload.logger.error({ err, message: 'membership buy redirect failed' })
    return NextResponse.redirect(`${origin}/memberships?purchase=failed`, 302)
  }
}
