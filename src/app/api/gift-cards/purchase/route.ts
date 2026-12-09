import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { initiateGiftCardPurchase } from '@/lib/giftCards/purchase'
import { GiftCardError } from '@/lib/giftCards/service'

export async function POST(req: NextRequest): Promise<NextResponse> {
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

  const amountMinor = typeof body.amountMinor === 'number' ? Math.floor(body.amountMinor) : 0
  const currency = typeof body.currency === 'string' ? body.currency : 'USD'
  const recipientEmail =
    typeof body.recipientEmail === 'string' && body.recipientEmail.includes('@')
      ? body.recipientEmail.trim()
      : null
  const regionCode = typeof body.regionCode === 'string' ? body.regionCode : undefined

  try {
    const out = await initiateGiftCardPurchase(payload, {
      buyerUserId: Number(user.id),
      buyerEmail: user.email,
      amountMinor,
      currency,
      recipientEmail,
      regionCode,
    })
    return NextResponse.json(out, { status: 201 })
  } catch (err) {
    if (err instanceof GiftCardError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json({ error: 'INTERNAL' }, { status: 500 })
  }
}
