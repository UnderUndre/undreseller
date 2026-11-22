import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { restoreCredits } from './creditLedger'
import { resolveSettlement, type SettlementItem } from './settlement'

/**
 * Booking-domain integration for memberships (spec 016 FR-1606/1607, fixes
 * AG-F5/F9 antigravity). The booking flow reserves credits at HELD time (a
 * 15-minute hold is money-equivalent: without reservation a client could stack
 * parallel holds over one balance) and restores them at EVERY release point.
 *
 * release points (all call restoreBookingCredits):
 * holdSweep · releaseAfterPaymentInitFailure · applyGatewayEvent(payment_failed)
 * · cancelBooking (before cutoff) · STAFF_REJECT · cancelBookingByClientChat.
 */

type TrxLike = { execute: (q: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> }

/** Guest bookings never see privileges (fix AG-F9): lookup by verified email. */
export async function resolveClientIdByEmail(payload: Payload, email: string | null | undefined): Promise<number | null> {
  if (!email || !email.includes('@')) return null
  const docs = await payload.find({
    collection: 'users',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    where: { email: { equals: email.toLowerCase() } },
  })
  const doc = docs.docs[0]
  return doc ? Number(doc.id) : null
}

export interface BookingSettleResult {
  applied: boolean
  coveredMinor: number
  chargeTotalMinor: number
}

/**
 * Reserve + snapshot INSIDE the booking transaction (ledger writes roll back
 * with the booking if the slot is lost). Called AFTER order+reservation rows
 * exist in the same trx.
 */
export async function settleBookingItems(
  payload: Payload,
  args: {
    orderId: number
    reservationId: number
    items: SettlementItem[]
    clientId: number | null
    customerEmail?: string | null
  },
  trx: TrxLike,
): Promise<BookingSettleResult> {
  if (!args.clientId) {
    const fallback = { applied: false, coveredMinor: 0, chargeTotalMinor: args.items.reduce((s, i) => s + i.priceMinor, 0) }
    await trx.execute(sql`
      UPDATE orders SET settlement_json = ${JSON.stringify({ applied: false, guest: true })}::jsonb, updated_at = now()
      WHERE id = ${args.orderId}`)
    await trx.execute(sql`
      UPDATE slot_reservations SET settlement_json = ${JSON.stringify({ applied: false, guest: true })}::jsonb, updated_at = now()
      WHERE id = ${args.reservationId}`)
    return fallback
  }
  const decision = await resolveSettlement(payload, args.items, {
    clientId: args.clientId,
    reserve: true,
    sourceRefBase: `booking:res${args.reservationId}`,
  })
  const coveredMinor = decision.coveredByCredit.reduce((sum, c) => {
    const item = args.items.find((i) => i.productId === c.productId)
    return sum + (item ? item.priceMinor : 0)
  }, 0)
  const chargeTotalMinor = Math.max(0, args.items.reduce((s, i) => s + i.priceMinor, 0) - coveredMinor)
  await trx.execute(sql`
    UPDATE orders SET settlement_json = ${JSON.stringify(decision)}::jsonb, updated_at = now()
    WHERE id = ${args.orderId}`)
  await trx.execute(sql`
    UPDATE slot_reservations SET settlement_json = ${JSON.stringify(decision)}::jsonb, updated_at = now()
    WHERE id = ${args.reservationId}`)
  return { applied: decision.coveredByCredit.length > 0, coveredMinor, chargeTotalMinor }
}

export interface RestoreOutcome {
  restored: number
}

/**
 * Restore credits reserved by a booking. `burn` = no-show with
 * noShowBurnsVisit=true (FR-1607): the visits stay consumed. Idempotent via
 * the restore sourceRef (`booking:res<id>:restore`).
 */
export async function restoreBookingCredits(
  payload: Payload,
  reservationId: number,
  opts: { burn?: boolean } = {},
): Promise<RestoreOutcome> {
  if (opts.burn) return { restored: 0 }
  const db: any = payload.db
  const rows = await db.execute({
    drizzle: db.drizzle,
    sql: sql`SELECT settlement_json FROM slot_reservations WHERE id = ${reservationId} LIMIT 1`,
  })
  const snapshot = (rows.rows?.[0] as { settlement_json?: SettlementSnapshot | null } | undefined)?.settlement_json
  if (!snapshot || !Array.isArray(snapshot.coveredByCredit) || snapshot.coveredByCredit.length === 0) {
    return { restored: 0 }
  }
  let restored = 0
  for (const [i, covered] of snapshot.coveredByCredit.entries()) {
    const originalExpiresAt = covered.lots?.[0]?.expiresAt ? new Date(covered.lots[0]!.expiresAt) : null
    const res = await restoreCredits(payload, {
      clientId: snapshot.clientId,
      creditsCount: covered.creditsCount,
      sourceRef: `booking:res${reservationId}:restore:p${i}`,
      reason: 'booking.release',
      originalExpiresAt,
    })
    if (res.id > 0) restored += covered.creditsCount
  }
  return { restored }
}

interface SettlementSnapshot {
  clientId: number
  coveredByCredit: Array<{ productId: string; creditsCount: number; lots?: Array<{ grantId: number; units: number; expiresAt: string | null }> }>
}
