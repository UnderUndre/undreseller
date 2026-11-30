import { sql } from '@payloadcms/db-postgres'
import { getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import configPromise from '@payload-config'

import { settleBookingItems } from '@/lib/memberships/bookingIntegration'
import { grantCredits, type LedgerTrx } from '@/lib/memberships/creditLedger'
import { resolveSettlement } from '@/lib/memberships/settlement'
import { ensure017RefundSchema } from './helpers/ensure017RefundSchema'

const payload = await getPayload({ config: configPromise })

beforeAll(async () => {
  await payload.db.drizzle.execute(sql`
    TRUNCATE TABLE credit_ledger, memberships, plan_versions_rels, plan_versions, membership_plans,
      slot_reservations, orders, audit_events, payment_events, inbox_events
    RESTART IDENTITY CASCADE`)
  await ensure017RefundSchema(payload)
})

afterAll(async () => {
  await payload.db.drizzle.execute(sql`
    DROP TABLE IF EXISTS package_refund_markers;
    TRUNCATE TABLE credit_ledger, memberships, plan_versions_rels, plan_versions, membership_plans
    RESTART IDENTITY CASCADE`)
})

let cursor = 0

async function fixture() {
  cursor += 1
  const user = await payload.create({
    collection: 'users',
    data: {
      name: `Settlement ${cursor}`,
      email: `settlement-${Date.now()}-${cursor}@example.com`,
      password: 'test-password-123',
    },
    overrideAccess: true,
  })
  const clientId = Number(user.id)
  const product = await payload.create({
    collection: 'products',
    data: {
      title: `Settlement Service ${cursor}`,
      slug: `settlement-${Date.now()}-${cursor}`,
      bookable: true,
      durationMin: 60,
      priceInUSD: 10,
      layout: [],
    },
    overrideAccess: true,
  })
  const plan = await payload.db.drizzle.execute(sql`
    INSERT INTO membership_plans (kind, grant_source, active, owner_role, title, created_at, updated_at)
    VALUES ('visits', 'package', true, 'owner', 'Settlement Plan', now(), now())
    RETURNING id`)
  const planId = Number(plan.rows?.[0]?.id)
  const version = await payload.db.drizzle.execute(sql`
    INSERT INTO plan_versions (plan_id, version, visits_count, price_minor, currency, rules, created_at, updated_at)
    VALUES (${planId}, 1, 2, 1000, 'USD', '{"expiryDays":90}'::jsonb, now(), now())
    RETURNING id`)
  const planVersionId = Number(version.rows?.[0]?.id)
  await payload.db.drizzle.execute(sql`
    INSERT INTO plan_versions_rels (parent_id, path, products_id)
    VALUES (${planVersionId}, 'products', ${product.id})`)
  const membership = await payload.db.drizzle.execute(sql`
    INSERT INTO memberships (client_id, plan_version_id, grant_source, kind, status, created_at, updated_at)
    VALUES (${clientId}, ${planVersionId}, 'package', 'visits', 'active', now(), now())
    RETURNING id`)
  const membershipId = Number(membership.rows?.[0]?.id)
  await grantCredits(payload, {
    clientId,
    membershipId,
    planVersionId,
    creditsCount: 2,
    sourceRef: `settlement-grant:${clientId}`,
    reason: 'test',
    expiresAt: new Date(Date.now() + 30 * 86400000),
  })
  return { clientId, membershipId, planVersionId, productId: String(product.id) }
}

describe('T031/T032 settlement transaction and snapshot contract', () => {
  it('reserve=false is read-only and still quotes visit coverage', async () => {
    const data = await fixture()
    const before = await payload.db.drizzle.execute(sql`
      SELECT count(*) AS n FROM credit_ledger WHERE type = 'consume' AND client_id = ${data.clientId}`)
    const decision = await resolveSettlement(
      payload,
      [{ productId: data.productId, priceMinor: 1000 }],
      { clientId: data.clientId, reserve: false, sourceRefBase: 'quote:017' },
    )
    expect(decision.coveredByCredit).toHaveLength(1)
    expect(decision.chargeable).toEqual([])
    const after = await payload.db.drizzle.execute(sql`
      SELECT count(*) AS n FROM credit_ledger WHERE type = 'consume' AND client_id = ${data.clientId}`)
    expect(Number(after.rows?.[0]?.n)).toBe(Number(before.rows?.[0]?.n))
  })

  it('passes the caller transaction through and rolls consume writes back', async () => {
    const data = await fixture()
    await expect(payload.db.drizzle.transaction(async (trx) => {
      await resolveSettlement(
        payload,
        [{ productId: data.productId, priceMinor: 1000 }],
        { clientId: data.clientId, reserve: true, sourceRefBase: 'rollback:settlement' },
        trx as unknown as LedgerTrx,
      )
      throw new Error('ROLLBACK_SETTLEMENT')
    })).rejects.toThrow('ROLLBACK_SETTLEMENT')
    const rows = await payload.db.drizzle.execute(sql`
      SELECT count(*) AS n FROM credit_ledger WHERE type = 'consume' AND client_id = ${data.clientId}`)
    expect(Number(rows.rows?.[0]?.n)).toBe(0)
  })

  it('snapshots clientId, restoreGeneration and factual lot membershipId', async () => {
    const data = await fixture()
    const order = await payload.db.drizzle.execute(sql`
      INSERT INTO orders (amount, currency, status, created_at, updated_at)
      VALUES (0, 'USD', 'processing', now(), now())
      RETURNING id`)
    const orderId = Number(order.rows?.[0]?.id)
    const reservation = await payload.db.drizzle.execute(sql`
      INSERT INTO slot_reservations
        (order_id, resource_id, item_id, start_time, end_time, total_duration_min, status, schedule_version,
         buffer_before_min, buffer_after_min, customer_name, customer_phone, created_at, updated_at)
      VALUES (${orderId}, 'settlement-resource', ${data.productId}, now() + interval '2 days',
              now() + interval '2 days 1 hour', 60, 'HELD', 1, 0, 0, 'Settlement', '+70000000070', now(), now())
      RETURNING id`)
    const reservationId = Number(reservation.rows?.[0]?.id)
    await payload.db.drizzle.transaction(async (trx) => {
      await settleBookingItems(
        payload,
        { orderId, reservationId, items: [{ productId: data.productId, priceMinor: 1000 }], clientId: data.clientId },
        trx as unknown as LedgerTrx,
      )
    })
    const rows = await payload.db.drizzle.execute(sql`
      SELECT settlement_json FROM slot_reservations WHERE id = ${reservationId}`)
    const snapshot = (rows.rows?.[0] as { settlement_json: { clientId: number; restoreGeneration: number; coveredByCredit: Array<{ lots: Array<{ membershipId: number }> }> } }).settlement_json
    expect(snapshot.clientId).toBe(data.clientId)
    expect(snapshot.restoreGeneration).toBe(0)
    expect(snapshot.coveredByCredit[0]?.lots[0]?.membershipId).toBe(data.membershipId)
  })
})
