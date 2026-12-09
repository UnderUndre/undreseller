import type { Payload, TaskConfig } from 'payload'

import { closeEligibleVisits } from '@/lib/kernel/visitClose'
import { emitTelemetryEvent, recordJobRun } from '@/lib/ops/telemetry'
import { ensureReferralVisitListenerRegistered } from '@/lib/referrals/service'

export async function runVisitCloseSweep(
  payload: Payload,
  now = new Date(),
): Promise<{ closedCount: number }> {
  const started = Date.now()
  try {
    ensureReferralVisitListenerRegistered()
    const events = await closeEligibleVisits(payload, now)
    const durationMs = Date.now() - started
    recordJobRun({
      job: 'visit-close-sweep',
      durationMs,
      ok: true,
      processed: events.length,
      errors: 0,
    })
    emitTelemetryEvent(payload, 'job.visit_close_sweep.completed', {
      closedCount: events.length,
      durationMs,
    })
    return { closedCount: events.length }
  } catch (err) {
    recordJobRun({
      job: 'visit-close-sweep',
      durationMs: Date.now() - started,
      ok: false,
      processed: 0,
      errors: 1,
    })
    throw err
  }
}

export const visitCloseSweepTask: TaskConfig<'visit-close-sweep'> = {
  slug: 'visit-close-sweep',
  retries: 2,
  schedule: [{ cron: '15 2 * * *', queue: 'default' }],
  outputSchema: [{ name: 'closedCount', type: 'number', required: true }],
  handler: async ({ req }) => {
    const out = await runVisitCloseSweep(req.payload)
    return { output: out }
  },
}
