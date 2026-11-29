import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { expiredLotRemainders } from '@/lib/memberships/creditLedger'

/**
 * Expiry sweep (spec 016 FR-1610, fix AG-F3): burns only the UNUSED remainder
 * of each expired lot — a partially spent package never charges its spent
 * units twice. Registered as a Payload Job (DB-backed lease prevents double
 * runs, canon of holdSweep); sourceRef includes the lot so a cron re-run
 * across restarts stays idempotent via UNIQUE(client_id, source_ref, type).
 */
export interface ExpirySweepResult {
  expired: number
  units: number
}

export async function runExpirySweep(payload: Payload, runId: number): Promise<ExpirySweepResult> {
  const now = new Date()
  const lots = await expiredLotRemainders(payload, now)
  const db: any = payload.db
  let expired = 0
  let units = 0
  for (const lot of lots.slice(0, 500)) {
    await db.drizzle.transaction(async (trx: unknown) => {
      const tx = trx as { execute: (q: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> }
      await tx.execute(sql`
        SELECT pg_advisory_xact_lock(hashtext('membership:' || ${lot.clientId}))`)
      const res = await tx.execute(sql`
        INSERT INTO credit_ledger
          (client_id, membership_id, plan_version_id, type, amount, grant_ref_id, source_ref, reason, expires_at, created_at, updated_at)
        VALUES (${lot.clientId}, ${lot.membershipId}, ${lot.planVersionId}, 'expire', ${-lot.units},
                ${lot.grantId}, ${'cron:expiry:' + runId + ':' + lot.clientId + ':' + lot.grantId},
                'expiry.sweep', null, now(), now())
        ON CONFLICT (client_id, source_ref, type) DO NOTHING
        RETURNING id`)
      if ((res.rows?.length ?? 0) > 0) {
        expired += 1
        units += lot.units
      }
    })
  }
  return { expired, units }
}

export const expirySweepTask = {
  slug: 'expiry-sweep',
  label: 'Membership credit expiry sweep (spec 016 FR-1610)',
  retries: 3,
  deleteJobOnComplete: true,
  handler: async ({ req }: { req: { payload: Payload } }) => {
    const runId = Date.now()
    const result = await runExpirySweep(req.payload, runId)
    if (result.expired > 0) {
      req.payload.logger.info({ message: `expiry-sweep: ${result.expired} lots expired, ${result.units} units burned` })
    }
    return { output: result, state: 'succeeded' as const }
  },
}
