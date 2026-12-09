import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { getOrCreateReferralCode, getReferralStatsForUser } from '@/lib/referrals/service'

export const dynamic = 'force-dynamic'

/**
 * Owner-only endpoint returning the authenticated user's personal referral code
 * and pairing/vesting summary (spec 018 FR-018-08, T019).
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 })
  }

  const codeRow = await getOrCreateReferralCode(payload, Number(user.id))
  const stats = await getReferralStatsForUser(payload, Number(user.id))
  return NextResponse.json(
    {
      code: codeRow.code,
      status: codeRow.status,
      expiresAt: codeRow.expiresAt,
      stats,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}
