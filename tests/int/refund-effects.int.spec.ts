import { sql } from '@payloadcms/db-postgres'
import { getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import configPromise from '@payload-config'

import { applyGatewayEvent, createBooking } from '@/lib/booking/bookingService'
import { fulfillPackagePurchase } from '@/lib/memberships/packageFulfillment'
import type { PaymentGateway } from '@/lib/payments/stripeGateway'
import { ensure017RefundSchema } from './helpers/ensure017RefundSchema'
import { resetBookingTables } from './helpers/reset003'

const payload = await getPayload({ config: configPromise })

beforeAll(async () => {
  await resetBookingTables(payload)
  await ensure017RefundSchema(payload)
  await payload.create({
    collection: 'resources',
    data: { name: '017 Refund Test Master', active: true },
    overrideAccess: true,
  })
})

afterAll(async () => {
  await payload.db.drizzle.execute(sql`DROP TABLE IF EXISTS package_refund_markers`)
})

function fakeGateway(): PaymentGateway {
  return {
    async createPaymentIntent({ amountMinor, bookingId }: { amountMinor: number; bookingId: number }) {
      void amountMinor
      return { id: `pi_test_${bookingId}`, clientSecret: null }
    },
    async createRefund({ paymentIntentId }: { paymentIntentId: string }) {
      return { id: `re_${paymentIntentId}` }
    },
  }
}

let slotCursor = 0

async function createPrepaid() {
  slotCursor += 2
  const product = await payload.create({
    collection: 'products',
    data: {
      title: `017 Refund Service ${slotCursor}`,
      slug: `017-refund-${Date.now()}-${slotCursor}`,
      bookable: true,
      durationMin: 60,
      priceInUSD: 40,
      paymentMode: 'FULL_PREPAYMENT',
      cancellationCutoffHours: 3,
      layout: [],
    },
    overrideAccess: true,
  })
  const start = new Date(Date.now() + (48 + slotCursor) * 60 * 60 * 1000)
  const created = await createBooking(payload, {
    productId: String(product.id),
    start: start.toISOString(),
    customerName: `Refund ${slotCursor}`,
    customerPhone: '+70000000040',
    customerEmail: 'refund-effects@example.com',
    gateway: fakeGateway(),
  })
  const pi = `pi_test_${created.reservationId}`
  const paid = await applyGatewayEvent(payload, {
    provider: 'STRIPE',
    eventId: crypto.randomUUID(),
    admittedAt: new Date(),
    providerRef: pi,
    eventType: 'payment_intent.succeeded',
    amountMinor: 4000,
    currency: 'usd',
  })
  expect(paid.outcome).toBe('confirmed')
  return { ...created, pi }
}

function refundInput(pi: string, overrides: Record<string, unknown> = {}) {
  return {
    provider: 'STRIPE',
    eventId: crypto.randomUUID(),
    admittedAt: new Date(),
    providerRef: pi,
    eventType: 'charge.refunded' as const,
    chargeAmountMinor: 4000,
    amountRefundedMinor: 4000,
    providerStatus: 'succeeded',
    currency: 'usd',
    ...overrides,
  }
}

async function createPackage() {
  const user = await payload.create({
    collection: 'users',
    data: {
      name: 'Package Refund',
      email: `package-refund-${Date.now()}-${Math.random()}@example.com`,
      password: 'test-password-123',
    },
    overrideAccess: true,
  })
  const planResult = await payload.db.drizzle.execute(sql`
    INSERT INTO membership_plans (kind, grant_source, active, owner_role, title, created_at, updated_at)
    VALUES ('visits', 'package', true, 'owner', 'Refund Package', now(), now())
    RETURNING id`)
  const planId = Number(planResult.rows?.[0]?.id)
  const versionResult = await payload.db.drizzle.execute(sql`
    INSERT INTO plan_versions (plan_id, version, visits_count, price_minor, currency, rules, created_at, updated_at)
    VALUES (${planId}, 1, 4, 4000, 'USD', '{"expiryDays":90}'::jsonb, now(), now())
    RETURNING id`)
  const planVersionId = Number(versionResult.rows?.[0]?.id)
  return { clientId: Number(user.id), planVersionId }
}

describe('T017/T020 full refund effects', () => {
  it('refunds a future active booking and releases it once', async () => {
    const booking = await createPrepaid()
    const result = await applyGatewayEvent(payload, refundInput(booking.pi))
    expect(result.outcome).toBe('refunded-settled')

    const rows = await payload.db.drizzle.execute(sql`
      SELECT o.status AS order_status, sr.status AS res_status,
             (SELECT count(*) FROM package_refund_markers m WHERE m.provider_ref = ${booking.pi}) AS markers
      FROM orders o JOIN slot_reservations sr ON sr.order_id = o.id
      WHERE o.id = ${booking.orderId}`)
    expect(rows.rows?.[0]).toMatchObject({ order_status: 'refunded', res_status: 'RELEASED' })
    expect(Number(rows.rows?.[0]?.markers)).toBe(1)

    const replay = await applyGatewayEvent(payload, refundInput(booking.pi, { eventId: crypto.randomUUID() }))
    expect(replay.outcome).toBe('refunded-settled')
    const markers = await payload.db.drizzle.execute(
      sql`SELECT count(*) AS n FROM package_refund_markers WHERE provider_ref = ${booking.pi}`,
    )
    expect(Number(markers.rows?.[0]?.n)).toBe(1)
  })

  it('does not release or restore an already released future booking twice', async () => {
    const booking = await createPrepaid()
    await payload.db.drizzle.execute(sql`
      UPDATE slot_reservations SET status = 'RELEASED', schedule_version = schedule_version + 1
      WHERE id = ${booking.reservationId}`)
    await payload.db.drizzle.execute(sql`UPDATE orders SET status = 'cancelled' WHERE id = ${booking.orderId}`)

    const result = await applyGatewayEvent(payload, refundInput(booking.pi))
    expect(result.outcome).toBe('refund-released-booking')
    const rows = await payload.db.drizzle.execute(sql`
      SELECT o.status AS order_status, sr.status AS res_status, sr.schedule_version
      FROM orders o JOIN slot_reservations sr ON sr.order_id = o.id
      WHERE o.id = ${booking.orderId}`)
    expect(rows.rows?.[0]).toMatchObject({ order_status: 'refunded', res_status: 'RELEASED' })
  })

  it('keeps past service history and alerts without releasing the slot', async () => {
    const booking = await createPrepaid()
    await payload.db.drizzle.execute(sql`
      UPDATE slot_reservations
      SET start_time = now() - interval '2 hours', end_time = now() - interval '1 hour'
      WHERE id = ${booking.reservationId}`)

    const result = await applyGatewayEvent(payload, refundInput(booking.pi))
    expect(result.outcome).toBe('refund-past-service')
    const rows = await payload.db.drizzle.execute(sql`
      SELECT o.status AS order_status, sr.status AS res_status
      FROM orders o JOIN slot_reservations sr ON sr.order_id = o.id
      WHERE o.id = ${booking.orderId}`)
    expect(rows.rows?.[0]).toMatchObject({ order_status: 'completed', res_status: 'BOOKED' })
    const alerts = await payload.db.drizzle.execute(sql`
      SELECT count(*) AS n FROM audit_events
      WHERE action = 'payment.alert' AND aggregate_id = ${String(booking.orderId)}
        AND metadata_json->>'reason' = 'REFUND_PAST_SERVICE'`)
    expect(Number(alerts.rows?.[0]?.n)).toBe(1)
  })

  it('commits a partial refund alert without marker or entitlement mutation', async () => {
    const booking = await createPrepaid()
    const result = await applyGatewayEvent(
      payload,
      refundInput(booking.pi, { amountRefundedMinor: 1000 }),
    )
    expect(result.outcome).toBe('partial-refund')
    const rows = await payload.db.drizzle.execute(sql`
      SELECT o.status AS order_status, sr.status AS res_status,
             (SELECT count(*) FROM package_refund_markers m WHERE m.provider_ref = ${booking.pi}) AS markers
      FROM orders o JOIN slot_reservations sr ON sr.order_id = o.id
      WHERE o.id = ${booking.orderId}`)
    expect(rows.rows?.[0]).toMatchObject({ order_status: 'completed', res_status: 'BOOKED' })
    expect(Number(rows.rows?.[0]?.markers)).toBe(0)
  })

  it('rejects unsafe refund amounts with 5xx-equivalent failure and no marker', async () => {
    const booking = await createPrepaid()
    await expect(
      applyGatewayEvent(payload, refundInput(booking.pi, { amountRefundedMinor: 4000.5 })),
    ).rejects.toThrow('REFUND_AMOUNT_MISMATCH')
    const markers = await payload.db.drizzle.execute(
      sql`SELECT count(*) AS n FROM package_refund_markers WHERE provider_ref = ${booking.pi}`,
    )
    expect(Number(markers.rows?.[0]?.n)).toBe(0)
  })

  it('blocks package fulfillment after a pre-fulfillment full refund marker', async () => {
    const pkg = await createPackage()
    const pi = `pi_pre_fulfillment_${Date.now()}`
    const result = await applyGatewayEvent(
      payload,
      refundInput(pi, { chargeAmountMinor: 4000, amountRefundedMinor: 4000 }),
    )
    expect(result.outcome).toBe('refunded-settled')

    const fulfilled = await fulfillPackagePurchase(payload, pkg, pi)
    expect(fulfilled).toMatchObject({ granted: 0, revoked: true })
    const memberships = await payload.db.drizzle.execute(
      sql`SELECT count(*) AS n FROM memberships WHERE client_id = ${pkg.clientId}`,
    )
    expect(Number(memberships.rows?.[0]?.n)).toBe(0)
  })

  it('revokes grant and standalone restore lots for a fulfilled package', async () => {
    const pkg = await createPackage()
    const pi = `pi_package_revoke_${Date.now()}`
    const fulfilled = await fulfillPackagePurchase(payload, pkg, pi)
    expect(fulfilled.granted).toBe(4)

    const membership = await payload.db.drizzle.execute(sql`
      SELECT id FROM memberships WHERE client_id = ${pkg.clientId} ORDER BY id DESC LIMIT 1`)
    const membershipId = Number(membership.rows?.[0]?.id)
    await payload.db.drizzle.execute(sql`
      INSERT INTO credit_ledger
        (client_id, membership_id, plan_version_id, type, amount, grant_ref_id, source_ref, reason, expires_at, created_at, updated_at)
      VALUES (${pkg.clientId}, ${membershipId}, ${pkg.planVersionId}, 'restore', 1, null,
              'standalone-restore', 'test', null, now(), now())`)

    const result = await applyGatewayEvent(
      payload,
      refundInput(pi, { chargeAmountMinor: 4000, amountRefundedMinor: 4000 }),
    )
    expect(result.outcome).toBe('refunded-settled')
    const rows = await payload.db.drizzle.execute(sql`
      SELECT m.status,
        (SELECT count(*) FROM credit_ledger l WHERE l.membership_id = m.id AND l.type = 'expire'
          AND l.source_ref LIKE ${`refund:${pi}:lot:%`}) AS expired_lots
      FROM memberships m WHERE m.id = ${membershipId}`)
    expect(rows.rows?.[0]).toMatchObject({ status: 'canceled' })
    expect(Number(rows.rows?.[0]?.expired_lots)).toBe(2)
  })
})
