import { sql } from '@payloadcms/db-postgres'
import { getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import configPromise from '@payload-config'

import { applyGatewayEvent, cancelBooking, createBooking } from '@/lib/booking/bookingService'
import { consumeCredits, grantCredits } from '@/lib/memberships/creditLedger'
import type { PaymentGateway } from '@/lib/payments/stripeGateway'
import { ensure017RefundSchema } from './helpers/ensure017RefundSchema'
import { resetBookingTables } from './helpers/reset003'

const payload = await getPayload({ config: configPromise })

beforeAll(async () => {
  await resetBookingTables(payload)
  await payload.db.drizzle.execute(sql`
    TRUNCATE TABLE credit_ledger, memberships, plan_versions_rels, plan_versions, membership_plans
    RESTART IDENTITY CASCADE`)
  await ensure017RefundSchema(payload)
  await payload.create({
    collection: 'resources',
    data: { name: '017 Late Payment Master', active: true },
    overrideAccess: true,
  })
})

afterAll(async () => {
  await payload.db.drizzle.execute(sql`
    DROP TRIGGER IF EXISTS late_payment_conflict_trigger ON slot_reservations;
    DROP FUNCTION IF EXISTS late_payment_conflict();
    DROP TABLE IF EXISTS package_refund_markers;
  `)
})

function fakeGateway(): PaymentGateway {
  return {
    async createPaymentIntent({ bookingId }: { amountMinor: number; bookingId: number }) {
      void bookingId
      return { id: `pi_late_${bookingId}`, clientSecret: null }
    },
    async createRefund({ paymentIntentId }: { paymentIntentId: string }) {
      return { id: `re_${paymentIntentId}` }
    },
  }
}

let bookingCursor = 0

async function createCoveredBooking(cancel = true) {
  bookingCursor += 3
  const email = `late-payment-${Date.now()}-${Math.random()}@example.com`
  const user = await payload.create({
    collection: 'users',
    data: { name: 'Late Payment', email, password: 'test-password-123' },
    overrideAccess: true,
  })
  const clientId = Number(user.id)
  const covered = await payload.create({
    collection: 'products',
    data: {
      title: 'Covered Service',
      slug: `late-covered-${Date.now()}-${Math.random()}`,
      bookable: true,
      durationMin: 60,
      priceInUSD: 40,
      paymentMode: 'FULL_PREPAYMENT',
      cancellationCutoffHours: 3,
      layout: [],
    },
    overrideAccess: true,
  })
  const paid = await payload.create({
    collection: 'products',
    data: {
      title: 'Paid Service',
      slug: `late-paid-${Date.now()}-${Math.random()}`,
      bookable: true,
      durationMin: 60,
      priceInUSD: 20,
      paymentMode: 'FULL_PREPAYMENT',
      cancellationCutoffHours: 3,
      layout: [],
    },
    overrideAccess: true,
  })
  const planResult = await payload.db.drizzle.execute(sql`
    INSERT INTO membership_plans (kind, grant_source, active, owner_role, title, created_at, updated_at)
    VALUES ('visits', 'package', true, 'owner', 'Late Package', now(), now())
    RETURNING id`)
  const planId = Number(planResult.rows?.[0]?.id)
  const versionResult = await payload.db.drizzle.execute(sql`
    INSERT INTO plan_versions (plan_id, version, visits_count, price_minor, currency, rules, created_at, updated_at)
    VALUES (${planId}, 1, 1, 4000, 'USD', '{"expiryDays":90}'::jsonb, now(), now())
    RETURNING id`)
  const planVersionId = Number(versionResult.rows?.[0]?.id)
  await payload.db.drizzle.execute(sql`
    INSERT INTO plan_versions_rels (parent_id, path, products_id)
    VALUES (${planVersionId}, 'products', ${covered.id})`)
  const membershipResult = await payload.db.drizzle.execute(sql`
    INSERT INTO memberships (client_id, plan_version_id, grant_source, kind, status, created_at, updated_at)
    VALUES (${clientId}, ${planVersionId}, 'package', 'visits', 'active', now(), now())
    RETURNING id`)
  const membershipId = Number(membershipResult.rows?.[0]?.id)
  await grantCredits(payload, {
    clientId,
    membershipId,
    planVersionId,
    creditsCount: 1,
    sourceRef: `late-grant:${clientId}`,
    reason: 'test',
    expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
  })

  const start = new Date(Date.now() + (72 + bookingCursor) * 60 * 60 * 1000)
  const gateway = fakeGateway()
  const booking = await createBooking(payload, {
    productId: String(covered.id),
    items: [String(covered.id), String(paid.id)],
    start: start.toISOString(),
    customerName: 'Late Payment',
    customerPhone: '+70000000050',
    customerEmail: email,
    gateway,
  })
  const paymentIntentId = booking.paymentIntentId
  if (!paymentIntentId) throw new Error('expected a PaymentIntent for the partially covered booking')
  if (cancel) await cancelBooking(payload, String(booking.reservationId), booking.cancelToken)
  return { ...booking, paymentIntentId, clientId, start }
}

function lateEvent(booking: { paymentIntentId: string; orderId: number }, admittedAt: Date) {
  void booking.orderId
  return {
    provider: 'STRIPE',
    eventId: crypto.randomUUID(),
    admittedAt,
    providerRef: booking.paymentIntentId as string,
    eventType: 'payment_intent.succeeded' as const,
    amountMinor: 2000,
    currency: 'USD',
  }
}

async function snapshot(reservationId: number) {
  const rows = await payload.db.drizzle.execute(sql`
    SELECT settlement_json, status, schedule_version FROM slot_reservations WHERE id = ${reservationId}`)
  const row = rows.rows?.[0] as
    | { settlement_json: { restoreGeneration?: number; coveredByCredit?: unknown[] }; status: string; schedule_version: number }
    | undefined
  return row
}

async function lateConsumeCount(reservationId: number, generation: number) {
  const rows = await payload.db.drizzle.execute(sql`
    SELECT count(*) AS n FROM credit_ledger
    WHERE type = 'consume' AND source_ref LIKE ${`booking:res${reservationId}:late:g${generation}:p%`}`)
  return Number(rows.rows?.[0]?.n)
}

describe('T018/T019 late-payment savepoint recovery', () => {
  it('re-consumes credits and persists restoreGeneration when admittedAt < start_time', async () => {
    const booking = await createCoveredBooking()
    const result = await applyGatewayEvent(
      payload,
      lateEvent(booking, new Date(booking.start.getTime() - 1)),
    )
    expect(result.outcome).toBe('late-reconfirmed')
    const state = await snapshot(booking.reservationId)
    expect(state).toMatchObject({ status: 'BOOKED' })
    expect(state?.settlement_json.restoreGeneration).toBe(1)
    expect(state?.settlement_json.coveredByCredit).toHaveLength(1)
    expect(await lateConsumeCount(booking.reservationId, 1)).toBe(1)
  })

  it('treats admittedAt === start_time as ineligible and keeps generation unchanged', async () => {
    const booking = await createCoveredBooking()
    const result = await applyGatewayEvent(payload, lateEvent(booking, booking.start))
    expect(result.outcome).toBe('paid-requires-resolution')
    const state = await snapshot(booking.reservationId)
    expect(state).toMatchObject({ status: 'RELEASED' })
    expect(state?.settlement_json.restoreGeneration).toBe(0)
    expect(await lateConsumeCount(booking.reservationId, 1)).toBe(0)
    const audits = await payload.db.drizzle.execute(sql`
      SELECT count(*) AS n FROM audit_events
      WHERE action = 'order.paid_requires_resolution.entered' AND aggregate_id = ${String(booking.orderId)}
        AND metadata_json->>'reason' = 'ADMITTED_AT_NOT_BEFORE_START'`)
    expect(Number(audits.rows?.[0]?.n)).toBe(1)
  })

  it('rolls back partial re-consume on credit shortfall and records resolution', async () => {
    const booking = await createCoveredBooking()
    await consumeCredits(payload, {
      clientId: booking.clientId,
      creditsCount: 1,
      sourceRef: `late-drain:${booking.clientId}`,
      reason: 'test',
    })
    const result = await applyGatewayEvent(
      payload,
      lateEvent(booking, new Date(booking.start.getTime() - 1)),
    )
    expect(result.outcome).toBe('paid-requires-resolution')
    const state = await snapshot(booking.reservationId)
    expect(state).toMatchObject({ status: 'RELEASED' })
    expect(state?.settlement_json.restoreGeneration).toBe(0)
    expect(await lateConsumeCount(booking.reservationId, 1)).toBe(0)
    const audits = await payload.db.drizzle.execute(sql`
      SELECT count(*) AS n FROM audit_events
      WHERE action = 'order.paid_requires_resolution.entered' AND aggregate_id = ${String(booking.orderId)}
        AND metadata_json->>'reason' = 'CREDIT_SHORTFALL'`)
    expect(Number(audits.rows?.[0]?.n)).toBe(1)
  })

  it('rolls back all tentative writes on real 23P01 and resolves in the outer transaction', async () => {
    const booking = await createCoveredBooking()
    await payload.db.drizzle.execute(sql`
      CREATE OR REPLACE FUNCTION late_payment_conflict() RETURNS trigger AS $$
      BEGIN
        INSERT INTO slot_reservations
          (resource_id, item_id, start_time, end_time, total_duration_min, status, schedule_version,
           buffer_before_min, buffer_after_min, customer_name, customer_phone, created_at, updated_at)
        VALUES
          (NEW.resource_id, NEW.item_id, NEW.start_time, NEW.end_time, NEW.total_duration_min, 'HELD', 1,
           NEW.buffer_before_min, NEW.buffer_after_min, 'Conflict', '+70000000051', now(), now());
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER late_payment_conflict_trigger
      BEFORE UPDATE ON slot_reservations
      FOR EACH ROW WHEN (OLD.status = 'RELEASED' AND NEW.status = 'BOOKED')
      EXECUTE FUNCTION late_payment_conflict();`)

    const result = await applyGatewayEvent(
      payload,
      lateEvent(booking, new Date(booking.start.getTime() - 1)),
    )
    expect(result.outcome).toBe('paid-requires-resolution')
    const state = await snapshot(booking.reservationId)
    expect(state).toMatchObject({ status: 'RELEASED' })
    expect(state?.settlement_json.restoreGeneration).toBe(0)
    expect(await lateConsumeCount(booking.reservationId, 1)).toBe(0)
    const conflicts = await payload.db.drizzle.execute(sql`
      SELECT count(*) AS n FROM slot_reservations WHERE customer_name = 'Conflict'`)
    expect(Number(conflicts.rows?.[0]?.n)).toBe(0)
    const audits = await payload.db.drizzle.execute(sql`
      SELECT count(*) AS n FROM audit_events
      WHERE action = 'order.paid_requires_resolution.entered' AND aggregate_id = ${String(booking.orderId)}
        AND metadata_json->>'reason' = 'SLOT_TAKEN'`)
    expect(Number(audits.rows?.[0]?.n)).toBe(1)
  })

  it('rolls back a release when caller-transaction credit restore fails', async () => {
    const booking = await createCoveredBooking(false)
    await payload.db.drizzle.execute(sql`
      CREATE FUNCTION fail_restore_for_release() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'RESTORE_FAILED';
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER fail_restore_for_release_trigger
      BEFORE INSERT ON credit_ledger
      FOR EACH ROW WHEN (NEW.type = 'restore')
      EXECUTE FUNCTION fail_restore_for_release();`)
    try {
      await expect(
        cancelBooking(payload, String(booking.reservationId), booking.cancelToken),
      ).rejects.toMatchObject({ cause: expect.objectContaining({ message: 'RESTORE_FAILED' }) })
    } finally {
      await payload.db.drizzle.execute(sql`
        DROP TRIGGER IF EXISTS fail_restore_for_release_trigger ON credit_ledger;
        DROP FUNCTION IF EXISTS fail_restore_for_release();`)
    }
    const rows = await payload.db.drizzle.execute(sql`
      SELECT sr.status, o.status AS order_status
      FROM slot_reservations sr JOIN orders o ON o.id = sr.order_id
      WHERE sr.id = ${booking.reservationId}`)
    expect(rows.rows?.[0]).toMatchObject({ status: 'HELD', order_status: 'processing' })
  })
})
