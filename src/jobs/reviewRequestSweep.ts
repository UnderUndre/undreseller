import { sql } from '@payloadcms/db-postgres'
import type { Payload, TaskConfig } from 'payload'

import { allowsChannel } from '@/lib/consent/messaging'
import { emitTelemetryEvent, recordJobRun } from '@/lib/ops/telemetry'
import { purgeOldRejectedReviews } from '@/lib/reviews/service'
import { enqueue } from '@/lib/telegram/outbox'

/**
 * Sends at most 1 review invitation 24h after Completed Visit for services with
 * `reviews_enabled = true` and customers with active messaging consent.
 * Also purges REJECTED reviews older than 180 days (spec 018 FR-018-15).
 */
export async function runReviewRequestSweep(
  payload: Payload,
  now = new Date(),
): Promise<{ sentCount: number; purgedRejectedCount: number }> {
  const started = Date.now()
  try {
    const cutoffIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()
    const db: any = payload.db

    const candidates = await db.execute({
      drizzle: db.drizzle,
      sql: sql`
        SELECT
          sr.id AS reservation_id,
          sr.item_id,
          o.customer_id,
          u.messaging_consent,
          p.title AS product_title,
          p.reviews_enabled,
          (SELECT tl.chat_id FROM tg_links tl WHERE tl.order_id = sr.order_id ORDER BY tl.id DESC LIMIT 1) AS tg_chat_id
        FROM slot_reservations sr
        JOIN orders o ON o.id = sr.order_id
        JOIN users u ON u.id = o.customer_id
        JOIN products p ON p.id::text = sr.item_id
        WHERE sr.status = 'BOOKED'
          AND sr.visit_closed_at IS NOT NULL
          AND sr.visit_closed_at <= ${cutoffIso}::timestamptz
          AND sr.review_request_sent_at IS NULL
          AND p.reviews_enabled = true
        ORDER BY sr.visit_closed_at ASC
        LIMIT 200
      `,
    })

    let sentCount = 0
    for (const row of (candidates.rows ?? []) as Array<{
      reservation_id: number
      product_title: string | null
      messaging_consent: string | null
      tg_chat_id: string | null
    }>) {
      const canTg = Boolean(row.tg_chat_id) && allowsChannel(row.messaging_consent, 'telegram')
      const canEmail = allowsChannel(row.messaging_consent, 'email')
      if (!canTg && !canEmail) continue

      const claimed = await db.execute({
        drizzle: db.drizzle,
        sql: sql`
          UPDATE slot_reservations
          SET review_request_sent_at = ${now.toISOString()}::timestamptz, updated_at = now()
          WHERE id = ${row.reservation_id} AND review_request_sent_at IS NULL
          RETURNING id
        `,
      })
      if ((claimed.rows?.length ?? 0) === 0) continue

      if (canTg && row.tg_chat_id) {
        await enqueue(payload, {
          bot: 'client',
          actionType: 'sendMessage',
          toChatId: String(row.tg_chat_id),
          text: `Thank you for visiting (${row.product_title ?? 'your service'})! Share a quick review in your account anytime.`,
          priority: 20,
          aggregateType: 'BOOKING',
          aggregateId: String(row.reservation_id),
        })
      }
      sentCount++
    }

    const purged = await purgeOldRejectedReviews(payload, now)
    const durationMs = Date.now() - started

    recordJobRun({
      job: 'review-request-sweep',
      durationMs,
      ok: true,
      processed: sentCount,
      errors: 0,
    })
    emitTelemetryEvent(payload, 'job.review_request_sweep.completed', {
      sentCount,
      purgedRejectedCount: purged.purgedCount,
      durationMs,
    })
    return { sentCount, purgedRejectedCount: purged.purgedCount }
  } catch (err) {
    recordJobRun({
      job: 'review-request-sweep',
      durationMs: Date.now() - started,
      ok: false,
      processed: 0,
      errors: 1,
    })
    throw err
  }
}

export const reviewRequestSweepTask: TaskConfig<'review-request-sweep'> = {
  slug: 'review-request-sweep',
  retries: 2,
  schedule: [{ cron: '0 10 * * *', queue: 'default' }],
  outputSchema: [
    { name: 'sentCount', type: 'number', required: true },
    { name: 'purgedRejectedCount', type: 'number', required: true },
  ],
  handler: async ({ req }) => {
    const out = await runReviewRequestSweep(req.payload)
    return { output: out }
  },
}
