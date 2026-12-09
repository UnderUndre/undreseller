import type { Payload } from 'payload'

import { redactLogPayload } from '@/lib/security/logRedact'

export interface JobRunMetric {
  job: string
  lastRunAt: string
  durationMs: number
  ok: boolean
  processed: number
  errors: number
}

const jobRuns = new Map<string, JobRunMetric>()
const counters = new Map<string, number>()
const startedAt = new Date().toISOString()

export function incrementCounter(name: string, delta = 1): number {
  const next = (counters.get(name) ?? 0) + delta
  counters.set(name, next)
  return next
}

export function recordJobRun(metric: Omit<JobRunMetric, 'lastRunAt'> & { lastRunAt?: string }): JobRunMetric {
  const entry: JobRunMetric = {
    ...metric,
    lastRunAt: metric.lastRunAt ?? new Date().toISOString(),
  }
  jobRuns.set(entry.job, entry)
  incrementCounter(`job.${entry.job}.runs`, 1)
  if (!entry.ok) incrementCounter(`job.${entry.job}.failures`, 1)
  if (entry.processed > 0) incrementCounter(`job.${entry.job}.processed`, entry.processed)
  return entry
}

export function emitTelemetryEvent(
  payload: Pick<Payload, 'logger'> | null | undefined,
  event: string,
  fields: Record<string, unknown> = {},
): Record<string, unknown> {
  const safe = redactLogPayload({
    event,
    ts: new Date().toISOString(),
    ...fields,
  })
  incrementCounter(`event.${event}`, 1)
  if (payload?.logger) {
    payload.logger.info(safe, `[telemetry] ${event}`)
  }
  return safe
}

export function getOpsHealthSnapshot(): {
  status: 'ok'
  startedAt: string
  now: string
  jobs: Record<string, JobRunMetric>
  counters: Record<string, number>
} {
  return {
    status: 'ok',
    startedAt,
    now: new Date().toISOString(),
    jobs: Object.fromEntries(jobRuns.entries()),
    counters: Object.fromEntries(counters.entries()),
  }
}

export function resetTelemetryForTests(): void {
  jobRuns.clear()
  counters.clear()
}
