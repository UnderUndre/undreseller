import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { claimGiftCardByCode, GiftCardError } from '@/lib/giftCards/service'
import { checkRateLimit, clientIpFrom } from '@/lib/security/rateLimiter'

const REDEEM_LIMIT_PER_HOUR = 10
const REDEEM_WINDOW_MS = 60 * 60 * 1000

/**
 * Claim a gift card by its 128-bit code (`ISSUED → ACTIVE`).
 * Rate-limited to 10 attempts/hour/IP per spec 018 FR-018-07.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const ip = clientIpFrom(req)
  const rl = checkRateLimit(
    ip ? `giftcard-redeem:${ip}` : 'giftcard-redeem:unknown',
    REDEEM_LIMIT_PER_HOUR,
    REDEEM_WINDOW_MS,
  )
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'RATE_LIMITED', retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    )
  }

  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 })
  }

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }

  const code = typeof body.code === 'string' ? body.code.trim() : ''
  if (!code || code.length > 64) {
    return NextResponse.json({ error: 'CODE_INVALID' }, { status: 400 })
  }

  try {
    const claimed = await claimGiftCardByCode(payload, {
      code,
      userId: Number(user.id),
    })
    return NextResponse.json(claimed, { status: 200 })
  } catch (err) {
    if (err instanceof GiftCardError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json({ error: 'INTERNAL' }, { status: 500 })
  }
}
