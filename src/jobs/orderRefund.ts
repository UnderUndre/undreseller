import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { applyRefundOrderEffects } from '@/lib/booking/refundEffects'
import { isDeadlock, lockClient, lockPackageEntitlement, lockRefund, lockReservation } from '@/lib/kernel/locks'
import { revokePackageEntitlement } from '@/lib/memberships/packageFulfillment'
import { reconcileRefund, type RefundFinality } from '@/lib/refunds/finality'
import { loadLatestRefundWriteQuiescenceProof } from '@/lib/refunds/quiescence'
import type { OrderRefundInput } from '@/lib/refunds/types'
import { stripeGateway, type PaymentGateway } from '@/lib/payments/stripeGateway'

export type { OrderRefundInput } from '@/lib/refunds/types'

export interface OrderRefundOutput {
  outcome:
    | 'created'
    | 'stale-worker'
    | 'already-refunded'
    | 'provider-failed'
    | 'unknown-reconcile'
    | 'quiescence-required'
}

type TrxLike = { execute: (query: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> }
type DbLike = { drizzle: { transaction: <T>(fn: (trx: TrxLike) => Promise<T>) => Promise<T> } }

interface AttemptOrder {
  id: number
  status: string
  amount: number | string
  currency: string
  pi: string | null
  refund_attempt_id: string | null
  reservation_id: number | null
  settlement_json: { clientId?: number } | null
}

async function readAttemptOrder(payload: Payload, input: OrderRefundInput): Promise<AttemptOrder | null> {
  const db = payload.db as unknown as { drizzle: unknown; execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<{ rows?: Array<Record<string, unknown>> }> }
  const rows = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT o.id, o.status, o.amount, o.currency, o.stripe_payment_intent_ref AS pi,
             o.refund_attempt_id, sr.id AS reservation_id, sr.settlement_json
      FROM orders o LEFT JOIN slot_reservations sr ON sr.order_id = o.id
      WHERE o.id = ${input.orderId} LIMIT 1`,
  })
  return (rows.rows?.[0] as AttemptOrder | undefined) ?? null
}

async function auditUnknown(payload: Payload, input: OrderRefundInput, reason: string): Promise<void> {
  payload.logger.warn({ message: reason, orderId: input.orderId, attemptId: input.attemptId, retryGeneration: input.retryGeneration })
  await payload.create({
    collection: 'audit-events',
    data: {
      action: 'payment.alert',
      actorId: 'SYSTEM',
      aggregateType: 'ORDER',
      aggregateId: String(input.orderId),
      metadataJson: { reason, attemptId: input.attemptId, retryGeneration: input.retryGeneration },
    },
    overrideAccess: true,
  })
}

async function finalize(
  payload: Payload,
  input: OrderRefundInput,
  order: AttemptOrder,
  finality: 'success' | 'failure',
  now: Date,
): Promise<OrderRefundOutput['outcome']> {
  const db = payload.db as unknown as DbLike
  return db.drizzle.transaction(async (trx): Promise<OrderRefundOutput['outcome']> => {
    await lockPackageEntitlement(trx, input.pi)
    if (order.settlement_json?.clientId) await lockClient(trx, Number(order.settlement_json.clientId))
    if (order.reservation_id) await lockReservation(trx, Number(order.reservation_id))
    await lockRefund(trx, input.orderId)

    const currentRows = await trx.execute(sql`
      SELECT status, refund_attempt_id FROM orders WHERE id = ${input.orderId} LIMIT 1`)
    const current = currentRows.rows?.[0] as { status: string; refund_attempt_id: string | null } | undefined
    if (!current || current.status === 'refunded') return 'already-refunded'
    if (current.status !== 'refund_requested' || current.refund_attempt_id !== input.attemptId) return 'stale-worker'

    if (finality === 'success') {
      await trx.execute(sql`
        INSERT INTO package_refund_markers (provider, provider_ref, event_type, status, created_at, updated_at)
        VALUES ('STRIPE', ${input.pi}, 'purchase.fully_refunded', 'REVOKED', now(), now())
        ON CONFLICT (provider, provider_ref) DO NOTHING`)
      if (order.reservation_id) {
        await applyRefundOrderEffects(payload, trx, {
          orderId: input.orderId,
          reservationId: Number(order.reservation_id),
          now,
          providerRef: input.pi,
          expectedAttemptId: input.attemptId,
        })
      } else {
        const updated = await trx.execute(sql`
          UPDATE orders SET status = 'refunded', updated_at = now()
          WHERE id = ${input.orderId} AND status = 'refund_requested' AND refund_attempt_id = ${input.attemptId}
          RETURNING id`)
        if ((updated.rows?.length ?? 0) === 0) return 'stale-worker'
        await revokePackageEntitlement(trx, input.pi)
      }
      await trx.execute(sql`
        INSERT INTO payment_events (provider, provider_ref, event_type, amount_minor, currency, status, payload_json, created_at, updated_at)
        VALUES ('STRIPE', ${input.attemptId}, 'refund.resolved', null, null, 'PROCESSED',
                ${JSON.stringify({ retryGeneration: input.retryGeneration, idempotencyKey: input.idempotencyKey })}::jsonb, now(), now())`)
      await trx.execute(sql`
        INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
        VALUES ('refund.outcome.succeeded', 'SYSTEM', 'ORDER', ${String(input.orderId)},
                ${JSON.stringify({ attemptId: input.attemptId, retryGeneration: input.retryGeneration, origin: input.origin })}::jsonb, now(), now())`)
      return 'created'
    }

    const failed = await trx.execute(sql`
      UPDATE orders SET status = 'refund_failed', updated_at = now()
      WHERE id = ${input.orderId} AND status = 'refund_requested' AND refund_attempt_id = ${input.attemptId}
      RETURNING id`)
    if ((failed.rows?.length ?? 0) === 0) return 'stale-worker'
    await trx.execute(sql`
      INSERT INTO payment_events (provider, provider_ref, event_type, amount_minor, currency, status, payload_json, created_at, updated_at)
      VALUES ('STRIPE', ${input.attemptId}, 'refund.outcome.failed', null, null, 'FAILED',
              ${JSON.stringify({ retryGeneration: input.retryGeneration, idempotencyKey: input.idempotencyKey })}::jsonb, now(), now())`)
    await trx.execute(sql`
      INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
      VALUES ('refund.outcome.failed', 'SYSTEM', 'ORDER', ${String(input.orderId)},
              ${JSON.stringify({ attemptId: input.attemptId, retryGeneration: input.retryGeneration, origin: input.origin })}::jsonb, now(), now())`)
    await trx.execute(sql`
      INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
      VALUES ('order.refund_failed.entered', 'SYSTEM', 'ORDER', ${String(input.orderId)},
              ${JSON.stringify({ attemptId: input.attemptId, retryGeneration: input.retryGeneration })}::jsonb, now(), now())`)
    await trx.execute(sql`
      INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
      VALUES ('payment.alert', 'SYSTEM', 'ORDER', ${String(input.orderId)},
              ${JSON.stringify({ reason: 'REFUND_FAILED', attemptId: input.attemptId, retryGeneration: input.retryGeneration })}::jsonb, now(), now())`)
    return 'provider-failed'
  })
}

async function reconcileAttempt(
  gateway: PaymentGateway,
  input: OrderRefundInput,
  order: AttemptOrder,
): Promise<{ finality: RefundFinality; matched: boolean; noEffectiveRefundOrPending: boolean }> {
  const result = await reconcileRefund(gateway, {
    pi: input.pi,
    attemptId: input.attemptId,
    idempotencyKey: input.idempotencyKey,
    chargeAmountMinor: Number(order.amount),
    currency: order.currency,
  })
  return { finality: result.finality, matched: Boolean(result.matched), noEffectiveRefundOrPending: result.noEffectiveRefundOrPending }
}

export async function runOrderRefund(
  payload: Payload,
  input: OrderRefundInput,
  gateway: PaymentGateway = stripeGateway,
): Promise<OrderRefundOutput['outcome']> {
  const db = payload.db as unknown as DbLike
  try {
    const order = await readAttemptOrder(payload, input)
    if (!order) return 'unknown-reconcile'
    if (order.status === 'refunded') return 'already-refunded'
    if (order.status !== 'refund_requested' || order.refund_attempt_id !== input.attemptId || !order.pi) {
      return 'stale-worker'
    }

    const before = await reconcileAttempt(gateway, input, order)
    if (before.matched && before.finality === 'terminal-success') return finalize(payload, input, order, 'success', new Date())
    if (before.matched && before.finality === 'definite-failure') return finalize(payload, input, order, 'failure', new Date())
    if (before.matched || !before.noEffectiveRefundOrPending) {
      await auditUnknown(payload, input, 'refund provider outcome is nonterminal or ambiguous')
      return 'unknown-reconcile'
    }

    const proof = await loadLatestRefundWriteQuiescenceProof(payload, input.orderId, input.pi, new Date())
    if (!proof || proof.scope !== (input.retryGeneration === 0 ? 'account' : 'order')) {
      await auditUnknown(payload, input, 'refund write quiescence grant missing, stale, or wrong scope')
      return 'quiescence-required'
    }

    try {
      await gateway.createRefund({
        paymentIntentId: input.pi,
        idempotencyKey: input.idempotencyKey,
        orderId: input.orderId,
        attemptId: input.attemptId,
        retryGeneration: input.retryGeneration,
        amountMinor: Number(order.amount),
        currency: order.currency,
      })
    } catch (err) {
      const failed = await reconcileAttempt(gateway, input, order)
      if (failed.matched && failed.finality === 'definite-failure') {
        return finalize(payload, input, order, 'failure', new Date())
      }
      await auditUnknown(payload, input, 'refund create failed without authoritative terminal evidence')
      return 'unknown-reconcile'
    }
    const after = await reconcileAttempt(gateway, input, order)
    if (after.finality === 'terminal-success') return finalize(payload, input, order, 'success', new Date())
    if (after.matched && after.finality === 'definite-failure') return finalize(payload, input, order, 'failure', new Date())
    await auditUnknown(payload, input, 'refund create acknowledged but final outcome is not authoritative')
    return 'unknown-reconcile'
  } catch (err) {
    if (isDeadlock(err)) {
      payload.logger.warn({ message: 'order-refund: deadlock — retry replays the same attempt/key', orderId: input.orderId })
    }
    throw err
  }
}

export const orderRefundTask = {
  slug: 'order-refund',
  label: 'Durable order refund worker (spec 017 FR-1708)',
  retries: 5,
  deleteJobOnComplete: false,
  handler: async ({ req, input }: { req: { payload: Payload }; input: unknown }) => {
    const result = await runOrderRefund(req.payload, input as OrderRefundInput)
    return { output: result, state: 'succeeded' as const }
  },
}
