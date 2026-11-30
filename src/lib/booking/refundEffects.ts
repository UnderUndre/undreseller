import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { restoreBookingCredits } from '@/lib/memberships/bookingIntegration'

export type RefundEffectsTrx = { execute: (query: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> }

export interface RefundOrderEffectsInput {
  orderId: number
  reservationId: number
  now: Date
  providerRef: string
  expectedAttemptId?: string | null
}

export interface RefundOrderEffectsResult {
  outcome: 'refunded-settled' | 'refund-released-booking' | 'refund-past-service'
  releasedSlot?: { resourceId: string; productId: string | null; slotStart: Date; slotEnd: Date }
}

async function audit(
  trx: RefundEffectsTrx,
  action: string,
  aggregateType: string,
  aggregateId: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  await trx.execute(sql`
    INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
    VALUES (${action}, 'SYSTEM', ${aggregateType}, ${aggregateId}, ${JSON.stringify(metadata)}::jsonb, now(), now())`)
}

export async function applyRefundOrderEffects(
  payload: Payload,
  trx: RefundEffectsTrx,
  input: RefundOrderEffectsInput,
): Promise<RefundOrderEffectsResult> {
  const current = await trx.execute(sql`
    SELECT o.status AS order_status, sr.status AS res_status, sr.start_time,
           sr.schedule_version, sr.resource_id, sr.item_id, sr.end_time
    FROM orders o JOIN slot_reservations sr ON sr.order_id = o.id
    WHERE o.id = ${input.orderId} AND sr.id = ${input.reservationId}
    LIMIT 1`)
  const latest = current.rows?.[0] as
    | {
        order_status: string
        res_status: string
        start_time: string
        schedule_version: number
        resource_id: string
        item_id: string | null
        end_time: string
      }
    | undefined
  if (!latest) throw new Error('GATEWAY_REFUND_STATE_MISSING')
  if (latest.order_status === 'refunded') {
    return { outcome: 'refunded-settled' }
  }

  const startTime = new Date(latest.start_time).getTime()
  const future = startTime > input.now.getTime()
  const active = latest.res_status === 'HELD' || latest.res_status === 'BOOKED' || latest.res_status === 'PENDING_APPROVAL'
  if (future && active) {
    const released = await trx.execute(sql`
      UPDATE slot_reservations
      SET status = 'RELEASED', hold_expires_at = null, hold_frozen_at = null,
          schedule_version = schedule_version + 1, updated_at = now()
      WHERE id = ${input.reservationId} AND status IN ('HELD', 'BOOKED', 'PENDING_APPROVAL')
        AND schedule_version = ${latest.schedule_version}
      RETURNING id`)
    if ((released.rows?.length ?? 0) === 0) throw new Error('GATEWAY_CAS_RETRY')
    const orderUpdate = await trx.execute(sql`
      UPDATE orders SET status = 'refunded', updated_at = now()
      WHERE id = ${input.orderId} AND status <> 'refunded'
        AND (${input.expectedAttemptId ?? null}::varchar IS NULL OR refund_attempt_id = ${input.expectedAttemptId ?? null})
      RETURNING id`)
    if ((orderUpdate.rows?.length ?? 0) === 0) throw new Error('GATEWAY_CAS_RETRY')
    await restoreBookingCredits(payload, input.reservationId, { trx, now: input.now })
    await audit(trx, 'payment.refund.settled', 'ORDER', String(input.orderId), {})
    await audit(trx, 'order.money_dispute_resolved', 'ORDER', String(input.orderId), {
      reason: 'FULL_REFUND_FUTURE_ACTIVE',
    })
    return {
      outcome: 'refunded-settled',
      releasedSlot: {
        resourceId: String(latest.resource_id),
        productId: latest.item_id,
        slotStart: new Date(latest.start_time),
        slotEnd: new Date(latest.end_time),
      },
    }
  }
  if (future && latest.res_status === 'RELEASED') {
    const orderUpdate = await trx.execute(sql`
      UPDATE orders SET status = 'refunded', updated_at = now()
      WHERE id = ${input.orderId} AND status <> 'refunded'
        AND (${input.expectedAttemptId ?? null}::varchar IS NULL OR refund_attempt_id = ${input.expectedAttemptId ?? null})
      RETURNING id`)
    if ((orderUpdate.rows?.length ?? 0) === 0) throw new Error('GATEWAY_CAS_RETRY')
    await audit(trx, 'payment.refund.settled', 'ORDER', String(input.orderId), {})
    await audit(trx, 'order.money_dispute_resolved', 'ORDER', String(input.orderId), {
      reason: 'FULL_REFUND_ALREADY_RELEASED',
    })
    return { outcome: 'refund-released-booking' }
  }

  await audit(trx, 'payment.alert', 'ORDER', String(input.orderId), { reason: 'REFUND_PAST_SERVICE' })
  await audit(trx, 'order.money_dispute_resolved', 'ORDER', String(input.orderId), { reason: 'REFUND_PAST_SERVICE' })
  return { outcome: 'refund-past-service' }
}
