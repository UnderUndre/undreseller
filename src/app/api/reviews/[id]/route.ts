import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { hasMinimumRole } from '@/access/roles'
import { deleteReview, moderateReview, ReviewError } from '@/lib/reviews/service'

export const dynamic = 'force-dynamic'

/**
 * PATCH /api/reviews/[id] — OWNER-only moderation (`PUBLISHED` | `REJECTED`).
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await context.params
  const reviewId = Number(id)
  if (!Number.isInteger(reviewId) || reviewId <= 0) {
    return NextResponse.json({ error: 'INVALID_ID' }, { status: 400 })
  }

  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  if (!user || !hasMinimumRole(user.roles, 'OWNER')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 })
  }

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }

  const status = body.status === 'PUBLISHED' || body.status === 'REJECTED' ? body.status : null
  if (!status) {
    return NextResponse.json({ error: 'INVALID_STATUS' }, { status: 422 })
  }

  try {
    const out = await moderateReview(payload, {
      reviewId,
      status,
      moderationNote: typeof body.moderationNote === 'string' ? body.moderationNote : null,
      actorId: String(user.id),
    })
    return NextResponse.json(out, { status: 200 })
  } catch (err) {
    if (err instanceof ReviewError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json({ error: 'INTERNAL' }, { status: 500 })
  }
}

/**
 * DELETE /api/reviews/[id] — Author self-delete or OWNER delete.
 */
export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await context.params
  const reviewId = Number(id)
  if (!Number.isInteger(reviewId) || reviewId <= 0) {
    return NextResponse.json({ error: 'INVALID_ID' }, { status: 400 })
  }

  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 })
  }

  const deleted = await deleteReview(payload, {
    reviewId,
    userId: Number(user.id),
    isOwner: hasMinimumRole(user.roles, 'OWNER'),
  })
  if (!deleted) {
    return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 })
  }
  return NextResponse.json({ deleted: true }, { status: 200 })
}
