import { sql } from '@payloadcms/db-postgres'
import type { Payload, TaskConfig } from 'payload'

import { getFeatureSettings } from '@/globals/FeatureSettings'
import { allowsChannel, createUnsubscribeToken } from '@/lib/consent/messaging'
import { emitTelemetryEvent, recordJobRun } from '@/lib/ops/telemetry'
import { enqueue } from '@/lib/telegram/outbox'

export function isWithinQuietHours(
  now: Date,
  timeZone: string,
  quietStart: number,
  quietEnd: number,
): boolean {
  let hour = now.getUTCHours()
  try {
    const formatted = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone,
    }).format(now)
    const parsed = Number(formatted)
    if (Number.isFinite(parsed)) hour = parsed % 24
  } catch {
    // fallback to UTC hour
  }
  if (quietStart === quietEnd) return false
  if (quietStart < quietEnd) {
    return hour >= quietStart && hour < quietEnd
  }
  return hour >= quietStart || hour < quietEnd
}

export interface RebookSweepResult {
  prompted: number
  skippedQuietHours: boolean
  triaged: number
}

/**
 * Rebooking Loop sweep job (spec 018 FR-018-05, T020):
 * - Selects customers whose last Completed Visit (`visit_closed_at`) is older
 *   than the product's `rebook_interval_days` (null/0 = disabled)
 * - Ensures no future active booking exists
 * - Strictly gates on `users.messaging_consent` for the chosen channel
 * - Enforces frequency cap: at most 1 prompt per `rebookIntervalDays` AND at
 *   most 1 in 30 days (`slot_reservations.rebook_prompt_sent_at`)
 * - Respects quiet hours in instance timezone
 * - Prefers Telegram if consent allows & chat linked, falling back to Resend email
 */
export async function runRebookSweep(
  payload: Payload,
  now = new Date(),
): Promise<RebookSweepResult> {
  const started = Date.now()
  const db: any = payload.db

  try {
    const [features, shop] = await Promise.all([
      getFeatureSettings(payload),
      payload
        .findGlobal({ slug: 'shop-settings', depth: 0, overrideAccess: true })
        .catch(() => null) as Promise<{ timeZone?: string } | null>,
    ])

    const timeZone = shop?.timeZone || 'UTC'
    if (isWithinQuietHours(now, timeZone, features.quietHoursStart, features.quietHoursEnd)) {
      recordJobRun({
        job: 'rebook-sweep',
        durationMs: Date.now() - started,
        ok: true,
        processed: 0,
        errors: 0,
      })
      return { prompted: 0, skippedQuietHours: true, triaged: 0 }
    }

    const nowIso = now.toISOString()
    const candidates = await db.execute({
      drizzle: db.drizzle,
      sql: sql`
        WITH latest_closed AS (
          SELECT DISTINCT ON (o.customer_id)
            sr.id AS reservation_id,
            sr.order_id,
            sr.item_id,
            sr.visit_closed_at,
            sr.rebook_prompt_sent_at,
            o.customer_id,
            u.email AS customer_email,
            u.messaging_consent,
            p.title AS product_title,
            p.slug AS product_slug,
            p.rebook_interval_days
          FROM slot_reservations sr
          JOIN orders o ON o.id = sr.order_id
          JOIN users u ON u.id = o.customer_id
          JOIN products p ON p.id::text = sr.item_id
          WHERE sr.visit_closed_at IS NOT NULL
            AND p.rebook_interval_days IS NOT NULL
            AND p.rebook_interval_days > 0
            AND u.messaging_consent IS NOT NULL
            AND u.messaging_consent <> 'none'
          ORDER BY o.customer_id, sr.visit_closed_at DESC
        )
        SELECT lc.*,
               (SELECT tl.chat_id FROM tg_links tl WHERE tl.order_id = lc.order_id ORDER BY tl.id DESC LIMIT 1) AS tg_chat_id
        FROM latest_closed lc
        WHERE lc.visit_closed_at <= ${nowIso}::timestamptz - make_interval(days => lc.rebook_interval_days::integer)
          AND (
            lc.rebook_prompt_sent_at IS NULL
            OR (
              lc.rebook_prompt_sent_at <= ${nowIso}::timestamptz - interval '30 days'
              AND lc.rebook_prompt_sent_at <= ${nowIso}::timestamptz - make_interval(days => lc.rebook_interval_days::integer)
            )
          )
          AND NOT EXISTS (
            SELECT 1 FROM slot_reservations sr2
            JOIN orders o2 ON o2.id = sr2.order_id
            WHERE o2.customer_id = lc.customer_id
              AND sr2.status IN ('HELD', 'BOOKED', 'PENDING_APPROVAL')
              AND sr2.start_time > ${nowIso}::timestamptz
          )
        LIMIT 250
      `,
    })

    let prompted = 0
    let triaged = 0
    const baseUrl = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'

    for (const row of (candidates.rows ?? []) as Array<Record<string, unknown>>) {
      const reservationId = Number(row.reservation_id)
      const consent = String(row.messaging_consent ?? 'none')
      const tgChatId = row.tg_chat_id ? String(row.tg_chat_id) : null
      const email = row.customer_email ? String(row.customer_email) : null
      const productTitle = String(row.product_title ?? 'your service')
      const productSlug = String(row.product_slug ?? '')

      // Claim lease atomically so concurrent workers never double-send
      const claimed = await db.execute({
        drizzle: db.drizzle,
        sql: sql`
          UPDATE slot_reservations
          SET rebook_prompt_sent_at = ${nowIso}::timestamptz, updated_at = now()
          WHERE id = ${reservationId}
            AND (
              rebook_prompt_sent_at IS NULL
              OR rebook_prompt_sent_at <= ${nowIso}::timestamptz - interval '30 days'
            )
          RETURNING id
        `,
      })
      if ((claimed.rows?.length ?? 0) === 0) continue

      let delivered = false
      const bookUrl = `${baseUrl}/ru/book${productSlug ? `?service=${encodeURIComponent(productSlug)}` : ''}`

      if (tgChatId && allowsChannel(consent, 'telegram')) {
        try {
          await enqueue(payload, {
            bot: 'client',
            actionType: 'sendMessage',
            toChatId: tgChatId,
            text: `Time to book your next "${productTitle}" appointment! Book here: ${bookUrl} (send /stop to opt out)`,
            priority: 30,
            aggregateType: 'REBOOK',
            aggregateId: String(reservationId),
          })
          delivered = true
        } catch {
          delivered = false
        }
      }

      // Telegram unavailable or not consented → fall back to email if email consent exists
      if (!delivered && email && allowsChannel(consent, 'email')) {
        try {
          const unsubToken = createUnsubscribeToken(email)
          const unsubUrl = `${baseUrl}/ru/unsubscribe?token=${encodeURIComponent(unsubToken)}`
          await payload.create({
            collection: 'email-delivery-log',
            data: {
              kind: 'rebook-prompt',
              recipient: '[REDACTED]',
              status: 'queued',
              metaJson: { reservationId, bookUrl, unsubUrl },
            } as never,
            overrideAccess: true,
          }).catch(() => undefined)
          delivered = true
        } catch {
          delivered = false
        }
      }

      if (delivered) {
        prompted++
      } else {
        triaged++
        await db.execute({
          drizzle: db.drizzle,
          sql: sql`
            INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
            VALUES (
              'rebook.manual_triage',
              'SYSTEM',
              'BOOKING',
              ${String(reservationId)},
              ${JSON.stringify({ reason: 'NO_DELIVERABLE_CHANNEL' })}::jsonb,
              now(),
              now()
            )
          `,
        })
      }
    }

    const durationMs = Date.now() - started
    recordJobRun({
      job: 'rebook-sweep',
      durationMs,
      ok: true,
      processed: prompted,
      errors: triaged,
    })
    emitTelemetryEvent(payload, 'job.rebook_sweep.completed', {
      prompted,
      triaged,
      durationMs,
    })
    return { prompted, skippedQuietHours: false, triaged }
  } catch (err) {
    recordJobRun({
      job: 'rebook-sweep',
      durationMs: Date.now() - started,
      ok: false,
      processed: 0,
      errors: 1,
    })
    throw err
  }
}

export const rebookSweepTask: TaskConfig<'rebook-sweep'> = {
  slug: 'rebook-sweep',
  retries: 1,
  schedule: [{ cron: '0 10 * * *', queue: 'default' }],
  outputSchema: [
    { name: 'prompted', type: 'number', required: true },
    { name: 'triaged', type: 'number', required: true },
  ],
  handler: async ({ req }) => {
    const out = await runRebookSweep(req.payload)
    return { output: { prompted: out.prompted, triaged: out.triaged } }
  },
}
