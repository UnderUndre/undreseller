import { sql } from '@payloadcms/db-postgres'
import { getPayload } from 'payload'
import { describe, expect, it } from 'vitest'

import configPromise from '@payload-config'
import { beforeAll } from 'vitest'
import { resetBookingTables } from './helpers/reset003'
import { seedRefundQuiescence } from './helpers/refundQuiescence'

import {
  applyGatewayEvent,
  cancelBooking,
  createBooking,
} from '@/lib/booking/bookingService'
import { resolveRefundRequest } from '@/lib/booking/refundService'
import { isBeforeCancellationCutoff } from '@/lib/payments/amounts'
import type { GatewayRefund, PaymentGateway } from '@/lib/payments/stripeGateway'
import { runOrderRefund } from '@/jobs/orderRefund'
import type { OrderRefundInput } from '@/lib/refunds/types'

/**
 * Refund policy (spec 003 FR-304, review F2/F13): TC-003-011/012 + cutoff BVA.
 * Strictly exclusive boundary: auto-refund only while now < start - cutoff.
 */

const payload = await getPayload({ config: configPromise })

beforeAll(async () => {
  await resetBookingTables(payload)
  // The default-resource lookup needs exactly one active master after the truncate.
  await payload.create({
    collection: 'resources',
    data: { name: '003 Test Master', active: true },
    overrideAccess: true,
  })
})

function fakeGateway(): PaymentGateway & { refundCalls: string[]; failRefund: boolean } {
  const g = {
    refundCalls: [] as string[],
    failRefund: false,
    async createPaymentIntent({ amountMinor, bookingId }: { amountMinor: number; bookingId: number }) {
      return { id: `pi_test_${bookingId}`, clientSecret: null }
    },
    async createRefund({ paymentIntentId }: { paymentIntentId: string }) {
      if (g.failRefund) throw new Error('refund declined')
      g.refundCalls.push(paymentIntentId)
      return { id: `re_${paymentIntentId}` }
    },
  }
  return g
}

let hourCursor = 181

async function createPrepaid(hoursAhead: number, cutoffHours = 3) {
  void hoursAhead
  const hoursAheadEffective = (hourCursor += 2) + 0.5 + Math.random() * 0.2
  const product = await payload.create({
    collection: 'products',
    data: {
      title: `Refund Svc ${cutoffHours}`,
      slug: `refund-svc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      bookable: true,
      durationMin: 60,
      priceInUSD: 40,
      paymentMode: 'FULL_PREPAYMENT',
      cancellationCutoffHours: cutoffHours,
      layout: [],
    },
    overrideAccess: true,
  })
  const gw = fakeGateway()
  const created = await createBooking(payload, {
    productId: String(product.id),
    start: new Date(Date.now() + hoursAheadEffective * 60 * 60 * 1000).toISOString(),
    customerName: `RefundUser${Date.now() % 100000}`,
    customerPhone: '+70000000030',
    customerEmail: 'refund@example.com',
    gateway: gw,
  })
  // Pay: webhook confirms → order 'completed' (money captured)
  const outcome = await applyGatewayEvent(payload, {
    provider: 'STRIPE',
    eventId: crypto.randomUUID(),
    admittedAt: new Date(),
    providerRef: `pi_test_${created.reservationId}`,
    eventType: 'payment_intent.succeeded',
    amountMinor: 4000,
    currency: 'usd',
  })
  if (outcome.outcome !== 'confirmed') {
    throw new Error(`confirm failed: ${JSON.stringify(outcome)}`)
  }
  return { created, gw }
}

describe('T321 — refund policy (FR-304)', () => {
  it('cancel BEFORE cutoff → durable refund attempt + job, no direct Stripe call (TC-003-011)', async () => {
    const { created, gw } = await createPrepaid(48)
    const res = await cancelBooking(
      payload,
      String(created.reservationId),
      created.cancelToken,
      new Date(),
      gw,
    )
    expect(res.refund).toBe('refund_requested')
    expect(gw.refundCalls).toEqual([])
    const db: any = payload.db
    const rows = await db.execute({
      drizzle: db.drizzle,
      sql: sql`SELECT status, refund_attempt_id FROM orders WHERE id = ${created.orderId}`,
    })
    expect(rows.rows[0]).toMatchObject({ status: 'refund_requested' })
    expect(rows.rows[0].refund_attempt_id).toBeTruthy()
    const jobs = await db.execute({
      drizzle: db.drizzle,
      sql: sql`SELECT count(*) AS n FROM payload_jobs WHERE task_slug = 'order-refund' AND input->>'orderId' = ${String(created.orderId)}`,
    })
    expect(Number(jobs.rows[0].n)).toBe(1)
  })

  it('cancel AFTER cutoff → refund_requested, NO auto refund (TC-003-012)', async () => {
    // start inside the cutoff window: ~1h ahead with a 3h cutoff → post-boundary
    const product = await payload.create({
      collection: 'products',
      data: {
        title: 'Refund Svc Short',
        slug: `refund-short-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        bookable: true,
        durationMin: 60,
        priceInUSD: 40,
        paymentMode: 'FULL_PREPAYMENT',
        cancellationCutoffHours: 3,
        layout: [],
      },
      overrideAccess: true,
    })
    const gw = fakeGateway()
    const created = await createBooking(payload, {
      productId: String(product.id),
      start: new Date(Date.now() + (1 + Math.random() * 0.1) * 60 * 60 * 1000).toISOString(),
      customerName: `RefundUser${Date.now() % 100000}`,
      customerPhone: '+70000000030',
      customerEmail: 'refund@example.com',
      gateway: gw,
    })
    await applyGatewayEvent(payload, {
      provider: 'STRIPE',
      eventId: crypto.randomUUID(),
      admittedAt: new Date(),
      providerRef: `pi_test_${created.reservationId}`,
      eventType: 'payment_intent.succeeded',
      amountMinor: 4000,
      currency: 'usd',
    })
    const res = await cancelBooking(
      payload,
      String(created.reservationId),
      created.cancelToken,
      new Date(),
      gw,
    )
    expect(res.refund).toBe('refund_requested')
    expect(gw.refundCalls).toHaveLength(0)
    const db: any = payload.db
    const rows = await db.execute({
      drizzle: db.drizzle,
      sql: sql`SELECT status, refund_attempt_id FROM orders WHERE id = ${created.orderId}`,
    })
    expect(rows.rows[0]).toMatchObject({ status: 'refund_requested', refund_attempt_id: null })
    const jobs = await db.execute({
      drizzle: db.drizzle,
      sql: sql`SELECT count(*) AS n FROM payload_jobs WHERE task_slug = 'order-refund' AND input->>'orderId' = ${String(created.orderId)}`,
    })
    expect(Number(jobs.rows[0].n)).toBe(0)

    // Staff resolution (FR-304): reject → refund_rejected (terminal)
    const rejected = await resolveRefundRequest(payload, {
      orderId: String(created.orderId),
      action: 'reject',
      actorId: 'test-operator',
      gateway: gw,
    })
    expect(rejected.status).toBe('refund_rejected')
  })

  it('BVA: exactly AT the boundary (now == start - cutoff) → staff path (exclusive, review F13)', () => {
    const start = new Date('2026-11-10T10:00:00.000Z')
    const cutoffAt = new Date(start.getTime() - 3 * 60 * 60 * 1000)
    expect(isBeforeCancellationCutoff({ start, cancellationCutoffHours: 3, now: new Date(cutoffAt.getTime() - 1) })).toBe(true)
    expect(isBeforeCancellationCutoff({ start, cancellationCutoffHours: 3, now: cutoffAt })).toBe(false)
    expect(isBeforeCancellationCutoff({ start, cancellationCutoffHours: 3, now: new Date(cutoffAt.getTime() + 1) })).toBe(false)
  })

  it('staff approve admits a durable attempt; worker records authoritative failure and blocks re-approve', async () => {
    const product = await payload.create({
      collection: 'products',
      data: {
        title: 'Refund Svc Short 2',
        slug: `refund-short2-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        bookable: true,
        durationMin: 60,
        priceInUSD: 40,
        paymentMode: 'FULL_PREPAYMENT',
        cancellationCutoffHours: 3,
        layout: [],
      },
      overrideAccess: true,
    })
    const gw = fakeGateway()
    const created = await createBooking(payload, {
      productId: String(product.id),
      start: new Date(Date.now() + (1 + Math.random() * 0.1) * 60 * 60 * 1000).toISOString(),
      customerName: `RefundUser${Date.now() % 100000}`,
      customerPhone: '+70000000032',
      customerEmail: 'refund@example.com',
      gateway: gw,
    })
    const pi = `pi_test_${created.reservationId}`
    await applyGatewayEvent(payload, {
      provider: 'STRIPE',
      eventId: crypto.randomUUID(),
      admittedAt: new Date(),
      providerRef: pi,
      eventType: 'payment_intent.succeeded',
      amountMinor: 4000,
      currency: 'usd',
    })
    await cancelBooking(payload, String(created.reservationId), created.cancelToken, new Date(), gw)
    const proof = await seedRefundQuiescence(payload, { orderId: created.orderId, pi, scope: 'account' })

    const refunds: GatewayRefund[] = []
    const durableGateway: PaymentGateway = {
      async createPaymentIntent({ bookingId }) {
        return { id: `pi_durable_${bookingId}`, clientSecret: null }
      },
      async createRefund(params) {
        refunds.push({
          id: `re_failed_${params.attemptId}`,
          paymentIntentId: params.paymentIntentId,
          amount: params.amountMinor ?? 0,
          currency: params.currency ?? 'usd',
          status: 'failed',
          metadata: {
            orderId: String(params.orderId),
            attemptId: params.attemptId ?? '',
            retryGeneration: String(params.retryGeneration),
            idempotencyKey: params.idempotencyKey ?? '',
          },
        })
        return { id: `re_failed_${params.attemptId}` }
      },
      async listRefunds({ paymentIntentId }) {
        return { data: refunds.filter((refund) => refund.paymentIntentId === paymentIntentId), hasMore: false }
      },
    }

    const approved = await resolveRefundRequest(payload, {
      orderId: String(created.orderId),
      action: 'approve',
      reason: 'staff approval',
      actorId: 'test-operator',
      changeRecordId: proof.changeRecordId,
      gateway: durableGateway,
    })
    expect(approved).toMatchObject({ status: 'refund_requested', retryGeneration: 0, previousAttemptId: null })

    const db: any = payload.db
    const jobs = await db.execute({
      drizzle: db.drizzle,
      sql: sql`SELECT input FROM payload_jobs WHERE task_slug = 'order-refund' AND input->>'orderId' = ${String(created.orderId)} ORDER BY id DESC LIMIT 1`,
    })
    const jobInput = jobs.rows[0].input as OrderRefundInput
    const outcome = await runOrderRefund(payload, jobInput, durableGateway)
    expect(outcome).toBe('provider-failed')
    const order = await db.execute({
      drizzle: db.drizzle,
      sql: sql`SELECT status FROM orders WHERE id = ${created.orderId}`,
    })
    expect(order.rows[0].status).toBe('refund_failed')
    const alert = await db.execute({
      drizzle: db.drizzle,
      sql: sql`SELECT count(*) AS n FROM audit_events WHERE aggregate_type = 'ORDER' AND aggregate_id = ${String(created.orderId)} AND action = 'payment.alert'`,
    })
    expect(Number(alert.rows[0].n)).toBeGreaterThanOrEqual(1)
    const again = await resolveRefundRequest(payload, {
      orderId: String(created.orderId),
      action: 'approve',
      reason: 'staff approval',
      actorId: 'test-operator',
      gateway: durableGateway,
    })
    expect(again.status).toBe('ALREADY_RESOLVED')
  })

  it('free-track cancel (no money) → no refund fields, order cancelled (0 regressions)', async () => {
    const product = await payload.create({
      collection: 'products',
      data: {
        title: 'Free Svc',
        slug: `free-svc-${Date.now()}`,
        bookable: true,
        durationMin: 30,
        priceInUSD: 10,
        layout: [],
      },
      overrideAccess: true,
    })
    const created = await createBooking(payload, {
      productId: String(product.id),
      start: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
      customerName: 'FreeCancel',
      customerPhone: '+70000000031',
    })
    const gw = fakeGateway()
    const res = await cancelBooking(
      payload,
      String(created.reservationId),
      created.cancelToken,
      new Date(),
      gw,
    )
    expect(res.refund).toBeUndefined()
    expect(gw.refundCalls).toHaveLength(0)
  })
})
