import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { isDeadlock, lockRefund } from '@/lib/kernel/locks'
import { stripeGateway } from '@/lib/payments/stripeGateway'

/**
 * Durable order-refund worker (spec 017 FR-1708, T012 foundation): the ONLY
 * place that calls Stripe for a refund. Admission (attemptId, per-attempt
 * idempotency key `refund-<orderId>:<attemptId>`, CAS on orders.status +
 * orders.refund_attempt_id) commits BEFORE the job is queued — this handler is
 * the post-commit half.
 *
 * Foundation semantics (full finality oracle + quiescence reconcile arrive
 * with T022 on the same typed input):
 * - re-read under `refund_resolve_<orderId>`: create only while
 *   `status='refund_requested' AND refund_attempt_id=<attemptId>`;
 * - Stripe call carries the persisted idempotency key and a 10 s timeout;
 * - success → CAS `refund_requested → refunded` + payment_events + audit;
 * - terminal `failed/canceled` → CAS `refund_failed` + payment_events + audit;
 * - unknown/pending/transport-unknown → keep `refund_requested` + the SAME
 *   attempt/job/key (reconciliation barrier, never a second create);
 * - stale worker (CAS 0 rows) → no provider call, no write.
 */

export interface OrderRefundInput {
  attemptId: string
  retryGeneration: number
  previousAttemptId: string | null
  origin: 'staff' | 'web-cancel' | 'client-cancel' | 'refund-retry'
  orderId: number
  pi: string
  idempotencyKey: string
}

export interface OrderRefundOutput {
  outcome: 'created' | 'stale-worker' | 'already-refunded' | 'provider-failed' | 'unknown-reconcile'
}

type TrxLike = { execute: (q: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> }
type DbLike = { drizzle: { transaction: <T>(fn: (trx: TrxLike) => Promise<T>) => Promise<T> } }

function readStripeFailureCode(err: unknown): boolean {
  const raw = (err as { raw?: { code?: string; failure_code?: string } } | null)?.raw
  return raw?.code === 'refund_failed' || raw?.failure_code === 'refund_failed'
}

export async function runOrderRefund(payload: Payload, input: OrderRefundInput): Promise<OrderRefundOutput> {
  const db: any = payload.db
  try {
    const outcome: OrderRefundOutput = await db.drizzle.transaction(async (trx: TrxLike) => {
      await lockRefund(trx, input.orderId)
      const rows = await trx.execute(sql`
        SELECT o.id, o.status, o.amount, o.stripe_payment_intent_ref AS pi_ref
        FROM orders o WHERE o.id = ${input.orderId} LIMIT 1`)
      const order = (rows.rows?.[0] ?? null) as
        | { id: number; status: string; amount: string | number; pi_ref: string | null }
        | undefined
      if (!order) {
        payload.logger.error({ message: 'order-refund: order vanished', orderId: input.orderId })
        return 'unknown-reconcile'
      }
      if (order.status !== 'refund_requested') {
        // Post-webhook state (webhook won the race) or already settled: no
        // provider call, no write. `refunded` is an idempotent replay no-op.
        if (order.status === 'refunded') return 'already-refunded'
        return 'stale-worker'
      }
      // Exact-attempt predicate: a stale worker (older generation or lost race)
      // sees 0 rows here and must not call the provider or write anything.
      const attemptRows = await trx.execute(sql`
        SELECT refund_attempt_id FROM orders WHERE id = ${input.orderId} AND refund_attempt_id = ${input.attemptId} LIMIT 1`)
      if ((attemptRows.rows?.length ?? 0) === 0) {
        return 'stale-worker'
      }

      let refunded = false
      let terminalFailed = false
      try {
        await stripeGateway.createRefund({ paymentIntentId: input.pi, idempotencyKey: input.idempotencyKey })
        refunded = true
      } catch (err) {
        // Provider-level terminal `failed/canceled` is authoritative (the full
        // finality oracle completes in T022); transport/unknown errors keep the
        // admission barrier and reconcile the SAME attempt/job/key.
        terminalFailed = readStripeFailureCode(err)
        if (!terminalFailed) {
          payload.logger.warn({
            err,
            message: 'order-refund: unknown provider outcome — same attempt retained for reconciliation',
            orderId: input.orderId,
            attemptId: input.attemptId,
            retryGeneration: input.retryGeneration,
          })
          return 'unknown-reconcile'
        }
      }

      if (refunded) {
        await trx.execute(sql`
          UPDATE orders SET status = 'refunded', updated_at = now()
          WHERE id = ${input.orderId} AND status = 'refund_requested' AND refund_attempt_id = ${input.attemptId}`)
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
      await trx.execute(sql`
        UPDATE orders SET status = 'refund_failed', updated_at = now()
        WHERE id = ${input.orderId} AND status = 'refund_requested' AND refund_attempt_id = ${input.attemptId}`)
      await trx.execute(sql`
        INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
        VALUES ('refund.outcome.failed', 'SYSTEM', 'ORDER', ${String(input.orderId)},
                ${JSON.stringify({ attemptId: input.attemptId, retryGeneration: input.retryGeneration, origin: input.origin })}::jsonb, now(), now())`)
      return 'provider-failed'
    })
    return outcome
  } catch (err) {
    if (isDeadlock(err)) {
      payload.logger.warn({ message: 'order-refund: deadlock — the Payload job retry replays the same attempt/key', orderId: input.orderId })
    }
    throw err
  }
}

export const orderRefundTask = {
  slug: 'order-refund',
  label: 'Durable order refund worker (spec 017 FR-1708)',
  retries: 5,
  deleteJobOnComplete: true,
  handler: async ({ req, input }: { req: { payload: Payload }; input: unknown }) => {
    const data = input as OrderRefundInput
    const result = await runOrderRefund(req.payload, data)
    return { output: result, state: 'succeeded' as const }
  },
}
