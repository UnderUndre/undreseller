import type { Payload, TaskConfig } from 'payload'

import { expireDueGiftCards } from '@/lib/giftCards/service'
import { emitTelemetryEvent, recordJobRun } from '@/lib/ops/telemetry'

export async function runGiftCardExpiry(
  payload: Payload,
  now = new Date(),
): Promise<{ expiredCount: number }> {
  const started = Date.now()
  try {
    const out = await expireDueGiftCards(payload, now)
    const durationMs = Date.now() - started
    recordJobRun({
      job: 'gift-card-expiry',
      durationMs,
      ok: true,
      processed: out.expiredCount,
      errors: 0,
    })
    emitTelemetryEvent(payload, 'job.gift_card_expiry.completed', {
      expiredCount: out.expiredCount,
      durationMs,
    })
    return out
  } catch (err) {
    recordJobRun({
      job: 'gift-card-expiry',
      durationMs: Date.now() - started,
      ok: false,
      processed: 0,
      errors: 1,
    })
    throw err
  }
}

export const giftCardExpiryTask: TaskConfig<'gift-card-expiry'> = {
  slug: 'gift-card-expiry',
  retries: 2,
  schedule: [{ cron: '45 3 * * *', queue: 'default' }],
  outputSchema: [{ name: 'expiredCount', type: 'number', required: true }],
  handler: async ({ req }) => {
    const out = await runGiftCardExpiry(req.payload)
    return { output: out }
  },
}
