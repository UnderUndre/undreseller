import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { redeemReferralCode, ReferralError } from '@/lib/referrals/service'
import { checkRateLimit, clientIpFrom } from '@/lib/security/rateLimiter'

export async function POST(req: NextRequest): Promise<NextResponse> {
  const ip = clientIpFrom(req)
  const rl = checkRateLimit(ip ? `referral-redeem:${ip}` : 'referral-redeem:unknown', 20, 60 * 60 * 1000)
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'RATE_LIMITED', retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    )
  }

  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  if (!user || !user.email) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 })
  }

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }

  const code = typeof body.code === 'string' ? body.code.trim() : ''
  if (!code || code.length > 32) {
    return NextResponse.json({ error: 'CODE_INVALID' }, { status: 422 })
  }

  try {
    const out = await redeemReferralCode(payload, {
      code,
      refereeUserId: Number(user.id),
      refereeEmail: user.email,
    })
    return NextResponse.json(out, { status: 200 })
  } catch (err) {
    if (err instanceof ReferralError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json({ error: 'INTERNAL' }, { status: 500 })
  }
}
