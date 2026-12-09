import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { emitTelemetryEvent } from '@/lib/ops/telemetry'

export class ReviewError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export interface PublishedReviewDTO {
  id: number
  rating: number
  text: string
  publishedAt: string
}

export async function submitReview(
  payload: Payload,
  input: {
    reservationId: number
    authorUserId: number
    rating: number
    text?: string | null
  },
): Promise<{ id: number; status: 'PENDING' }> {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    throw new ReviewError('INVALID_RATING', 422, 'Rating must be an integer between 1 and 5')
  }
  const cleanText = typeof input.text === 'string' ? input.text.trim() : ''
  if (cleanText.length > 1000) {
    throw new ReviewError('TEXT_TOO_LONG', 422, 'Review text must not exceed 1000 characters')
  }

  const db: any = payload.db
  const slotRes = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT sr.id, sr.item_id, sr.visit_closed_at, o.customer_id
      FROM slot_reservations sr
      JOIN orders o ON o.id = sr.order_id
      WHERE sr.id = ${input.reservationId}
      LIMIT 1
    `,
  })
  const slot = slotRes.rows?.[0] as
    | { id: number; item_id: string | null; visit_closed_at: string | null; customer_id: number | null }
    | undefined

  if (!slot) {
    throw new ReviewError('RESERVATION_NOT_FOUND', 404, 'Reservation not found')
  }
  if (Number(slot.customer_id) !== Number(input.authorUserId)) {
    throw new ReviewError('FORBIDDEN', 403, 'You can only review your own completed visits')
  }
  if (!slot.visit_closed_at) {
    throw new ReviewError('VISIT_NOT_COMPLETED', 422, 'Reviews are only accepted after a completed visit')
  }

  const productId = Number(slot.item_id)
  if (!Number.isInteger(productId) || productId <= 0) {
    throw new ReviewError('PRODUCT_NOT_FOUND', 404, 'Service product not found')
  }

  const product = (await payload
    .findByID({ collection: 'products', id: String(productId), depth: 0, overrideAccess: true })
    .catch(() => null)) as unknown as { reviewsEnabled?: boolean } | null
  if (!product || product.reviewsEnabled !== true) {
    throw new ReviewError('REVIEWS_DISABLED', 422, 'Reviews are not enabled for this service')
  }

  const dup = await db.execute({
    drizzle: db.drizzle,
    sql: sql`SELECT id FROM reviews WHERE reservation_id = ${input.reservationId} LIMIT 1`,
  })
  if ((dup.rows?.length ?? 0) > 0) {
    throw new ReviewError('ALREADY_REVIEWED', 409, 'A review has already been submitted for this visit')
  }

  const inserted = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      INSERT INTO reviews (
        reservation_id, product_id, author_user_id, rating, text, status, created_at, updated_at
      )
      VALUES (
        ${input.reservationId}, ${productId}, ${input.authorUserId}, ${input.rating},
        ${cleanText}, 'PENDING', now(), now()
      )
      RETURNING id
    `,
  })
  const reviewId = Number((inserted.rows[0] as { id: number }).id)
  emitTelemetryEvent(payload, 'review.submitted', { reviewId, productId, rating: input.rating })
  return { id: reviewId, status: 'PENDING' }
}

export async function moderateReview(
  payload: Payload,
  input: {
    reviewId: number
    status: 'PUBLISHED' | 'REJECTED'
    moderationNote?: string | null
    actorId: string
  },
): Promise<{ id: number; status: 'PUBLISHED' | 'REJECTED' }> {
  const db: any = payload.db
  const publishedAt = input.status === 'PUBLISHED' ? new Date().toISOString() : null
  const note = typeof input.moderationNote === 'string' ? input.moderationNote.trim().slice(0, 500) : null

  const res = await db.drizzle.transaction(async (trx: any) => {
    const updated = await trx.execute(sql`
      UPDATE reviews
      SET status = ${input.status},
          moderation_note = ${note},
          published_at = ${publishedAt}::timestamptz,
          updated_at = now()
      WHERE id = ${input.reviewId}
      RETURNING id
    `)
    if ((updated.rows?.length ?? 0) === 0) return null

    await trx.execute(sql`
      INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
      VALUES (
        ${`review.${input.status.toLowerCase()}`},
        ${input.actorId},
        'REVIEW',
        ${String(input.reviewId)},
        ${JSON.stringify({ status: input.status })}::jsonb,
        now(),
        now()
      )
    `)
    return { id: input.reviewId, status: input.status }
  })

  if (!res) throw new ReviewError('REVIEW_NOT_FOUND', 404, 'Review not found')
  return res
}

export async function deleteReview(
  payload: Payload,
  input: { reviewId: number; userId: number; isOwner: boolean },
): Promise<boolean> {
  const db: any = payload.db
  const res = input.isOwner
    ? await db.execute({
        drizzle: db.drizzle,
        sql: sql`DELETE FROM reviews WHERE id = ${input.reviewId} RETURNING id`,
      })
    : await db.execute({
        drizzle: db.drizzle,
        sql: sql`
          DELETE FROM reviews
          WHERE id = ${input.reviewId} AND author_user_id = ${input.userId}
          RETURNING id
        `,
      })
  return (res.rows?.length ?? 0) > 0
}

/**
 * Public published reviews for a product — strictly zero author PII.
 */
export async function listPublishedReviews(
  payload: Payload,
  productId: number,
): Promise<{ averageRating: number | null; count: number; reviews: PublishedReviewDTO[] }> {
  const db: any = payload.db
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT id, rating, text, published_at
      FROM reviews
      WHERE product_id = ${productId} AND status = 'PUBLISHED'
      ORDER BY published_at DESC NULLS LAST, id DESC
      LIMIT 50
    `,
  })
  const rows = (res.rows ?? []) as Array<{
    id: number
    rating: number
    text: string | null
    published_at: string | null
  }>
  const count = rows.length
  const averageRating =
    count > 0
      ? Number((rows.reduce((sum, r) => sum + Number(r.rating), 0) / count).toFixed(2))
      : null
  return {
    averageRating,
    count,
    reviews: rows.map((r) => ({
      id: Number(r.id),
      rating: Number(r.rating),
      text: String(r.text ?? ''),
      publishedAt: r.published_at ? new Date(r.published_at).toISOString() : '',
    })),
  }
}

export async function purgeOldRejectedReviews(
  payload: Payload,
  now = new Date(),
): Promise<{ purgedCount: number }> {
  const cutoffIso = new Date(now.getTime() - 180 * 86_400_000).toISOString()
  const db: any = payload.db
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      DELETE FROM reviews
      WHERE status = 'REJECTED' AND updated_at < ${cutoffIso}::timestamptz
      RETURNING id
    `,
  })
  return { purgedCount: res.rows?.length ?? 0 }
}
