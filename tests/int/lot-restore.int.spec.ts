import { sql } from '@payloadcms/db-postgres'
import { getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import configPromise from '@payload-config'

import { restoreBookingCredits, type BookingTrx } from '@/lib/memberships/bookingIntegration'
import {
  availableBalance,
  consumeCredits,
  expiredLotRemainders,
  grantCredits,
  restoreCredits,
} from '@/lib/memberships/creditLedger'
import { ensure017RefundSchema } from './helpers/ensure017RefundSchema'

const payload = await getPayload({ config: configPromise })

beforeAll(async () => {
  await payload.db.drizzle.execute(sql`
    TRUNCATE TABLE credit_ledger, memberships, plan_versions_rels, plan_versions, membership_plans
    RESTART IDENTITY CASCADE`)
  await ensure017RefundSchema(payload)
})

afterAll(async () => {
  await payload.db.drizzle.execute(sql`
    DROP TABLE IF EXISTS package_refund_markers;
    TRUNCATE TABLE credit_ledger, memberships, plan_versions_rels, plan_versions, membership_plans
    RESTART IDENTITY CASCADE`)
})

let userCursor = 0

async function createClient() {
  userCursor += 1
  const user = await payload.create({
    collection: 'users',
    data: {
      name: `Lot Client ${userCursor}`,
      email: `lot-client-${Date.now()}-${userCursor}@example.com`,
      password: 'test-password-123',
    },
    overrideAccess: true,
  })
  return Number(user.id)
}

async function createMembership(clientId: number) {
  const plan = await payload.db.drizzle.execute(sql`
    INSERT INTO membership_plans (kind, grant_source, active, owner_role, title, created_at, updated_at)
    VALUES ('visits', 'package', true, 'owner', 'Lot Plan', now(), now())
    RETURNING id`)
  const planId = Number(plan.rows?.[0]?.id)
  const version = await payload.db.drizzle.execute(sql`
    INSERT INTO plan_versions (plan_id, version, visits_count, price_minor, currency, rules, created_at, updated_at)
    VALUES (${planId}, 1, 1, 1000, 'USD', '{"expiryDays":90}'::jsonb, now(), now())
    RETURNING id`)
  const planVersionId = Number(version.rows?.[0]?.id)
  const membership = await payload.db.drizzle.execute(sql`
    INSERT INTO memberships (client_id, plan_version_id, grant_source, kind, status, created_at, updated_at)
    VALUES (${clientId}, ${planVersionId}, 'package', 'visits', 'active', now(), now())
    RETURNING id`)
  return { membershipId: Number(membership.rows?.[0]?.id), planVersionId }
}

async function grant(clientId: number, membershipId: number, planVersionId: number, sourceRef: string, expiresAt: Date) {
  return grantCredits(payload, {
    clientId,
    membershipId,
    planVersionId,
    creditsCount: 1,
    sourceRef,
    reason: 'test',
    expiresAt,
  })
}

async function seedSnapshot(clientId: number, grantId: number, membershipId: number) {
  const result = await payload.db.drizzle.execute(sql`
    INSERT INTO slot_reservations
      (resource_id, item_id, start_time, end_time, total_duration_min, status, schedule_version,
       buffer_before_min, buffer_after_min, customer_name, customer_phone, settlement_json, created_at, updated_at)
    VALUES ('lot-resource', 'lot-item', now() + interval '2 days', now() + interval '2 days 1 hour', 60,
            'RELEASED', 1, 0, 0, 'Lot Snapshot', '+70000000060',
            ${JSON.stringify({
              clientId,
              restoreGeneration: 0,
              coveredByCredit: [{ productId: 'lot-item', creditsCount: 1, lots: [{ grantId, membershipId, units: 1, expiresAt: null }] }],
            })}::jsonb, now(), now())
    RETURNING id`)
  return Number(result.rows?.[0]?.id)
}

describe('T027/T028 lot attribution and restore branches', () => {
  it('selects FIFO lots and returns the factual membership id', async () => {
    const clientId = await createClient()
    const first = await createMembership(clientId)
    const second = await createMembership(clientId)
    const later = await grant(clientId, first.membershipId, first.planVersionId, 'fifo-later', new Date(Date.now() + 30 * 86400000))
    const sooner = await grant(clientId, second.membershipId, second.planVersionId, 'fifo-sooner', new Date(Date.now() + 10 * 86400000))

    const consumed = await consumeCredits(payload, {
      clientId,
      creditsCount: 1,
      sourceRef: 'fifo-consume',
      reason: 'test',
      membershipId: first.membershipId,
    })
    expect(consumed.lots[0]).toMatchObject({ grantId: sooner.grantId, membershipId: second.membershipId })
    expect(consumed.lots[0]?.grantId).not.toBe(later.grantId)
    const row = await payload.db.drizzle.execute(sql`
      SELECT membership_id FROM credit_ledger WHERE source_ref = ${'fifo-consume:lot' + sooner.grantId}`)
    expect(Number(row.rows?.[0]?.membership_id)).toBe(second.membershipId)
  })

  it('treats a standalone restore as a spendable lot with factual membership', async () => {
    const clientId = await createClient()
    const membership = await createMembership(clientId)
    const original = await grant(clientId, membership.membershipId, membership.planVersionId, 'standalone-grant', new Date(Date.now() + 30 * 86400000))
    await consumeCredits(payload, { clientId, creditsCount: 1, sourceRef: 'standalone-consume', reason: 'test' })
    const restored = await restoreCredits(payload, {
      clientId,
      creditsCount: 1,
      sourceRef: 'standalone-restore',
      reason: 'test',
      membershipId: membership.membershipId,
      grantRefId: null,
    })
    expect((await availableBalance(payload, clientId)).available).toBe(1)
    const consumed = await consumeCredits(payload, { clientId, creditsCount: 1, sourceRef: 'standalone-reconsume', reason: 'test' })
    expect(consumed.lots[0]).toMatchObject({ grantId: restored.id, membershipId: membership.membershipId })
    expect(consumed.lots[0]?.grantId).not.toBe(original.grantId)
  })

  it('returns the original allocation on consume replay without trusting input membership', async () => {
    const clientId = await createClient()
    const first = await createMembership(clientId)
    const second = await createMembership(clientId)
    const original = await grant(clientId, first.membershipId, first.planVersionId, 'replay-grant', new Date(Date.now() + 30 * 86400000))
    await grant(clientId, second.membershipId, second.planVersionId, 'replay-other', new Date(Date.now() + 40 * 86400000))
    const sourceRef = 'replay:%_'
    const consumed = await consumeCredits(payload, { clientId, creditsCount: 1, sourceRef, reason: 'test' })
    const replayed = await consumeCredits(payload, {
      clientId,
      creditsCount: 1,
      sourceRef,
      reason: 'test',
      membershipId: second.membershipId,
    })
    expect(replayed).toEqual(consumed)
    expect(replayed.lots[0]).toMatchObject({ grantId: original.grantId, membershipId: first.membershipId })
    const rows = await payload.db.drizzle.execute(sql`
      SELECT count(*) AS n FROM credit_ledger WHERE type = 'consume' AND source_ref LIKE 'replay:%'`)
    expect(Number(rows.rows?.[0]?.n)).toBe(1)
  })

  it('escapes LIKE wildcards so a different sourceRef is not treated as replay', async () => {
    const clientId = await createClient()
    const membership = await createMembership(clientId)
    await grant(clientId, membership.membershipId, membership.planVersionId, 'wild-grant-1', new Date(Date.now() + 30 * 86400000))
    await grant(clientId, membership.membershipId, membership.planVersionId, 'wild-grant-2', new Date(Date.now() + 40 * 86400000))
    await consumeCredits(payload, { clientId, creditsCount: 1, sourceRef: 'wild:%_', reason: 'test' })
    const other = await consumeCredits(payload, { clientId, creditsCount: 1, sourceRef: 'wild:ax', reason: 'test' })
    expect(other.consumed).toBe(1)
    const rows = await payload.db.drizzle.execute(sql`
      SELECT count(*) AS n FROM credit_ledger WHERE type = 'consume' AND client_id = ${clientId}`)
    expect(Number(rows.rows?.[0]?.n)).toBe(2)
  })

  it('includes expired standalone restore lots in expiry remainders', async () => {
    const clientId = await createClient()
    const membership = await createMembership(clientId)
    const inserted = await payload.db.drizzle.execute(sql`
      INSERT INTO credit_ledger
        (client_id, membership_id, plan_version_id, type, amount, grant_ref_id, source_ref, reason, expires_at, created_at, updated_at)
      VALUES (${clientId}, ${membership.membershipId}, ${membership.planVersionId}, 'restore', 1, null,
              'expired-standalone', 'test', now() - interval '1 day', now(), now())
      RETURNING id`)
    const lotId = Number(inserted.rows?.[0]?.id)
    const lots = await expiredLotRemainders(payload, new Date())
    expect(lots).toEqual(expect.arrayContaining([
      expect.objectContaining({ clientId, grantId: lotId, membershipId: membership.membershipId, units: 1 }),
    ]))
  })

  it('restores a live eligible lot with spendable delta +1', async () => {
    const clientId = await createClient()
    const membership = await createMembership(clientId)
    const original = await grant(clientId, membership.membershipId, membership.planVersionId, 'live-grant', new Date(Date.now() + 30 * 86400000))
    const consumed = await consumeCredits(payload, { clientId, creditsCount: 1, sourceRef: 'live-consume', reason: 'test' })
    const reservationId = await seedSnapshot(clientId, consumed.lots[0]!.grantId, membership.membershipId)

    const outcome = await restoreBookingCredits(payload, reservationId)
    expect(outcome).toMatchObject({ branch: 'live-eligible', spendableDelta: 1 })
    expect((await availableBalance(payload, clientId)).available).toBe(1)
    const restoreRow = await payload.db.drizzle.execute(sql`
      SELECT grant_ref_id FROM credit_ledger WHERE id = ${outcome.ledgerRowIds[0]}`)
    expect(Number(restoreRow.rows?.[0]?.grant_ref_id)).toBe(original.grantId)
  })

  it('uses a standalone restore when the original lot expires inside the 7-day floor', async () => {
    const clientId = await createClient()
    const membership = await createMembership(clientId)
    await grant(clientId, membership.membershipId, membership.planVersionId, 'short-grant', new Date(Date.now() + 86400000))
    const consumed = await consumeCredits(payload, { clientId, creditsCount: 1, sourceRef: 'short-consume', reason: 'test' })
    const reservationId = await seedSnapshot(clientId, consumed.lots[0]!.grantId, membership.membershipId)

    const outcome = await restoreBookingCredits(payload, reservationId)
    expect(outcome).toMatchObject({ branch: 'live-eligible', spendableDelta: 1 })
    const restoreRow = await payload.db.drizzle.execute(sql`
      SELECT grant_ref_id FROM credit_ledger WHERE id = ${outcome.ledgerRowIds[0]}`)
    expect(restoreRow.rows?.[0]?.grant_ref_id).toBeNull()
    expect((await availableBalance(payload, clientId)).available).toBe(1)
  })

  it('creates standalone restore plus immediate expire for a revoked package, net zero', async () => {
    const clientId = await createClient()
    const membership = await createMembership(clientId)
    const pi = `pi_revoked_${Date.now()}`
    await grant(clientId, membership.membershipId, membership.planVersionId, `order:${pi}`, new Date(Date.now() + 30 * 86400000))
    const consumed = await consumeCredits(payload, { clientId, creditsCount: 1, sourceRef: 'revoked-consume', reason: 'test' })
    const reservationId = await seedSnapshot(clientId, consumed.lots[0]!.grantId, membership.membershipId)
    await payload.db.drizzle.execute(sql`
      INSERT INTO package_refund_markers (provider, provider_ref, event_type, status)
      VALUES ('STRIPE', ${pi}, 'purchase.fully_refunded', 'REVOKED')`)

    const outcome = await restoreBookingCredits(payload, reservationId)
    expect(outcome).toMatchObject({ branch: 'revoked', spendableDelta: 0 })
    expect(outcome.ledgerRowIds).toHaveLength(2)
    expect((await availableBalance(payload, clientId)).available).toBe(0)
    const rows = await payload.db.drizzle.execute(sql`
      SELECT type, grant_ref_id FROM credit_ledger
      WHERE id = ${outcome.ledgerRowIds[0]} OR id = ${outcome.ledgerRowIds[1]}
      ORDER BY id`)
    expect(rows.rows).toEqual([
      expect.objectContaining({ type: 'restore', grant_ref_id: null }),
      expect.objectContaining({ type: 'expire', grant_ref_id: outcome.ledgerRowIds[0] }),
    ])
  })

  it('reuses the caller transaction and rolls restore rows back with it', async () => {
    const clientId = await createClient()
    const membership = await createMembership(clientId)
    await grant(clientId, membership.membershipId, membership.planVersionId, 'rollback-grant', new Date(Date.now() + 30 * 86400000))
    const consumed = await consumeCredits(payload, { clientId, creditsCount: 1, sourceRef: 'rollback-consume', reason: 'test' })
    const reservationId = await seedSnapshot(clientId, consumed.lots[0]!.grantId, membership.membershipId)

    await expect(payload.db.drizzle.transaction(async (trx) => {
      await restoreBookingCredits(payload, reservationId, { trx: trx as unknown as BookingTrx })
      throw new Error('ROLLBACK_TEST')
    })).rejects.toThrow('ROLLBACK_TEST')
    expect((await availableBalance(payload, clientId)).available).toBe(0)
    const restores = await payload.db.drizzle.execute(sql`
      SELECT count(*) AS n FROM credit_ledger WHERE type = 'restore' AND client_id = ${clientId}`)
    expect(Number(restores.rows?.[0]?.n)).toBe(0)
  })
})
