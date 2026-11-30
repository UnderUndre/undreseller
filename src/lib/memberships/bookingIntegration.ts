import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { lockClient, lockPackageEntitlements } from '@/lib/kernel/locks'

import { consumeCredits, restoreCredits } from './creditLedger'
import { hasPackageRefundMarker } from './packageFulfillment'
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

export type BookingTrx = { execute: (q: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> }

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
  trx: BookingTrx,
): Promise<BookingSettleResult> {
  if (!args.clientId) {
    const fallback = { applied: false, coveredMinor: 0, chargeTotalMinor: args.items.reduce((s, i) => s + i.priceMinor, 0) }
    await trx.execute(sql`
      UPDATE orders SET settlement_json = ${JSON.stringify({ applied: false, guest: true, clientId: null, restoreGeneration: 0 })}::jsonb, updated_at = now()
      WHERE id = ${args.orderId}`)
    await trx.execute(sql`
      UPDATE slot_reservations SET settlement_json = ${JSON.stringify({ applied: false, guest: true, clientId: null, restoreGeneration: 0 })}::jsonb, updated_at = now()
      WHERE id = ${args.reservationId}`)
    return fallback
  }
  const decision = await resolveSettlement(
    payload,
    args.items,
    {
      clientId: args.clientId,
      reserve: true,
      sourceRefBase: `booking:res${args.reservationId}`,
    },
    trx,
  )
  const coveredMinor = decision.coveredByCredit.reduce((sum, c) => {
    const item = args.items.find((i) => i.productId === c.productId)
    return sum + (item ? item.priceMinor : 0)
  }, 0)
  const chargeTotalMinor = Math.max(0, args.items.reduce((s, i) => s + i.priceMinor, 0) - coveredMinor)
  const snapshot = { clientId: args.clientId, ...decision, restoreGeneration: 0 }
  await trx.execute(sql`
    UPDATE orders SET settlement_json = ${JSON.stringify(snapshot)}::jsonb, updated_at = now()
    WHERE id = ${args.orderId}`)
  await trx.execute(sql`
    UPDATE slot_reservations SET settlement_json = ${JSON.stringify(snapshot)}::jsonb, updated_at = now()
    WHERE id = ${args.reservationId}`)
  return { applied: decision.coveredByCredit.length > 0, coveredMinor, chargeTotalMinor }
}

export class CreditShortfallError extends Error {
  constructor() {
    super('CREDIT_SHORTFALL')
  }
}

export async function reconsumeBookingCredits(
  payload: Payload,
  reservationId: number,
  trx: BookingTrx,
): Promise<{ generation: number; reconsumed: number }> {
  const rows = await trx.execute(sql`SELECT settlement_json FROM slot_reservations WHERE id = ${reservationId} LIMIT 1`)
  const snapshot = (rows.rows?.[0] as { settlement_json?: SettlementSnapshot | null } | undefined)?.settlement_json
  if (!snapshot || !Array.isArray(snapshot.coveredByCredit) || snapshot.coveredByCredit.length === 0) {
    return { generation: Number(snapshot?.restoreGeneration ?? 0), reconsumed: 0 }
  }

  const generation = Number(snapshot.restoreGeneration ?? 0) + 1
  const coveredByCredit: SettlementSnapshot['coveredByCredit'] = []
  let reconsumed = 0
  for (const [index, covered] of snapshot.coveredByCredit.entries()) {
    const result = await consumeCredits(
      payload,
      {
        clientId: snapshot.clientId,
        creditsCount: covered.creditsCount,
        sourceRef: `booking:res${reservationId}:late:g${generation}:p${index}`,
        reason: 'booking.late-payment-reconsume',
      },
      trx,
    )
    if (result.consumed < covered.creditsCount) throw new CreditShortfallError()
    reconsumed += result.consumed
    coveredByCredit.push({ ...covered, lots: result.lots })
  }

  const nextSnapshot = { ...snapshot, coveredByCredit, restoreGeneration: generation }
  await trx.execute(sql`
    UPDATE slot_reservations SET settlement_json = ${JSON.stringify(nextSnapshot)}::jsonb, updated_at = now()
    WHERE id = ${reservationId}`)
  return { generation, reconsumed }
}

export type RestoreBranch = 'live-eligible' | 'revoked' | 'cutoff-ineligible' | 'mixed'

export interface RestoreOutcome {
  restored: number
  branch: RestoreBranch
  spendableDelta: number
  ledgerRowIds: number[]
}

export async function restoreBookingCredits(
  payload: Payload,
  reservationId: number,
  opts: { burn?: boolean; now?: Date; trx?: BookingTrx } = {},
): Promise<RestoreOutcome> {
  if (opts.burn) {
    return { restored: 0, branch: 'cutoff-ineligible', spendableDelta: 0, ledgerRowIds: [] }
  }
  const db: any = payload.db
  const run = async (tx: BookingTrx): Promise<RestoreOutcome> => {
    const rows = await tx.execute(sql`SELECT settlement_json FROM slot_reservations WHERE id = ${reservationId} LIMIT 1`)
    const snapshot = (rows.rows?.[0] as { settlement_json?: SettlementSnapshot | null } | undefined)?.settlement_json
    if (!snapshot || !Array.isArray(snapshot.coveredByCredit) || snapshot.coveredByCredit.length === 0) {
      return { restored: 0, branch: 'live-eligible', spendableDelta: 0, ledgerRowIds: [] }
    }

    const now = opts.now ?? new Date()
    const generation = Number(snapshot.restoreGeneration ?? 0)
    const lotIds = [...new Set(snapshot.coveredByCredit.flatMap((covered) => (covered.lots ?? []).map((lot) => lot.grantId)))]
    const readLot = async (lotId: number) => {
      const result = await tx.execute(sql`
        SELECT id, membership_id, plan_version_id, source_ref, expires_at
        FROM credit_ledger WHERE id = ${lotId} LIMIT 1`)
      return result.rows?.[0] as
        | { id: number; membership_id: number | null; plan_version_id: number | null; source_ref: string; expires_at: string | null }
        | undefined
    }
    const packagePis = [...new Set((await Promise.all(lotIds.map(readLot)))
      .map((lot) => lot?.source_ref.startsWith('order:') ? lot.source_ref.slice('order:'.length) : null)
      .filter((pi): pi is string => Boolean(pi)))].sort()
    await lockPackageEntitlements(tx, packagePis)
    await lockClient(tx, snapshot.clientId)
    const sourceLots = new Map<number, Awaited<ReturnType<typeof readLot>>>()
    for (const lotId of lotIds) sourceLots.set(lotId, await readLot(lotId))

    let restored = 0
    let spendableDelta = 0
    let revokedCount = 0
    let liveCount = 0
    const ledgerRowIds: number[] = []
    for (const [index, covered] of snapshot.coveredByCredit.entries()) {
      const lots = covered.lots?.length ? covered.lots : [{ grantId: 0, units: covered.creditsCount, expiresAt: null }]
      for (const lot of lots) {
        const sourceLot = lot.grantId ? sourceLots.get(lot.grantId) : undefined
        const membershipId = sourceLot?.membership_id ?? lot.membershipId ?? null
        const planVersionId = sourceLot?.plan_version_id ?? null
        const pi = sourceLot?.source_ref.startsWith('order:') ? sourceLot.source_ref.slice('order:'.length) : null
        const revoked = pi ? await hasPackageRefundMarker(tx, pi) : false
        const originalExpiresAtValue = sourceLot?.expires_at ?? lot.expiresAt
        const originalExpiresAt = originalExpiresAtValue ? new Date(originalExpiresAtValue) : null
        const baseRef = `booking:res${reservationId}:restore:g${generation}:p${index}:lot${lot.grantId || 'fallback'}`
        const floor = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
        const linked = !revoked && (!originalExpiresAt || originalExpiresAt.getTime() >= floor.getTime())
        const restore = await restoreCredits(
          payload,
          {
            clientId: snapshot.clientId,
            creditsCount: lot.units,
            sourceRef: revoked ? `${baseRef}:revoked` : baseRef,
            reason: revoked ? 'booking.release.revoked' : 'booking.release',
            membershipId,
            planVersionId,
            originalExpiresAt,
            grantRefId: linked ? lot.grantId || null : null,
            now,
          },
          tx,
        )
        restored += lot.units
        ledgerRowIds.push(restore.id)
        if (revoked) {
          const expired = await tx.execute(sql`
            INSERT INTO credit_ledger
              (client_id, membership_id, plan_version_id, type, amount, grant_ref_id, source_ref, reason, expires_at, created_at, updated_at)
            VALUES (${snapshot.clientId}, ${membershipId}, ${planVersionId}, 'expire', ${-lot.units}, ${restore.id},
                    ${`${baseRef}:revoked:expire`}, 'package.refund.revoked', null, now(), now())
            ON CONFLICT (client_id, source_ref, type) DO NOTHING
            RETURNING id`)
          if ((expired.rows?.length ?? 0) > 0) ledgerRowIds.push(Number((expired.rows![0] as { id: number }).id))
          revokedCount += 1
        } else {
          spendableDelta += lot.units
          liveCount += 1
        }
      }
    }

    const branch: RestoreBranch = revokedCount === 0 ? 'live-eligible' : liveCount === 0 ? 'revoked' : 'mixed'
    return { restored, branch, spendableDelta, ledgerRowIds }
  }
  return opts.trx ? run(opts.trx) : ((await db.drizzle.transaction(run)) as RestoreOutcome)
}

interface SettlementSnapshot {
  clientId: number
  restoreGeneration: number
  coveredByCredit: Array<{
    productId: string
    creditsCount: number
    lots?: Array<{ grantId: number; membershipId?: number | null; units: number; expiresAt: string | null }>
  }>
}
