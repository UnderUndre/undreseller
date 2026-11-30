import { sql } from '@payloadcms/db-postgres'

/**
 * Typed advisory-lock helpers (spec 017 T012, FR-1707/NFR-1707): every
 * multi-object money mutation acquires its locks in ONE documented global
 * order — lexicographic by resource class prefix, then by id — so concurrent
 * booking/refund/webhook paths can never deadlock.
 *
 * Global order (ascending):
 *   package_entitlement:<pi>  (multiple PIs → sorted lexicographically first)
 *   membership:<clientId>
 *   resource_slot_lock:<resourceId> / resource_slot_cancel_<reservationId>
 *   refund_resolve_<orderId>   (ALWAYS last before Stripe network)
 *
 * All helpers are transaction-scoped (`pg_advisory_xact_lock`): the lock
 * releases with the caller's transaction — never call across a commit.
 */

type TrxLike = { execute: (q: unknown) => Promise<unknown> }

function lockKey(prefix: string, id: string | number): string {
  return `${prefix}${String(id)}`
}

export async function lockPackageEntitlement(trx: TrxLike, pi: string): Promise<void> {
  await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey('package_entitlement:', pi)}))`)
}

export async function lockPackageEntitlements(trx: TrxLike, pis: Iterable<string>): Promise<void> {
  for (const pi of [...new Set(pis)].sort()) {
    await lockPackageEntitlement(trx, pi)
  }
}

export async function lockResource(trx: TrxLike, resourceId: string): Promise<void> {
  await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey('resource_slot_lock_', resourceId)}))`)
}

export async function lockReservation(trx: TrxLike, reservationId: number): Promise<void> {
  await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey('resource_slot_cancel_', reservationId)}))`)
}

export async function lockClient(trx: TrxLike, clientId: number): Promise<void> {
  await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey('membership:', clientId)}))`)
}

export async function lockRefund(trx: TrxLike, orderId: number): Promise<void> {
  await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey('refund_resolve_', orderId)}))`)
}

/** True for PostgreSQL deadlock `40P01` — caller rolls back and retries fresh. */
export function isDeadlock(err: unknown): boolean {
  const code = (err as { code?: string; cause?: { code?: string } } | null)?.code
  const causeCode = (err as { cause?: { code?: string } } | null)?.cause?.code
  return code === '40P01' || causeCode === '40P01'
}
