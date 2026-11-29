import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

/**
 * Credit ledger service (spec 016 FR-1605, fixes F2/F3/F5 antigravity):
 * append-only visit-credit journal with lot accounting. Units are VISITS,
 * never money (fix F10). Every write is raw SQL inside the CALLER's domain
 * transaction when one is supplied (booking/payment flows pass their `trx`),
 * otherwise a dedicated transaction — a ledger op is never committed without
 * the domain event it belongs to (NFR-1605 fail-closed money).
 *
 * Idempotency: UNIQUE(client_id, source_ref, type) with granular per-lot
 * sourceRefs (fix F2) — `booking:<intentId>:<posIndex>:lot<grantId>` stays
 * unique even when one position spans two lots. Expiry references each lot
 * separately, so a cron run never collides across clients.
 *
 * Locking (research D6): `pg_advisory_xact_lock(hashtext('membership:' ||
 * client_id))` serializes every balance mutation per client — ORM-level
 * transactions alone do NOT protect the derived balance from lost updates.
 */

export type LedgerType = 'grant' | 'consume' | 'restore' | 'expire'

export interface LedgerLot {
  grantId: number
  units: number
  expiresAt: string | null
}

export interface GrantCreditsInput {
  clientId: number
  membershipId?: number | null
  planVersionId?: number | null
  creditsCount: number
  sourceRef: string
  reason: string
  expiresAt?: Date | null
}

export interface ConsumeCreditsInput {
  clientId: number
  creditsCount: number
  /** Granular per-position ref; a per-lot suffix is appended internally. */
  sourceRef: string
  reason: string
  membershipId?: number | null
  planVersionId?: number | null
}

export interface ConsumeCreditsResult {
  /** Units actually reserved (≤ requested). Shortfall must fall back to cash. */
  consumed: number
  shortfall: number
  lots: LedgerLot[]
}

type TrxLike = { execute: (q: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> }
type DbLike = { drizzle: { transaction: (fn: (trx: TrxLike) => Promise<unknown>) => Promise<unknown> } }

function dbOf(payload: Payload): DbLike {
  return payload.db as unknown as DbLike
}

/** Lot view: live grants minus their consumed/expired units plus restorations. */
function lotBalanceSql(clientId: number) {
  return sql`
  WITH live AS (
    SELECT g.id, g.amount, g.expires_at
    FROM credit_ledger g
    WHERE g.client_id = ${clientId} AND g.type = 'grant'
      AND (g.expires_at IS NULL OR g.expires_at > now())
  ),
  draw AS (
    SELECT l.grant_ref_id,
           SUM(CASE WHEN l.type IN ('consume', 'expire') THEN -l.amount ELSE 0 END) AS drawn,
           SUM(CASE WHEN l.type = 'restore' THEN l.amount ELSE 0 END) AS given_back
    FROM credit_ledger l
    WHERE l.client_id = ${clientId} AND l.grant_ref_id IS NOT NULL
    GROUP BY l.grant_ref_id
  )
  SELECT g.id, g.amount - COALESCE(d.drawn, 0) + COALESCE(d.given_back, 0) AS remaining,
         g.expires_at
  FROM live g LEFT JOIN draw d ON d.grant_ref_id = g.id
  WHERE g.amount - COALESCE(d.drawn, 0) + COALESCE(d.given_back, 0) > 0
  ORDER BY g.expires_at NULLS LAST, g.id ASC
`
}

export async function grantCredits(
  payload: Payload,
  input: GrantCreditsInput,
  trx?: TrxLike,
): Promise<{ grantId: number }> {
  if (!Number.isInteger(input.creditsCount) || input.creditsCount <= 0) {
    throw new Error('creditLedger: grant amount must be a positive integer (visits, not money)')
  }
  const run = async (tx: TrxLike): Promise<{ grantId: number }> => {
    await tx.execute(sql`
      SELECT pg_advisory_xact_lock(hashtext('membership:' || ${input.clientId}))`)
    const res = await tx.execute(sql`
      INSERT INTO credit_ledger
        (client_id, membership_id, plan_version_id, type, amount, grant_ref_id, source_ref, reason, expires_at, created_at, updated_at)
      VALUES (${input.clientId}, ${input.membershipId ?? null}, ${input.planVersionId ?? null}, 'grant',
              ${input.creditsCount}, null, ${input.sourceRef}, ${input.reason},
              ${input.expiresAt ? input.expiresAt.toISOString() : null}, now(), now())
      ON CONFLICT (client_id, source_ref, type) DO NOTHING
      RETURNING id`)
    const row = res.rows?.[0]
    if (!row) {
      // Idempotent replay (webhook retry): locate the existing grant.
      const existing = await tx.execute(sql`
        SELECT id FROM credit_ledger
        WHERE client_id = ${input.clientId} AND source_ref = ${input.sourceRef} AND type = 'grant'
        LIMIT 1`)
      return { grantId: Number((existing.rows?.[0] as { id: number } | undefined)?.id ?? 0) }
    }
    return { grantId: Number(row.id) }
  }
  return trx ? run(trx) : (dbOf(payload).drizzle.transaction(run) as Promise<{ grantId: number }>)
}

export async function consumeCredits(
  payload: Payload,
  input: ConsumeCreditsInput,
  trx?: TrxLike,
): Promise<ConsumeCreditsResult> {
  if (!Number.isInteger(input.creditsCount) || input.creditsCount <= 0) {
    throw new Error('creditLedger: consume amount must be a positive integer (visits, not money)')
  }
  const run = async (tx: TrxLike): Promise<ConsumeCreditsResult> => {
    await tx.execute(sql`
      SELECT pg_advisory_xact_lock(hashtext('membership:' || ${input.clientId}))`)
    // Idempotent replay: if the base ref already consumed anything, no-op.
    const replay = await tx.execute(sql`
      SELECT id FROM credit_ledger
      WHERE client_id = ${input.clientId} AND type = 'consume'
        AND source_ref = ${input.sourceRef + ':lot0'}
      LIMIT 1`)
    if ((replay.rows?.length ?? 0) > 0) {
      return { consumed: 0, shortfall: 0, lots: [] }
    }
    const lotsRes = await tx.execute(lotBalanceSql(input.clientId))
    const lots = (lotsRes.rows ?? []) as Array<{ id: number; remaining: number; expires_at: string | null }>
    const lotsOut: LedgerLot[] = []
    let left = input.creditsCount
    for (const lot of lots) {
      if (left <= 0) break
      const take = Math.min(left, Number(lot.remaining))
      if (take <= 0) continue
      await tx.execute(sql`
        INSERT INTO credit_ledger
          (client_id, membership_id, plan_version_id, type, amount, grant_ref_id, source_ref, reason, expires_at, created_at, updated_at)
        VALUES (${input.clientId}, ${input.membershipId ?? null}, ${input.planVersionId ?? null}, 'consume',
                ${-take}, ${lot.id}, ${input.sourceRef + ':lot' + lot.id}, ${input.reason}, null, now(), now())`)
      lotsOut.push({ grantId: Number(lot.id), units: take, expiresAt: lot.expires_at })
      left -= take
    }
    return { consumed: input.creditsCount - left, shortfall: left, lots: lotsOut }
  }
  return trx ? run(trx) : (dbOf(payload).drizzle.transaction(run) as Promise<ConsumeCreditsResult>)
}

export interface RestoreCreditsInput {
  clientId: number
  creditsCount: number
  sourceRef: string
  reason: string
  membershipId?: number | null
  planVersionId?: number | null
  /** Inherit the original lot's expiry with a now+7d floor (fix F3). */
  originalExpiresAt?: Date | null
}

export async function restoreCredits(
  payload: Payload,
  input: RestoreCreditsInput,
  trx?: TrxLike,
): Promise<{ id: number }> {
  if (!Number.isInteger(input.creditsCount) || input.creditsCount <= 0) {
    throw new Error('creditLedger: restore amount must be a positive integer')
  }
  const floor = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  const effective =
    input.originalExpiresAt && input.originalExpiresAt.getTime() > floor.getTime() ? input.originalExpiresAt : floor
  const run = async (tx: TrxLike): Promise<{ id: number }> => {
    await tx.execute(sql`
      SELECT pg_advisory_xact_lock(hashtext('membership:' || ${input.clientId}))`)
    const res = await tx.execute(sql`
      INSERT INTO credit_ledger
        (client_id, membership_id, plan_version_id, type, amount, grant_ref_id, source_ref, reason, expires_at, created_at, updated_at)
      VALUES (${input.clientId}, ${input.membershipId ?? null}, ${input.planVersionId ?? null}, 'restore',
              ${input.creditsCount}, null, ${input.sourceRef}, ${input.reason},
              ${effective.toISOString()}, now(), now())
      ON CONFLICT (client_id, source_ref, type) DO NOTHING
      RETURNING id`)
    const row = res.rows?.[0]
    if (row) return { id: Number(row.id) }
    const existing = await tx.execute(sql`
      SELECT id FROM credit_ledger
      WHERE client_id = ${input.clientId} AND source_ref = ${input.sourceRef} AND type = 'restore' LIMIT 1`)
    return { id: Number((existing.rows?.[0] as { id: number } | undefined)?.id ?? 0) }
  }
  return trx ? run(trx) : (dbOf(payload).drizzle.transaction(run) as Promise<{ id: number }>)
}

/** Available balance for surfaces + settlement loaders (≤2 SQL, NFR-1603). */
export async function availableBalance(
  payload: Payload,
  clientId: number,
): Promise<{ available: number; nextExpiry: { units: number; at: string } | null }> {
  const db: any = payload.db
  const res = await db.execute({ drizzle: db.drizzle, sql: lotBalanceSql(clientId) })
  const rows = (res.rows ?? []) as Array<{ remaining: number; expires_at: string | null }>
  let available = 0
  let next: { units: number; at: string } | null = null
  for (const r of rows) {
    available += Number(r.remaining)
    if (r.expires_at && (!next || new Date(r.expires_at) < new Date(next.at))) {
      next = { units: Number(r.remaining), at: new Date(r.expires_at).toISOString() }
    }
  }
  return { available, nextExpiry: next }
}

/**
 * Expiry sweep helper (FR-1610, fix F3): returns per-lot UNUSED remainders for
 * live-in-past grants — the cron writes `expire` rows only for these, so a
 * partially spent lot never burns its spent units twice.
 */
export async function expiredLotRemainders(
  payload: Payload,
  now: Date,
): Promise<Array<{ clientId: number; grantId: number; units: number; membershipId: number | null; planVersionId: number | null }>> {
  const db: any = payload.db
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      WITH past_grants AS (
        SELECT g.id, g.client_id, g.amount, g.membership_id, g.plan_version_id, g.source_ref
        FROM credit_ledger g
        WHERE g.type = 'grant' AND g.expires_at IS NOT NULL AND g.expires_at <= ${now.toISOString()}
      ),
      draw AS (
        SELECT l.grant_ref_id,
               SUM(CASE WHEN l.type IN ('consume', 'expire') THEN -l.amount ELSE 0 END) AS drawn,
               SUM(CASE WHEN l.type = 'restore' THEN l.amount ELSE 0 END) AS given_back
        FROM credit_ledger l
        WHERE l.grant_ref_id IS NOT NULL
        GROUP BY l.grant_ref_id
      )
      SELECT pg.client_id, pg.id AS grant_ref_id,
             pg.amount - COALESCE(d.drawn, 0) + COALESCE(d.given_back, 0) AS remaining,
             pg.membership_id, pg.plan_version_id
      FROM past_grants pg LEFT JOIN draw d ON d.grant_ref_id = pg.id
      WHERE pg.amount - COALESCE(d.drawn, 0) + COALESCE(d.given_back, 0) > 0`,
  })
  return ((res.rows ?? []) as Array<Record<string, unknown>>).map((r) => ({
    clientId: Number(r.client_id),
    grantId: Number(r.grant_ref_id),
    units: Number(r.remaining),
    membershipId: r.membership_id === null || r.membership_id === undefined ? null : Number(r.membership_id),
    planVersionId: r.plan_version_id === null || r.plan_version_id === undefined ? null : Number(r.plan_version_id),
  }))
}
