import { randomUUID } from 'node:crypto'
import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { lockRefund } from '@/lib/kernel/locks'
import { reconcileRefund } from '@/lib/refunds/finality'
import { loadRefundWriteQuiescenceProof } from '@/lib/refunds/quiescence'
import type { OrderRefundInput, RefundResolutionResult } from '@/lib/refunds/types'
import { stripeGateway, type PaymentGateway } from '@/lib/payments/stripeGateway'

export type RefundAction = 'approve' | 'reject' | 'retry'

export class RefundResolutionError extends Error {
  constructor(
    public readonly code: 'ORDER_NOT_FOUND' | 'REFUND_QUIESCENCE_REQUIRED' | 'REFUND_RECONCILIATION_REQUIRED',
    message: string,
  ) {
    super(message)
  }
}

type TrxLike = { execute: (query: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> }

interface AdmitArgs {
  orderId: number
  actorId: string
  origin: OrderRefundInput['origin']
  expectedStatus: 'refund_requested' | 'paid_requires_resolution' | 'refund_failed' | 'completed'
  expectedAttemptId: string | null
  retryGeneration: number
  previousAttemptId: string | null
  now?: Date
}

async function enqueueOrderRefund(trx: TrxLike, input: OrderRefundInput): Promise<void> {
  await trx.execute(sql`
    INSERT INTO payload_jobs (input, task_slug, queue, total_tried, has_error, processing, created_at, updated_at)
    VALUES (${JSON.stringify(input)}::jsonb, 'order-refund', 'default', 0, false, false, now(), now())`)
}

async function admitRefundAttempt(
  payload: Payload,
  trx: TrxLike,
  args: AdmitArgs,
): Promise<RefundResolutionResult> {
  await lockRefund(trx, args.orderId)
  const orderRes = await trx.execute(sql`
    SELECT id, status, amount, currency, stripe_payment_intent_ref AS pi, refund_attempt_id
    FROM orders WHERE id = ${args.orderId} LIMIT 1`)
  const order = orderRes.rows?.[0] as
    | { id: number; status: string; amount: number | string; currency: string; pi: string | null; refund_attempt_id: string | null }
    | undefined
  if (!order) throw new RefundResolutionError('ORDER_NOT_FOUND', 'ORDER_NOT_FOUND')
  if (order.status !== args.expectedStatus || order.refund_attempt_id !== args.expectedAttemptId || !order.pi) {
    return { status: 'ALREADY_RESOLVED' }
  }

  const attemptId = randomUUID()
  const idempotencyKey = `refund-${args.orderId}:${attemptId}` as const
  const updated = await trx.execute(sql`
    UPDATE orders SET status = 'refund_requested', refund_attempt_id = ${attemptId}, updated_at = now()
    WHERE id = ${args.orderId} AND status = ${args.expectedStatus}
      AND refund_attempt_id IS NOT DISTINCT FROM ${args.expectedAttemptId}
    RETURNING id`)
  if ((updated.rows?.length ?? 0) === 0) {
    return { status: 'ALREADY_RESOLVED' }
  }

  const input: OrderRefundInput = {
    attemptId,
    retryGeneration: args.retryGeneration,
    previousAttemptId: args.previousAttemptId,
    origin: args.origin,
    orderId: args.orderId,
    pi: order.pi,
    idempotencyKey,
  }
  await trx.execute(sql`
    INSERT INTO payment_events (provider, provider_ref, event_type, amount_minor, currency, status, payload_json, created_at, updated_at)
    VALUES ('STRIPE', ${attemptId}, 'refund.attempt.admitted', null, null, 'ADMITTED',
            ${JSON.stringify({ retryGeneration: args.retryGeneration, previousAttemptId: args.previousAttemptId, idempotencyKey })}::jsonb,
            now(), now())`)
  await trx.execute(sql`
    INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
    VALUES ('order.refund_requested.entered', ${args.actorId}, 'ORDER', ${String(args.orderId)},
            ${JSON.stringify({ attemptId, retryGeneration: args.retryGeneration, previousAttemptId: args.previousAttemptId, origin: args.origin })}::jsonb,
            now(), now())`)
  if (args.retryGeneration > 0) {
    await trx.execute(sql`
      INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
      VALUES ('order.refund_retry_requested', ${args.actorId}, 'ORDER', ${String(args.orderId)},
              ${JSON.stringify({ oldAttemptId: args.previousAttemptId, attemptId, retryGeneration: args.retryGeneration })}::jsonb,
              now(), now())`)
  }
  await enqueueOrderRefund(trx, input)
  return {
    status: 'refund_requested',
    attemptId,
    retryGeneration: args.retryGeneration,
    previousAttemptId: args.previousAttemptId,
    idempotencyKey,
  }
}

export async function admitInitialRefundForCancel(
  payload: Payload,
  input: { orderId: number; origin: 'web-cancel' | 'client-cancel'; actorId?: string; expectedStatus?: 'completed' | 'paid_requires_resolution' },
  trx: TrxLike,
): Promise<RefundResolutionResult> {
  return admitRefundAttempt(payload, trx, {
    orderId: input.orderId,
    actorId: input.actorId ?? 'SYSTEM',
    origin: input.origin,
    expectedStatus: input.expectedStatus ?? 'paid_requires_resolution',
    expectedAttemptId: null,
    retryGeneration: 0,
    previousAttemptId: null,
  })
}

async function readOrder(payload: Payload, orderId: number) {
  const db = payload.db as unknown as { drizzle: unknown; execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<{ rows?: Array<Record<string, unknown>> }> }
  const rows = await db.execute({
    drizzle: db.drizzle,
    sql: sql`SELECT id, status, amount, currency, stripe_payment_intent_ref AS pi, refund_attempt_id FROM orders WHERE id = ${orderId} LIMIT 1`,
  })
  return rows.rows?.[0] as
    | { id: number; status: string; amount: number | string; currency: string; pi: string | null; refund_attempt_id: string | null }
    | undefined
}

async function readGeneration(payload: Payload, attemptId: string): Promise<number> {
  const db = payload.db as unknown as { drizzle: unknown; execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<{ rows?: Array<Record<string, unknown>> }> }
  const rows = await db.execute({
    drizzle: db.drizzle,
    sql: sql`SELECT payload_json->>'retryGeneration' AS generation FROM payment_events
           WHERE provider_ref = ${attemptId} AND event_type = 'refund.attempt.admitted'
           ORDER BY created_at DESC LIMIT 1`,
  })
  return Number(rows.rows?.[0]?.generation ?? 0)
}

export async function resolveRefundRequest(
  payload: Payload,
  input: { orderId: string; action: RefundAction; actorId: string; reason?: string; changeRecordId?: string; gateway?: PaymentGateway },
): Promise<RefundResolutionResult> {
  const orderId = Number(input.orderId)
  const order = await readOrder(payload, orderId)
  if (!order) throw new RefundResolutionError('ORDER_NOT_FOUND', 'ORDER_NOT_FOUND')
  const gateway = input.gateway ?? stripeGateway

  if (input.action === 'reject') {
    const db = payload.db as unknown as { drizzle: { transaction: <T>(fn: (trx: TrxLike) => Promise<T>) => Promise<T> } }
    return db.drizzle.transaction(async (trx) => {
      await lockRefund(trx, orderId)
      const current = await readOrder(payload, orderId)
      if (!current || current.status !== 'refund_requested' || current.refund_attempt_id) return { status: 'ALREADY_RESOLVED' as const }
      const rejected = await trx.execute(sql`
        UPDATE orders SET status = 'refund_rejected', updated_at = now()
        WHERE id = ${orderId} AND status = 'refund_requested' AND refund_attempt_id IS NULL
        RETURNING id`)
      if ((rejected.rows?.length ?? 0) === 0) return { status: 'ALREADY_RESOLVED' as const }
      await trx.execute(sql`
        INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
        VALUES ('payment.refund.rejected', ${input.actorId}, 'ORDER', ${String(orderId)}, '{}'::jsonb, now(), now())`)
      return { status: 'refund_rejected' as const }
    })
  }

  if (input.action === 'retry') {
    if (!input.changeRecordId) throw new RefundResolutionError('REFUND_QUIESCENCE_REQUIRED', 'REFUND_QUIESCENCE_REQUIRED')
    if (order.status !== 'refund_failed' || !order.refund_attempt_id || !order.pi) return { status: 'ALREADY_RESOLVED' }
    const now = new Date()
    const proof = await loadRefundWriteQuiescenceProof(payload, input.changeRecordId, orderId, order.pi, now)
    if (!proof) throw new RefundResolutionError('REFUND_QUIESCENCE_REQUIRED', 'REFUND_QUIESCENCE_REQUIRED')
    const reconciliation = await reconcileRefund(gateway, {
      pi: order.pi,
      attemptId: order.refund_attempt_id,
      idempotencyKey: `refund-${orderId}:${order.refund_attempt_id}`,
      chargeAmountMinor: Number(order.amount),
      currency: order.currency,
    })
    if (reconciliation.finality !== 'definite-failure' || !reconciliation.noEffectiveRefundOrPending) {
      throw new RefundResolutionError('REFUND_RECONCILIATION_REQUIRED', 'REFUND_RECONCILIATION_REQUIRED')
    }
    const generation = await readGeneration(payload, order.refund_attempt_id)
    const db = payload.db as unknown as { drizzle: { transaction: <T>(fn: (trx: TrxLike) => Promise<T>) => Promise<T> } }
    return db.drizzle.transaction((trx) => admitRefundAttempt(payload, trx, {
      orderId,
      actorId: input.actorId,
      origin: 'staff',
      expectedStatus: 'refund_failed',
      expectedAttemptId: order.refund_attempt_id,
      retryGeneration: generation + 1,
      previousAttemptId: order.refund_attempt_id,
      now,
    }))
  }

  if (order.status === 'refunded' || order.status === 'refund_failed' || order.status === 'refund_rejected') {
    return { status: 'ALREADY_RESOLVED' }
  }
  if (order.refund_attempt_id) return { status: 'ALREADY_RESOLVED' }
  if (!input.changeRecordId) throw new RefundResolutionError('REFUND_QUIESCENCE_REQUIRED', 'REFUND_QUIESCENCE_REQUIRED')
  if (!order.pi) throw new RefundResolutionError('REFUND_QUIESCENCE_REQUIRED', 'REFUND_QUIESCENCE_REQUIRED')
  const now = new Date()
  const proof = await loadRefundWriteQuiescenceProof(payload, input.changeRecordId, orderId, order.pi, now)
  if (!proof) throw new RefundResolutionError('REFUND_QUIESCENCE_REQUIRED', 'REFUND_QUIESCENCE_REQUIRED')
  const reconciliation = await reconcileRefund(gateway, {
    pi: order.pi,
    attemptId: 'initial',
    idempotencyKey: 'initial',
    chargeAmountMinor: Number(order.amount),
    currency: order.currency,
  })
  if (reconciliation.finality === 'terminal-success') {
    const { applyGatewayEvent } = await import('@/lib/booking/bookingService')
    await applyGatewayEvent(payload, {
      provider: 'STRIPE',
      eventId: `refund-reconcile:${orderId}`,
      providerRef: order.pi,
      eventType: 'charge.refunded',
      chargeAmountMinor: Number(order.amount),
      amountRefundedMinor: Number(order.amount),
      providerStatus: 'succeeded',
      currency: order.currency,
      admittedAt: now,
      now,
    })
    return { status: 'ALREADY_RESOLVED' }
  }
  if (!reconciliation.noEffectiveRefundOrPending) {
    throw new RefundResolutionError('REFUND_QUIESCENCE_REQUIRED', 'REFUND_QUIESCENCE_REQUIRED')
  }
  const expectedStatus = order.status === 'paid_requires_resolution' ? 'paid_requires_resolution' : 'refund_requested'
  const db = payload.db as unknown as { drizzle: { transaction: <T>(fn: (trx: TrxLike) => Promise<T>) => Promise<T> } }
  return db.drizzle.transaction((trx) => admitRefundAttempt(payload, trx, {
    orderId,
    actorId: input.actorId,
    origin: 'staff',
    expectedStatus,
    expectedAttemptId: null,
    retryGeneration: 0,
    previousAttemptId: null,
    now,
  }))
}
