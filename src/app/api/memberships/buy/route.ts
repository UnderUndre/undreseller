import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

/**
 * GET /api/memberships/buy?versionId=… (spec 016 FR-1604, FR-1713):
 * convenience entry — validates the version and redirects to the memberships
 * page with the versionId pre-selected (locale preserved). The actual purchase
 * is initiated via explicit "Buy" button → POST /api/memberships/purchase.
 * Guests bounce to login with redirect back.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  // Extract locale from pathname (e.g., /en/memberships/buy -> 'en')
  const pathname = req.nextUrl.pathname
  const localeMatch = pathname.match(/^\/([a-z]{2})\//)
  const locale = localeMatch?.[1] ?? 'en'
  const origin = req.nextUrl.origin
  const basePath = `/${locale}`

  if (!user) {
    return NextResponse.redirect(`${origin}${basePath}/login?redirect=${basePath}/memberships`, 302)
  }
  const versionId = Number(req.nextUrl.searchParams.get('versionId'))
  if (!Number.isInteger(versionId) || versionId <= 0) {
    return NextResponse.redirect(`${origin}${basePath}/memberships?purchase=invalid`, 302)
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
    return NextResponse.redirect(`${origin}${basePath}/memberships?purchase=unavailable`, 302)
  }
  // Redirect to memberships page with versionId highlighted (FR-1713)
  return NextResponse.redirect(`${origin}${basePath}/memberships?versionId=${versionId}`, 302)
}
