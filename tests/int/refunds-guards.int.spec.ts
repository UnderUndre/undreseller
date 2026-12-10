import { sql } from '@payloadcms/db-postgres'
import { getPayload } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'

import configPromise from '@payload-config'

import { applyGatewayEvent, cancelBooking, createBooking } from '@/lib/booking/bookingService'
import { resolveRefundRequest } from '@/lib/booking/refundService'
import { runOrderRefund } from '@/jobs/orderRefund'
import { classifyRefundObservation } from '@/lib/refunds/finality'
import {
  createRefundWriteQuiescenceProof,
  verifyRefundWriteQuiescence,
} from '@/lib/refunds/quiescence'
import type { OrderRefundInput } from '@/lib/refunds/types'
import type { GatewayRefund, PaymentGateway } from '@/lib/payments/stripeGateway'
import { ensure017RefundSchema } from './helpers/ensure017RefundSchema'
import { seedRefundQuiescence } from './helpers/refundQuiescence'
import { resetBookingTables } from './helpers/reset003'

const payload = await getPayload({ config: configPromise })

beforeAll(async () => {
  await resetBookingTables(payload)
  await ensure017RefundSchema(payload)
  await payload.create({
    collection: 'resources',
    data: { name: '017 Refund Guard Master', active: true },
    overrideAccess: true,
  })
})

let cursor = 0

function fakeGateway(): PaymentGateway {
  return {
    async createPaymentIntent({ bookingId }) {
      return { id: `pi_guard_${bookingId}`, clientSecret: null }
    },
    async createRefund({ paymentIntentId }) {
      return { id: `re_${paymentIntentId}` }
    },
  }
}

async function createPaidBooking(hoursAhead: number) {
  cursor += 1
  const product = await payload.create({
    collection: 'products',
    data: {
      title: `Guard Service ${cursor}`,
      slug: `guard-${Date.now()}-${cursor}`,
      bookable: true,
      durationMin: 60,
      priceInUSD: 40,
      paymentMode: 'FULL_PREPAYMENT',
      cancellationCutoffHours: 3,
      layout: [],
    },
    overrideAccess: true,
  })
  const booking = await createBooking(payload, {
    productId: String(product.id),
    start: new Date(Date.now() + hoursAhead * 60 * 60 * 1000).toISOString(),
    customerName: `Guard ${cursor}`,
    customerPhone: '+70000000080',
    customerEmail: 'guard@example.com',
    gateway: fakeGateway(),
  })
  const pi = `pi_guard_${booking.reservationId}`
  await applyGatewayEvent(payload, {
    provider: 'STRIPE',
    eventId: crypto.randomUUID(),
    admittedAt: new Date(),
    providerRef: pi,
    eventType: 'payment_intent.succeeded',
    amountMinor: 4000,
    currency: 'usd',
  })
  return { ...booking, pi }
}

async function createRefundRequested() {
  const booking = await createPaidBooking(1)
  await cancelBooking(payload, String(booking.reservationId), booking.cancelToken)
  return booking
}

function durableGateway(mode: 'success' | 'failed' | 'pending' = 'success') {
  const refunds: GatewayRefund[] = []
  const calls: Array<{ attemptId?: string; idempotencyKey?: string }> = []
  const gateway: PaymentGateway = {
    async createPaymentIntent({ bookingId }) {
      return { id: `pi_durable_guard_${bookingId}`, clientSecret: null }
    },
    async createRefund(params) {
      calls.push({ attemptId: params.attemptId, idempotencyKey: params.idempotencyKey })
      refunds.push({
        id: `re_${params.attemptId}`,
        paymentIntentId: params.paymentIntentId,
        amount: params.amountMinor ?? 0,
        currency: params.currency ?? 'usd',
        // Stripe refund statuses are 'succeeded'|'pending'|'failed'|'canceled'
        // (finality classifier contract) — never the local mode label 'success'.
        status: mode === 'success' ? 'succeeded' : mode,
        metadata: {
          orderId: String(params.orderId),
          attemptId: params.attemptId ?? '',
          retryGeneration: String(params.retryGeneration),
          idempotencyKey: params.idempotencyKey ?? '',
        },
      })
      return { id: `re_${params.attemptId}` }
    },
    async listRefunds({ paymentIntentId }) {
      return { data: refunds.filter((refund) => refund.paymentIntentId === paymentIntentId), hasMore: false }
    },
  }
  return { gateway, refunds, calls }
}

async function admit(booking: { orderId: number; pi: string }, gateway: PaymentGateway) {
  const proof = await seedRefundQuiescence(payload, { orderId: booking.orderId, pi: booking.pi, scope: 'account' })
  const result = await resolveRefundRequest(payload, {
    orderId: String(booking.orderId),
    action: 'approve',
    reason: 'guard approval',
    actorId: 'operator-1',
    changeRecordId: proof.changeRecordId,
    gateway,
  })
  if (result.status !== 'refund_requested') throw new Error(`admission failed: ${JSON.stringify(result)}`)
  return { ...result, proof }
}

async function jobInput(orderId: number): Promise<OrderRefundInput> {
  const db = payload.db as unknown as { drizzle: unknown; execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<{ rows?: Array<Record<string, unknown>> }> }
  const rows = await db.execute({
    drizzle: db.drizzle,
    sql: sql`SELECT input FROM payload_jobs WHERE task_slug = 'order-refund' AND input->>'orderId' = ${String(orderId)} ORDER BY id DESC LIMIT 1`,
  })
  return rows.rows?.[0]?.input as OrderRefundInput
}

async function orderState(orderId: number) {
  const db = payload.db as unknown as { drizzle: unknown; execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<{ rows?: Array<Record<string, unknown>> }> }
  const rows = await db.execute({
    drizzle: db.drizzle,
    sql: sql`SELECT status, refund_attempt_id FROM orders WHERE id = ${orderId}`,
  })
  return rows.rows?.[0] as { status: string; refund_attempt_id: string | null }
}

async function markerCount(pi: string): Promise<number> {
  const db = payload.db as unknown as { drizzle: unknown; execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<{ rows?: Array<Record<string, unknown>> }> }
  const rows = await db.execute({
    drizzle: db.drizzle,
    sql: sql`SELECT count(*) AS n FROM package_refund_markers WHERE provider_ref = ${pi}`,
  })
  return Number(rows.rows?.[0]?.n)
}

describe('T022/T026 durable refund guards', () => {
  it('blocks initial approval without quiescence and leaves no attempt/job/provider mutation', async () => {
    const booking = await createRefundRequested()
    const durable = durableGateway()
    await expect(resolveRefundRequest(payload, {
      orderId: String(booking.orderId),
      action: 'approve',
      reason: 'missing proof',
      actorId: 'operator-1',
      gateway: durable.gateway,
    })).rejects.toMatchObject({ code: 'REFUND_QUIESCENCE_REQUIRED' })
    expect(await orderState(booking.orderId)).toMatchObject({ status: 'refund_requested', refund_attempt_id: null })
    expect(durable.calls).toHaveLength(0)
    const db = payload.db as unknown as { drizzle: unknown; execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<{ rows?: Array<Record<string, unknown>> }> }
    const jobs = await db.execute({
      drizzle: db.drizzle,
      sql: sql`SELECT count(*) AS n FROM payload_jobs WHERE task_slug = 'order-refund' AND input->>'orderId' = ${String(booking.orderId)}`,
    })
    expect(Number(jobs.rows?.[0]?.n)).toBe(0)
  })

  it('admits exact initial attempt/key/job and worker success applies effects once', async () => {
    const booking = await createRefundRequested()
    const durable = durableGateway('success')
    const admission = await admit(booking, durable.gateway)
    expect(admission).toMatchObject({ retryGeneration: 0, previousAttemptId: null })
    expect(admission.idempotencyKey).toBe(`refund-${booking.orderId}:${admission.attemptId}`)
    const input = await jobInput(booking.orderId)
    expect(input).toEqual({
      attemptId: admission.attemptId,
      retryGeneration: 0,
      previousAttemptId: null,
      origin: 'staff',
      orderId: booking.orderId,
      pi: booking.pi,
      idempotencyKey: admission.idempotencyKey,
    })
    expect(await runOrderRefund(payload, input, durable.gateway)).toBe('created')
    expect(await orderState(booking.orderId)).toMatchObject({ status: 'refunded', refund_attempt_id: admission.attemptId })
    expect(await markerCount(booking.pi)).toBe(1)

    const replay = await applyGatewayEvent(payload, {
      provider: 'STRIPE',
      eventId: crypto.randomUUID(),
      admittedAt: new Date(),
      providerRef: booking.pi,
      eventType: 'charge.refunded',
      chargeAmountMinor: 4000,
      amountRefundedMinor: 4000,
      providerStatus: 'succeeded',
      currency: 'usd',
    })
    expect(replay.outcome).toBe('refunded-settled')
    expect(await markerCount(booking.pi)).toBe(1)
    expect(durable.calls).toHaveLength(1)
  })

  it('keeps the same attempt/job/key for pending outcomes and never creates twice', async () => {
    const booking = await createRefundRequested()
    const durable = durableGateway('pending')
    const admission = await admit(booking, durable.gateway)
    const input = await jobInput(booking.orderId)
    expect(await runOrderRefund(payload, input, durable.gateway)).toBe('unknown-reconcile')
    expect(await runOrderRefund(payload, input, durable.gateway)).toBe('unknown-reconcile')
    expect(durable.calls).toHaveLength(1)
    expect(await orderState(booking.orderId)).toMatchObject({ status: 'refund_requested', refund_attempt_id: admission.attemptId })
    expect(await jobInput(booking.orderId)).toEqual(input)
  })

  it('allows retry only with terminal-failure evidence and a fresh order-scoped proof', async () => {
    const booking = await createRefundRequested()
    const durable = durableGateway('failed')
    const admission = await admit(booking, durable.gateway)
    const oldInput = await jobInput(booking.orderId)
    expect(await runOrderRefund(payload, oldInput, durable.gateway)).toBe('provider-failed')
    await expect(resolveRefundRequest(payload, {
      orderId: String(booking.orderId),
      action: 'retry',
      reason: 'missing proof',
      actorId: 'operator-1',
      gateway: durable.gateway,
    })).rejects.toMatchObject({ code: 'REFUND_QUIESCENCE_REQUIRED' })

    const proof = await seedRefundQuiescence(payload, { orderId: booking.orderId, pi: booking.pi, scope: 'order' })
    const retry = await resolveRefundRequest(payload, {
      orderId: String(booking.orderId),
      action: 'retry',
      reason: 'terminal failure reconciled',
      actorId: 'operator-1',
      changeRecordId: proof.changeRecordId,
      gateway: durable.gateway,
    })
    expect(retry).toMatchObject({ status: 'refund_requested', retryGeneration: 1, previousAttemptId: admission.attemptId })
    if (retry.status !== 'refund_requested') throw new Error('retry not admitted')
    expect(retry.idempotencyKey).toBe(`refund-${booking.orderId}:${retry.attemptId}`)
    expect(retry.attemptId).not.toBe(admission.attemptId)
    const callsBeforeStale = durable.calls.length
    expect(await runOrderRefund(payload, oldInput, durable.gateway)).toBe('stale-worker')
    expect(durable.calls).toHaveLength(callsBeforeStale)
    expect(await orderState(booking.orderId)).toMatchObject({ status: 'refund_requested', refund_attempt_id: retry.attemptId })
  })

  it('webhook winning before worker makes the worker a no-op', async () => {
    const booking = await createRefundRequested()
    const durable = durableGateway('success')
    const admission = await admit(booking, durable.gateway)
    const input = await jobInput(booking.orderId)
    const webhook = await applyGatewayEvent(payload, {
      provider: 'STRIPE',
      eventId: crypto.randomUUID(),
      admittedAt: new Date(),
      providerRef: booking.pi,
      eventType: 'charge.refunded',
      chargeAmountMinor: 4000,
      amountRefundedMinor: 4000,
      providerStatus: 'succeeded',
      currency: 'usd',
    })
    // Fixture cancels the booking first (slot RELEASED at settle time) — the
    // canonical 017 outcome for this branch is 'refund-released-booking'.
    expect(webhook.outcome).toBe('refund-released-booking')
    expect(await runOrderRefund(payload, input, durable.gateway)).toBe('already-refunded')
    expect(durable.calls).toHaveLength(0)
    expect(await orderState(booking.orderId)).toMatchObject({ status: 'refunded', refund_attempt_id: admission.attemptId })
  })

  it('rejects stale, forged, overlong and writer-unsafe quiescence proofs', () => {
    process.env.REFUND_QUIESCENCE_ISSUER_KEY_ID = 'test-key'
    process.env.REFUND_QUIESCENCE_ISSUER_SECRET = 'test-secret'
    const now = new Date()
    const base = {
      changeRecordId: 'change-1',
      provider: 'stripe' as const,
      accountId: 'acct_1',
      scope: 'order' as const,
      orderId: 1,
      pi: 'pi_1',
      control: 'verified-single-writer' as const,
      issuer: 'instance-devops',
      keyId: 'test-key',
      actor: 'verifier',
      providerAuditEventId: 'evt_1',
      providerVerifiedAt: now.toISOString(),
      otherRefundWritersExcluded: true,
      evidenceRef: 'evidence',
      issuedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 60_000).toISOString(),
      verifiedAt: now.toISOString(),
    }
    const proof = createRefundWriteQuiescenceProof(base, 'test-secret')
    expect(verifyRefundWriteQuiescence(proof, now)).toBe(true)
    expect(verifyRefundWriteQuiescence({ ...proof, signature: 'forged' }, now)).toBe(false)
    expect(verifyRefundWriteQuiescence({ ...proof, otherRefundWritersExcluded: false }, now)).toBe(false)
    expect(verifyRefundWriteQuiescence(proof, new Date(now.getTime() + 120_000))).toBe(false)
    const overlong = createRefundWriteQuiescenceProof({
      ...base,
      expiresAt: new Date(now.getTime() + 10 * 60_000).toISOString(),
    }, 'test-secret')
    expect(verifyRefundWriteQuiescence(overlong, now)).toBe(false)
  })

  it('classifies only exact safe full-amount equal-currency success as terminal', () => {
    const base = {
      status: 'succeeded',
      identityMatched: true,
      amountMinor: 4000,
      chargeAmountMinor: 4000,
      currency: 'usd',
      chargeCurrency: 'USD',
    }
    expect(classifyRefundObservation(base)).toBe('terminal-success')
    expect(classifyRefundObservation({ ...base, amountMinor: 1000 })).toBe('unknown')
    expect(classifyRefundObservation({ ...base, currency: 'eur' })).toBe('unknown')
    expect(classifyRefundObservation({ ...base, amountMinor: 4000.5 })).toBe('unknown')
    expect(classifyRefundObservation({ ...base, status: 'pending' })).toBe('nonterminal')
    expect(classifyRefundObservation({ ...base, status: 'failed' })).toBe('definite-failure')
    expect(classifyRefundObservation({ ...base, identityMatched: false })).toBe('unknown')
  })
})
