import { sql } from '@payloadcms/db-postgres'
import { getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import configPromise from '@payload-config'

import { runExpirySweep } from '@/jobs/expirySweep'
import { ensure017RefundSchema } from './helpers/ensure017RefundSchema'

const payload = await getPayload({ config: configPromise })

beforeAll(async () => {
  await payload.db.drizzle.execute(sql`
    TRUNCATE TABLE credit_ledger, memberships, plan_versions_rels, plan_versions, membership_plans
    RESTART IDENTITY CASCADE`)
  await ensure017RefundSchema(payload)
  await payload.create({
    collection: 'users',
    data: { name: 'Expiry Client', email: `expiry-${Date.now()}@example.com`, password: 'test-password-123' },
    overrideAccess: true,
  })
})

afterAll(async () => {
  await payload.db.drizzle.execute(sql`
    DROP TABLE IF EXISTS package_refund_markers;
    TRUNCATE TABLE credit_ledger, memberships, plan_versions_rels, plan_versions, membership_plans
    RESTART IDENTITY CASCADE`)
})

describe('T030 keyset expiry sweep', () => {
  it('exhausts more than 500 expired lots under one captured now and is idempotent', async () => {
    const client = await payload.db.drizzle.execute(sql`SELECT id FROM users ORDER BY id DESC LIMIT 1`)
    const clientId = Number(client.rows?.[0]?.id)
    const now = new Date()
    await payload.db.drizzle.execute(sql`
      INSERT INTO credit_ledger
        (client_id, membership_id, plan_version_id, type, amount, grant_ref_id, source_ref, reason, expires_at, created_at, updated_at)
      SELECT ${clientId}, null, null, 'grant', 1, null, 'bulk-expiry:' || n, 'test',
             ${now.toISOString()}::timestamptz - interval '1 day', now(), now()
      FROM generate_series(1, 501) AS n`)

    const first = await runExpirySweep(payload, { now })
    expect(first).toMatchObject({ expired: 501, units: 501, backlogBefore: 501, backlogAfter: 0 })
    expect(first.lastSuccessAt).toBe(now.toISOString())
    const rows = await payload.db.drizzle.execute(sql`
      SELECT count(*) AS n FROM credit_ledger
      WHERE type = 'expire' AND source_ref LIKE ${`cron:expiry:${clientId}:%`}`)
    expect(Number(rows.rows?.[0]?.n)).toBe(501)

    const second = await runExpirySweep(payload, { now })
    expect(second).toMatchObject({ expired: 0, units: 0, backlogBefore: 0, backlogAfter: 0 })
  })
})
