import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import {
  updateUserMessagingConsentByEmail,
  verifyUnsubscribeToken,
} from '@/lib/consent/messaging'

export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }

  const token = typeof body.token === 'string' ? body.token.trim() : ''
  const channel = body.channel === 'all' ? 'all' : 'email'
  const email = verifyUnsubscribeToken(token)
  if (!email) {
    return NextResponse.json({ error: 'INVALID_TOKEN' }, { status: 400 })
  }

  const payload = await getPayload({ config: configPromise })
  const result = await updateUserMessagingConsentByEmail(payload, email, {
    type: 'opt_out',
    channel,
  })
  return NextResponse.json({ ok: true, consent: result.consent }, { status: 200 })
}
