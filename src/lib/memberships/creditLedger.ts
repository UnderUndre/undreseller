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
  membershipId: number | null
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
  /** Spec 018 FR-018-08: distinguishes referral visit-credit grants from standard membership grants. */
  grantType?: 'standard' | 'referral'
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

export type LedgerTrx = { execute: (q: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> }
type DbLike = { drizzle: { transaction: (fn: (trx: LedgerTrx) => Promise<unknown>) => Promise<unknown> } }

function dbOf(payload: Payload): DbLike {
  return payload.db as unknown as DbLike
}

/** Lot view: grants and standalone restores, minus linked consume/expire rows. */
function lotBalanceSql(clientId: number) {
  return sql`
  WITH lots AS (
    SELECT g.id, g.client_id, g.membership_id, g.plan_version_id, g.amount, g.expires_at
    FROM credit_ledger g
    WHERE g.client_id = ${clientId} AND g.type = 'grant'
    UNION ALL
    SELECT r.id, r.client_id, r.membership_id, r.plan_version_id, r.amount, r.expires_at
    FROM credit_ledger r
    WHERE r.client_id = ${clientId} AND r.type = 'restore' AND r.grant_ref_id IS NULL
  ),
  draw AS (
    SELECT l.grant_ref_id,
           SUM(CASE WHEN l.type IN ('consume', 'expire') THEN -l.amount ELSE 0 END) AS drawn,
           SUM(CASE WHEN l.type = 'restore' THEN l.amount ELSE 0 END) AS given_back
    FROM credit_ledger l
    WHERE l.client_id = ${clientId} AND l.grant_ref_id IS NOT NULL
    GROUP BY l.grant_ref_id
  )
  SELECT l.id, l.membership_id, l.plan_version_id,
         l.amount - COALESCE(d.drawn, 0) + COALESCE(d.given_back, 0) AS remaining,
         l.expires_at
  FROM lots l LEFT JOIN draw d ON d.grant_ref_id = l.id
  WHERE (l.expires_at IS NULL OR l.expires_at > now())
    AND l.amount - COALESCE(d.drawn, 0) + COALESCE(d.given_back, 0) > 0
  ORDER BY l.expires_at NULLS LAST, l.id ASC
`
}

export async function grantCredits(
  payload: Payload,
  input: GrantCreditsInput,
  trx?: LedgerTrx,
): Promise<{ grantId: number }> {
  if (!Number.isInteger(input.creditsCount) || input.creditsCount <= 0) {
    throw new Error('creditLedger: grant amount must be a positive integer (visits, not money)')
  }
  const run = async (tx: LedgerTrx): Promise<{ grantId: number }> => {
    await tx.execute(sql`
      SELECT pg_advisory_xact_lock(hashtext('membership:' || ${input.clientId}))`)
    const grantType = input.grantType ?? 'standard'
    const res = await tx.execute(sql`
      INSERT INTO credit_ledger
        (client_id, membership_id, plan_version_id, type, grant_type, amount, grant_ref_id, source_ref, reason, expires_at, created_at, updated_at)
      VALUES (${input.clientId}, ${input.membershipId ?? null}, ${input.planVersionId ?? null}, 'grant',
              ${grantType}, ${input.creditsCount}, null, ${input.sourceRef}, ${input.reason},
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
  trx?: LedgerTrx,
): Promise<ConsumeCreditsResult> {
  if (!Number.isInteger(input.creditsCount) || input.creditsCount <= 0) {
    throw new Error('creditLedger: consume amount must be a positive integer (visits, not money)')
  }
  const run = async (tx: LedgerTrx): Promise<ConsumeCreditsResult> => {
    await tx.execute(sql`
      SELECT pg_advisory_xact_lock(hashtext('membership:' || ${input.clientId}))`)
    const escapedSourceRef = input.sourceRef.replace(/[!%_]/g, '!$&')
    const replay = await tx.execute(sql`
      SELECT id, grant_ref_id, membership_id, amount
      FROM credit_ledger
      WHERE client_id = ${input.clientId} AND type = 'consume'
        AND source_ref LIKE ${`${escapedSourceRef}:lot%`} ESCAPE '!'
      ORDER BY id`)
    if ((replay.rows?.length ?? 0) > 0) {
      const replayLots: LedgerLot[] = []
      let consumed = 0
      for (const row of replay.rows ?? []) {
        const units = -Number(row.amount)
        const source = await tx.execute(sql`SELECT expires_at FROM credit_ledger WHERE id = ${Number(row.grant_ref_id)} LIMIT 1`)
        const expiresAt = (source.rows?.[0] as { expires_at: string | null } | undefined)?.expires_at ?? null
        consumed += units
        replayLots.push({
          grantId: Number(row.grant_ref_id),
          membershipId: row.membership_id === null ? null : Number(row.membership_id),
          units,
          expiresAt,
        })
      }
      return { consumed, shortfall: Math.max(0, input.creditsCount - consumed), lots: replayLots }
    }
    const lotsRes = await tx.execute(lotBalanceSql(input.clientId))
    const lots = (lotsRes.rows ?? []) as Array<{
      id: number
      membership_id: number | null
      plan_version_id: number | null
      remaining: number
      expires_at: string | null
    }>
    const lotsOut: LedgerLot[] = []
    let left = input.creditsCount
    for (const lot of lots) {
      if (left <= 0) break
      const take = Math.min(left, Number(lot.remaining))
      if (take <= 0) continue
      await tx.execute(sql`
        INSERT INTO credit_ledger
          (client_id, membership_id, plan_version_id, type, amount, grant_ref_id, source_ref, reason, expires_at, created_at, updated_at)
        VALUES (${input.clientId}, ${lot.membership_id}, ${lot.plan_version_id}, 'consume',
                ${-take}, ${lot.id}, ${input.sourceRef + ':lot' + lot.id}, ${input.reason}, null, now(), now())`)
      lotsOut.push({
        grantId: Number(lot.id),
        membershipId: lot.membership_id === null ? null : Number(lot.membership_id),
        units: take,
        expiresAt: lot.expires_at,
      })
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
  grantRefId?: number | null
  now?: Date
}

export async function restoreCredits(
  payload: Payload,
  input: RestoreCreditsInput,
  trx?: LedgerTrx,
): Promise<{ id: number }> {
  if (!Number.isInteger(input.creditsCount) || input.creditsCount <= 0) {
    throw new Error('creditLedger: restore amount must be a positive integer')
  }
  const currentTime = input.now ?? new Date()
  const floor = new Date(currentTime.getTime() + 7 * 24 * 60 * 60 * 1000)
  const effective =
    input.originalExpiresAt && input.originalExpiresAt.getTime() > floor.getTime() ? input.originalExpiresAt : floor
  const run = async (tx: LedgerTrx): Promise<{ id: number }> => {
    await tx.execute(sql`
      SELECT pg_advisory_xact_lock(hashtext('membership:' || ${input.clientId}))`)
    const res = await tx.execute(sql`
      INSERT INTO credit_ledger
        (client_id, membership_id, plan_version_id, type, amount, grant_ref_id, source_ref, reason, expires_at, created_at, updated_at)
      VALUES (${input.clientId}, ${input.membershipId ?? null}, ${input.planVersionId ?? null}, 'restore',
              ${input.creditsCount}, ${input.grantRefId ?? null}, ${input.sourceRef}, ${input.reason},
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
  trx?: LedgerTrx,
): Promise<{ available: number; nextExpiry: { units: number; at: string } | null }> {
  const db: any = payload.db
  const res = trx
    ? await trx.execute(lotBalanceSql(clientId))
    : await db.execute({ drizzle: db.drizzle, sql: lotBalanceSql(clientId) })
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
export interface ExpiredLotRemainder {
  clientId: number
  grantId: number
  units: number
  membershipId: number | null
  planVersionId: number | null
  expiresAt: string
}

export interface ExpiredLotPageOptions {
  afterExpiresAt?: string | Date | null
  afterId?: number | null
  limit?: number
}

export async function expiredLotRemainders(
  payload: Payload,
  now: Date,
  options: ExpiredLotPageOptions = {},
): Promise<ExpiredLotRemainder[]> {
  const db: any = payload.db
  const afterExpiresAt = options.afterExpiresAt instanceof Date ? options.afterExpiresAt.toISOString() : options.afterExpiresAt
  const cursor = afterExpiresAt && options.afterId
    ? sql`AND (l.expires_at, l.id) > (${afterExpiresAt}::timestamptz, ${options.afterId})`
    : sql``
  const limit = options.limit ? sql`LIMIT ${options.limit}` : sql``
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      WITH lots AS (
        SELECT g.id, g.client_id, g.amount, g.membership_id, g.plan_version_id, g.expires_at
        FROM credit_ledger g
        WHERE g.type = 'grant' AND g.expires_at IS NOT NULL AND g.expires_at <= ${now.toISOString()}
        UNION ALL
        SELECT r.id, r.client_id, r.amount, r.membership_id, r.plan_version_id, r.expires_at
        FROM credit_ledger r
        WHERE r.type = 'restore' AND r.grant_ref_id IS NULL
          AND r.expires_at IS NOT NULL AND r.expires_at <= ${now.toISOString()}
      ),
      draw AS (
        SELECT l.grant_ref_id,
               SUM(CASE WHEN l.type IN ('consume', 'expire') THEN -l.amount ELSE 0 END) AS drawn,
               SUM(CASE WHEN l.type = 'restore' THEN l.amount ELSE 0 END) AS given_back
        FROM credit_ledger l
        WHERE l.grant_ref_id IS NOT NULL
        GROUP BY l.grant_ref_id
      )
      SELECT l.client_id, l.id AS grant_ref_id,
             l.amount - COALESCE(d.drawn, 0) + COALESCE(d.given_back, 0) AS remaining,
             l.membership_id, l.plan_version_id, l.expires_at
      FROM lots l LEFT JOIN draw d ON d.grant_ref_id = l.id
      WHERE l.amount - COALESCE(d.drawn, 0) + COALESCE(d.given_back, 0) > 0
        ${cursor}
      ORDER BY l.expires_at, l.id
      ${limit}`,
  })
  return ((res.rows ?? []) as Array<Record<string, unknown>>).map((r) => ({
    clientId: Number(r.client_id),
    grantId: Number(r.grant_ref_id),
    units: Number(r.remaining),
    membershipId: r.membership_id === null || r.membership_id === undefined ? null : Number(r.membership_id),
    planVersionId: r.plan_version_id === null || r.plan_version_id === undefined ? null : Number(r.plan_version_id),
    expiresAt: String(r.expires_at),
  }))
}

export async function expiredLotBacklog(
  payload: Payload,
  now: Date,
): Promise<{ count: number; oldestExpiresAt: string | null }> {
  const db: any = payload.db
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      WITH lots AS (
        SELECT g.id, g.amount, g.expires_at
        FROM credit_ledger g
        WHERE g.type = 'grant' AND g.expires_at IS NOT NULL AND g.expires_at <= ${now.toISOString()}
        UNION ALL
        SELECT r.id, r.amount, r.expires_at
        FROM credit_ledger r
        WHERE r.type = 'restore' AND r.grant_ref_id IS NULL
          AND r.expires_at IS NOT NULL AND r.expires_at <= ${now.toISOString()}
      ),
      draw AS (
        SELECT l.grant_ref_id,
               SUM(CASE WHEN l.type IN ('consume', 'expire') THEN -l.amount ELSE 0 END) AS drawn,
               SUM(CASE WHEN l.type = 'restore' THEN l.amount ELSE 0 END) AS given_back
        FROM credit_ledger l
        WHERE l.grant_ref_id IS NOT NULL
        GROUP BY l.grant_ref_id
      )
      SELECT count(*) AS n, min(l.expires_at) AS oldest
      FROM lots l LEFT JOIN draw d ON d.grant_ref_id = l.id
      WHERE l.amount - COALESCE(d.drawn, 0) + COALESCE(d.given_back, 0) > 0`,
  })
  const row = res.rows?.[0] as { n: number | string; oldest: string | null } | undefined
  return { count: Number(row?.n ?? 0), oldestExpiresAt: row?.oldest ?? null }
}
