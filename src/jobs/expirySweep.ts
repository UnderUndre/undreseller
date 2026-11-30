import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { expiredLotBacklog, expiredLotRemainders } from '@/lib/memberships/creditLedger'
import { lockClient } from '@/lib/kernel/locks'

export interface ExpirySweepResult {
  expired: number
  units: number
  backlogBefore: number
  backlogAfter: number
  oldestOverdueMs: number
  lastSuccessAt: string
}

export async function runExpirySweep(
  payload: Payload,
  options: { now?: Date } = {},
): Promise<ExpirySweepResult> {
  const now = options.now ?? new Date()
  const before = await expiredLotBacklog(payload, now)
  const db: any = payload.db
  let expired = 0
  let units = 0
  let afterExpiresAt: string | null = null
  let afterId: number | null = null

  while (true) {
    const page = await expiredLotRemainders(payload, now, { afterExpiresAt, afterId, limit: 500 })
    if (page.length === 0) break
    for (const lot of page) {
      await db.drizzle.transaction(async (trx: unknown) => {
        const tx = trx as { execute: (q: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> }
        await lockClient(tx, lot.clientId)
        const current = await tx.execute(sql`
          WITH lot AS (
            SELECT id, client_id, membership_id, plan_version_id, amount
            FROM credit_ledger
            WHERE id = ${lot.grantId} AND type IN ('grant', 'restore')
              AND (type = 'grant' OR grant_ref_id IS NULL)
          ),
          draw AS (
            SELECT l.grant_ref_id,
                   SUM(CASE WHEN l.type IN ('consume', 'expire') THEN -l.amount ELSE 0 END) AS drawn,
                   SUM(CASE WHEN l.type = 'restore' THEN l.amount ELSE 0 END) AS given_back
            FROM credit_ledger l
            WHERE l.grant_ref_id IS NOT NULL
            GROUP BY l.grant_ref_id
          )
          SELECT lot.id, lot.client_id, lot.membership_id, lot.plan_version_id,
                 lot.amount - COALESCE(draw.drawn, 0) + COALESCE(draw.given_back, 0) AS remaining
          FROM lot LEFT JOIN draw ON draw.grant_ref_id = lot.id
          WHERE lot.amount - COALESCE(draw.drawn, 0) + COALESCE(draw.given_back, 0) > 0`)
        const row = current.rows?.[0] as
          | { id: number; client_id: number; membership_id: number | null; plan_version_id: number | null; remaining: number }
          | undefined
        if (!row) return
        const res = await tx.execute(sql`
          INSERT INTO credit_ledger
            (client_id, membership_id, plan_version_id, type, amount, grant_ref_id, source_ref, reason, expires_at, created_at, updated_at)
          VALUES (${row.client_id}, ${row.membership_id}, ${row.plan_version_id}, 'expire', ${-Number(row.remaining)},
                  ${row.id}, ${`cron:expiry:${row.client_id}:${row.id}`}, 'expiry.sweep', null, now(), now())
          ON CONFLICT (client_id, source_ref, type) DO NOTHING
          RETURNING id`)
        if ((res.rows?.length ?? 0) > 0) {
          expired += 1
          units += Number(row.remaining)
        }
      })
    }
    afterExpiresAt = page[page.length - 1]!.expiresAt
    afterId = page[page.length - 1]!.grantId
    if (page.length < 500) break
  }

  const after = await expiredLotBacklog(payload, now)
  const oldestOverdueMs = before.oldestExpiresAt
    ? Math.max(0, now.getTime() - new Date(before.oldestExpiresAt).getTime())
    : 0
  payload.logger.info({
    message: 'expiry_sweep.complete',
    'expiry_sweep.backlog': after.count,
    backlog_before: before.count,
    oldest_overdue_ms: oldestOverdueMs,
    last_success: now.toISOString(),
    expired,
    units,
  })
  return {
    expired,
    units,
    backlogBefore: before.count,
    backlogAfter: after.count,
    oldestOverdueMs,
    lastSuccessAt: now.toISOString(),
  }
}

export const expirySweepTask = {
  slug: 'expiry-sweep',
  label: 'Membership credit expiry sweep (spec 017 FR-1712)',
  retries: 3,
  deleteJobOnComplete: true,
  schedule: [{ cron: '0 2 * * *', queue: 'default' }],
  handler: async ({ req }: { req: { payload: Payload } }) => {
    const result = await runExpirySweep(req.payload)
    return { output: result, state: 'succeeded' as const }
  },
}
