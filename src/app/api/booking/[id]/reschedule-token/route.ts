import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { BookingError, issueRescheduleToken } from '@/lib/booking/bookingService'
import { verifyCancelToken } from '@/lib/booking/cancelValidation'

/**
 * Cancel-intercept reschedule bridge (spec 018 FR-018-06, T021):
 * Verifies the customer's unconsumed cancelToken WITHOUT consuming it, then
 * mints a fresh rescheduleToken so the customer can jump straight into the
 * reschedule flow instead of cancelling.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await context.params
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }

  const cancelToken = typeof body.cancelToken === 'string' ? body.cancelToken.trim() : ''
  if (!id || !cancelToken) {
    return NextResponse.json({ error: 'VALIDATION_FAILED' }, { status: 400 })
  }

  const payload = await getPayload({ config: configPromise })
  const verified = await verifyCancelToken(payload, id, cancelToken)
  if (!verified || !verified.valid) {
    return NextResponse.json({ error: 'INVALID_TOKEN' }, { status: 403 })
  }
  if (verified.status === 'RELEASED') {
    return NextResponse.json({ error: 'BOOKING_NOT_ACTIVE' }, { status: 422 })
  }

  try {
    const minted = await issueRescheduleToken(payload, {
      reservationId: id,
      actorId: 'CUSTOMER_CANCEL_INTERCEPT',
    })
    return NextResponse.json(
      {
        reservationId: minted.reservationId,
        rescheduleToken: minted.rescheduleToken,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (err) {
    if (err instanceof BookingError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json({ error: 'INTERNAL' }, { status: 500 })
  }
}
