import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { listPublishedReviews, ReviewError, submitReview } from '@/lib/reviews/service'

export const dynamic = 'force-dynamic'

/**
 * GET /api/reviews?product=<id> — public list of PUBLISHED reviews (zero PII).
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const productId = Number(req.nextUrl.searchParams.get('product'))
  if (!Number.isInteger(productId) || productId <= 0) {
    return NextResponse.json({ error: 'INVALID_PRODUCT' }, { status: 400 })
  }
  const payload = await getPayload({ config: configPromise })
  const data = await listPublishedReviews(payload, productId)
  return NextResponse.json(data, { status: 200 })
}

/**
 * POST /api/reviews — authenticated customer submits a verified-visit review (starts PENDING).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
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

  const reservationId = Number(body.reservationId)
  const rating = Number(body.rating)
  const text = typeof body.text === 'string' ? body.text : ''

  if (!Number.isInteger(reservationId) || reservationId <= 0) {
    return NextResponse.json({ error: 'INVALID_RESERVATION' }, { status: 422 })
  }

  try {
    const out = await submitReview(payload, {
      reservationId,
      authorUserId: Number(user.id),
      rating,
      text,
    })
    return NextResponse.json(out, { status: 201 })
  } catch (err) {
    if (err instanceof ReviewError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json({ error: 'INTERNAL' }, { status: 500 })
  }
}
