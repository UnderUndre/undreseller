import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { emitTelemetryEvent } from '@/lib/ops/telemetry'

export interface ClosedVisitEvent {
  reservationId: number
  orderId: number
  customerId: number | null
  itemId: string | null
  visitClosedAt: string
}

export type VisitClosedListener = (
  payload: Payload,
  event: ClosedVisitEvent,
) => Promise<void>

const listeners: VisitClosedListener[] = []

export function registerVisitClosedListener(fn: VisitClosedListener): void {
  if (!listeners.includes(fn)) listeners.push(fn)
}

/**
 * Materialises the Completed Visit fact on `slot_reservations.visit_closed_at`
 * for BOOKED reservations whose end_time has passed, linked order is paid
 * (`orders.status = 'completed'`), and no refund attempt exists.
 * Idempotent: each reservation is closed at most once (visit_closed_at IS NULL).
 */
export async function closeEligibleVisits(
  payload: Payload,
  now = new Date(),
  batchLimit = 500,
): Promise<ClosedVisitEvent[]> {
  const db: any = payload.db
  const nowIso = now.toISOString()

  const updated = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      WITH eligible AS (
        SELECT sr.id
        FROM slot_reservations sr
        JOIN orders o ON o.id = sr.order_id
        WHERE sr.status = 'BOOKED'
          AND sr.visit_closed_at IS NULL
          AND sr.end_time <= ${nowIso}::timestamptz
          AND o.status = 'completed'
          AND o.refund_attempt_id IS NULL
        ORDER BY sr.end_time ASC
        LIMIT ${batchLimit}
      )
      UPDATE slot_reservations sr
      SET visit_closed_at = ${nowIso}::timestamptz,
          updated_at = now()
      FROM eligible e, orders o
      WHERE sr.id = e.id AND o.id = sr.order_id AND sr.visit_closed_at IS NULL
      RETURNING sr.id AS reservation_id, sr.order_id, o.customer_id, sr.item_id, sr.visit_closed_at
    `,
  })

  const events: ClosedVisitEvent[] = (updated.rows ?? []).map((row: Record<string, unknown>) => ({
    reservationId: Number(row.reservation_id),
    orderId: Number(row.order_id),
    customerId: row.customer_id != null ? Number(row.customer_id) : null,
    itemId: row.item_id ? String(row.item_id) : null,
    visitClosedAt: String(row.visit_closed_at),
  }))

  for (const evt of events) {
    await db.execute({
      drizzle: db.drizzle,
      sql: sql`
        INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
        VALUES (
          'visit.closed',
          'SYSTEM',
          'BOOKING',
          ${String(evt.reservationId)},
          ${JSON.stringify({ orderId: evt.orderId, visitClosedAt: evt.visitClosedAt })}::jsonb,
          now(),
          now()
        )
      `,
    })

    emitTelemetryEvent(payload, 'visit.closed', {
      reservationId: evt.reservationId,
      orderId: evt.orderId,
    })

    for (const listener of listeners) {
      try {
        await listener(payload, evt)
      } catch (err) {
        payload.logger.error(
          { err, reservationId: evt.reservationId },
          'visit.closed listener failed',
        )
      }
    }
  }

  return events
}
