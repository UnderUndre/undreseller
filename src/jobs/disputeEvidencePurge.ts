import { sql } from '@payloadcms/db-postgres'
import type { Payload, TaskConfig } from 'payload'

import { emitTelemetryEvent, recordJobRun } from '@/lib/ops/telemetry'

export interface DisputeEvidencePurgeResult {
  purgedRows: number
}

/**
 * Nightly dispute evidence purge job (spec 018 FR-018-03, T006).
 * Nulls stripe_customer_id, ip_hash, email_hash and sets purged_at = now()
 * once retained_until_ts has elapsed AND no open dispute exists.
 * If a dispute was closed, retention holds until dispute_closed_at + 370 days.
 */
export async function runDisputeEvidencePurge(
  payload: Payload,
  now = new Date(),
): Promise<DisputeEvidencePurgeResult> {
  const started = Date.now()
  const db: any = payload.db
  const nowIso = now.toISOString()

  try {
    const res = await db.execute({
      drizzle: db.drizzle,
      sql: sql`
        UPDATE consent_retention_exemptions
        SET stripe_customer_id = NULL,
            ip_hash = NULL,
            email_hash = NULL,
            purged_at = ${nowIso}::timestamptz,
            updated_at = now()
        WHERE purged_at IS NULL
          AND retained_until_ts <= ${nowIso}::timestamptz
          AND NOT (dispute_opened_at IS NOT NULL AND dispute_closed_at IS NULL)
          AND (
            dispute_closed_at IS NULL
            OR dispute_closed_at + interval '370 days' <= ${nowIso}::timestamptz
          )
        RETURNING id
      `,
    })

    const purgedRows = res.rows?.length ?? 0
    if (purgedRows > 0) {
      await db.execute({
        drizzle: db.drizzle,
        sql: sql`
          INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
          VALUES (
            'dispute_evidence.purge',
            'SYSTEM',
            'SYSTEM',
            'dispute-evidence-purge',
            ${JSON.stringify({ purgedRows })}::jsonb,
            now(),
            now()
          )
        `,
      })
    }

    const durationMs = Date.now() - started
    recordJobRun({
      job: 'dispute-evidence-purge',
      durationMs,
      ok: true,
      processed: purgedRows,
      errors: 0,
    })
    emitTelemetryEvent(payload, 'job.dispute_evidence_purge.completed', {
      purgedRows,
      durationMs,
    })

    return { purgedRows }
  } catch (err) {
    recordJobRun({
      job: 'dispute-evidence-purge',
      durationMs: Date.now() - started,
      ok: false,
      processed: 0,
      errors: 1,
    })
    throw err
  }
}

export const disputeEvidencePurgeTask: TaskConfig<'dispute-evidence-purge'> = {
  slug: 'dispute-evidence-purge',
  retries: 2,
  schedule: [{ cron: '30 3 * * *', queue: 'default' }],
  outputSchema: [{ name: 'purgedRows', type: 'number', required: true }],
  handler: async ({ req }) => {
    const out = await runDisputeEvidencePurge(req.payload)
    return { output: out }
  },
}
