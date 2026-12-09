import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { getFeatureSettings } from '@/globals/FeatureSettings'
import { clawbackGiftCard, issueGiftCard } from '@/lib/giftCards/service'
import { registerVisitClosedListener, type ClosedVisitEvent } from '@/lib/kernel/visitClose'
import { grantCredits } from '@/lib/memberships/creditLedger'
import { emitTelemetryEvent } from '@/lib/ops/telemetry'
import { generateOpaque128BitCode, hashEmail } from '@/lib/security/piiHash'

export class ReferralError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export interface ReferralCodeSummary {
  id: number
  code: string
  status: 'ASSIGNED' | 'USED' | 'EXPIRED'
  expiresAt: string | null
}

export interface ReferralStats {
  pairedCount: number
  vestedCount: number
  perUserCap: number
  rewardKind: 'visit' | 'money'
  rewardAmount: number
}

/**
 * Returns the user's active referral code, creating a 128-bit opaque code if none exists.
 */
export async function getOrCreateReferralCode(
  payload: Payload,
  userId: number,
  now = new Date(),
): Promise<ReferralCodeSummary> {
  const db: any = payload.db
  const existing = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT id, code, status, expires_at
      FROM referral_codes
      WHERE referrer_user_id = ${userId} AND status = 'ASSIGNED'
      ORDER BY id DESC
      LIMIT 1
    `,
  })

  const row = existing.rows?.[0] as
    | { id: number; code: string; status: 'ASSIGNED' | 'USED' | 'EXPIRED'; expires_at: string | null }
    | undefined

  if (row) {
    const expired = row.expires_at && new Date(row.expires_at).getTime() <= now.getTime()
    if (!expired) {
      return {
        id: Number(row.id),
        code: String(row.code),
        status: row.status,
        expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
      }
    }
    await db.execute({
      drizzle: db.drizzle,
      sql: sql`UPDATE referral_codes SET status = 'EXPIRED', updated_at = now() WHERE id = ${row.id}`,
    })
  }

  const settings = await getFeatureSettings(payload)
  const code = generateOpaque128BitCode('REF-').slice(0, 26)
  const expiresAt = settings.referralExpiryDays
    ? new Date(now.getTime() + settings.referralExpiryDays * 86_400_000).toISOString()
    : null

  const inserted = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      INSERT INTO referral_codes (code, referrer_user_id, status, expires_at, created_ts, created_at, updated_at)
      VALUES (${code}, ${userId}, 'ASSIGNED', ${expiresAt}::timestamptz, ${now.toISOString()}::timestamptz, now(), now())
      RETURNING id, code, status, expires_at
    `,
  })
  const created = inserted.rows[0] as {
    id: number
    code: string
    status: 'ASSIGNED'
    expires_at: string | null
  }

  return {
    id: Number(created.id),
    code: String(created.code),
    status: created.status,
    expiresAt: created.expires_at ? new Date(created.expires_at).toISOString() : null,
  }
}

export async function getReferralStatsForUser(
  payload: Payload,
  userId: number,
): Promise<ReferralStats> {
  const settings = await getFeatureSettings(payload)
  const db: any = payload.db
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT
        COUNT(*) FILTER (WHERE status = 'PAIRED') AS paired_count,
        COUNT(*) FILTER (WHERE status = 'VESTED') AS vested_count
      FROM referral_redemptions
      WHERE referrer_user_id = ${userId}
    `,
  })
  const row = res.rows?.[0] as { paired_count?: string | number; vested_count?: string | number } | undefined
  return {
    pairedCount: Number(row?.paired_count ?? 0),
    vestedCount: Number(row?.vested_count ?? 0),
    perUserCap: settings.referralPerUserCap,
    rewardKind: settings.referralRewardKind,
    rewardAmount:
      settings.referralRewardKind === 'money'
        ? settings.referralMoneyMinor
        : settings.referralVisitCredits,
  }
}

/**
 * Pair a referee with a referrer's code (`PAIRED` state).
 * Enforces anti-self-referral (userId OR salted emailHash match),
 * single referral per referee, per-user cap, and monthly/visit budget caps.
 */
export async function redeemReferralCode(
  payload: Payload,
  input: {
    code: string
    refereeUserId: number
    refereeEmail: string
    now?: Date
  },
): Promise<{ redemptionId: number; status: 'PAIRED' }> {
  const now = input.now ?? new Date()
  const normalizedCode = input.code.trim().toUpperCase()
  const refereeEmailHash = hashEmail(input.refereeEmail)
  const settings = await getFeatureSettings(payload)
  const db: any = payload.db

  return await db.drizzle.transaction(async (trx: any) => {
    const codeRes = await trx.execute(sql`
      SELECT rc.id, rc.referrer_user_id, rc.status, rc.expires_at, u.email AS referrer_email
      FROM referral_codes rc
      JOIN users u ON u.id = rc.referrer_user_id
      WHERE UPPER(rc.code) = ${normalizedCode}
      LIMIT 1
    `)
    const codeRow = codeRes.rows?.[0] as
      | {
          id: number
          referrer_user_id: number
          status: string
          expires_at: string | null
          referrer_email: string | null
        }
      | undefined

    if (!codeRow || codeRow.status !== 'ASSIGNED') {
      throw new ReferralError('CODE_INVALID', 404, 'Referral code is invalid or inactive')
    }
    if (codeRow.expires_at && new Date(codeRow.expires_at).getTime() <= now.getTime()) {
      throw new ReferralError('CODE_EXPIRED', 422, 'Referral code has expired')
    }

    const referrerUserId = Number(codeRow.referrer_user_id)
    const referrerEmailHash = codeRow.referrer_email ? hashEmail(codeRow.referrer_email) : ''
    if (referrerUserId === input.refereeUserId || (referrerEmailHash && referrerEmailHash === refereeEmailHash)) {
      throw new ReferralError('SELF_REFERRAL', 422, 'You cannot redeem your own referral code')
    }

    await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('referral:' || ${String(referrerUserId)}))`)

    const existingReferee = await trx.execute(sql`
      SELECT id FROM referral_redemptions
      WHERE referee_user_id = ${input.refereeUserId}
      LIMIT 1
    `)
    if ((existingReferee.rows?.length ?? 0) > 0) {
      throw new ReferralError('ALREADY_REFERRED', 409, 'Your account has already used a referral code')
    }

    // Per-user cap
    const countRes = await trx.execute(sql`
      SELECT COUNT(*) AS cnt
      FROM referral_redemptions
      WHERE referrer_user_id = ${referrerUserId} AND status IN ('PAIRED', 'VESTED')
    `)
    const currentCount = Number((countRes.rows?.[0] as { cnt?: number | string } | undefined)?.cnt ?? 0)
    if (settings.referralPerUserCap > 0 && currentCount >= settings.referralPerUserCap) {
      throw new ReferralError('REFERRAL_CAP_REACHED', 422, 'Referral limit reached for this code')
    }

    // Monthly / global budget caps
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
    if (settings.referralRewardKind === 'visit' && settings.referralVisitCapCount > 0) {
      const visitsMonth = await trx.execute(sql`
        SELECT COUNT(*) AS cnt
        FROM referral_redemptions
        WHERE status IN ('PAIRED', 'VESTED') AND paired_at >= ${monthStart}::timestamptz
      `)
      const monthlyCount = Number((visitsMonth.rows?.[0] as { cnt?: number | string } | undefined)?.cnt ?? 0)
      if (monthlyCount * 2 * settings.referralVisitCredits >= settings.referralVisitCapCount) {
        throw new ReferralError('REFERRAL_CAP_REACHED', 422, 'Monthly referral reward budget reached')
      }
    } else if (
      settings.referralRewardKind === 'money' &&
      settings.referralMonthlyCapMinor !== null &&
      settings.referralMoneyMinor > 0
    ) {
      const moneyMonth = await trx.execute(sql`
        SELECT COUNT(*) AS cnt
        FROM referral_redemptions
        WHERE status IN ('PAIRED', 'VESTED') AND paired_at >= ${monthStart}::timestamptz
      `)
      const monthlyCount = Number((moneyMonth.rows?.[0] as { cnt?: number | string } | undefined)?.cnt ?? 0)
      if (monthlyCount * 2 * settings.referralMoneyMinor >= settings.referralMonthlyCapMinor) {
        throw new ReferralError('REFERRAL_CAP_REACHED', 422, 'Monthly referral budget reached')
      }
    }

    const inserted = await trx.execute(sql`
      INSERT INTO referral_redemptions (
        code_id, referrer_user_id, referee_user_id, referee_email_hash,
        status, paired_at, created_at, updated_at
      )
      VALUES (
        ${Number(codeRow.id)}, ${referrerUserId}, ${input.refereeUserId}, ${refereeEmailHash},
        'PAIRED', ${now.toISOString()}::timestamptz, now(), now()
      )
      RETURNING id
    `)
    const redemptionId = Number((inserted.rows[0] as { id: number }).id)

    emitTelemetryEvent(payload, 'referral.paired', {
      redemptionId,
      codeId: Number(codeRow.id),
    })

    return { redemptionId, status: 'PAIRED' as const }
  })
}

/**
 * Vest a PAIRED referral when the referee completes their first visit (spec 018 FR-018-08).
 * Issues configured reward (visit credits OR money gift card) to BOTH referrer and referee
 * with distinct idempotent sourceRefs (`referral:<redemptionId>:referrer` / `:referee`).
 */
export async function vestReferralOnCompletedVisit(
  payload: Payload,
  event: ClosedVisitEvent,
): Promise<{ vested: boolean; redemptionId?: number }> {
  if (!event.customerId) return { vested: false }

  const settings = await getFeatureSettings(payload)
  const db: any = payload.db

  const claimed = await db.drizzle.transaction(async (trx: any) => {
    const res = await trx.execute(sql`
      UPDATE referral_redemptions
      SET status = 'VESTED',
          vesting_reservation_id = ${event.reservationId},
          updated_at = now()
      WHERE referee_user_id = ${event.customerId}
        AND status = 'PAIRED'
      RETURNING id, referrer_user_id, referee_user_id
    `)
    const row = res.rows?.[0] as
      | { id: number; referrer_user_id: number; referee_user_id: number }
      | undefined
    if (!row) return null

    await trx.execute(sql`
      INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
      VALUES (
        'referral.vested',
        'SYSTEM',
        'REFERRAL',
        ${String(row.id)},
        ${JSON.stringify({ reservationId: event.reservationId, kind: settings.referralRewardKind })}::jsonb,
        now(),
        now()
      )
    `)
    return {
      redemptionId: Number(row.id),
      referrerUserId: Number(row.referrer_user_id),
      refereeUserId: Number(row.referee_user_id),
    }
  })

  if (!claimed) return { vested: false }

  const now = new Date()
  const expiresAt = settings.referralExpiryDays
    ? new Date(now.getTime() + settings.referralExpiryDays * 86_400_000)
    : null

  const recipients: Array<{ userId: number; side: 'referrer' | 'referee' }> = [
    { userId: claimed.referrerUserId, side: 'referrer' },
    { userId: claimed.refereeUserId, side: 'referee' },
  ]

  for (const target of recipients) {
    const sourceRef = `referral:${claimed.redemptionId}:${target.side}`
    if (settings.referralRewardKind === 'money' && settings.referralMoneyMinor > 0) {
      await issueGiftCard(payload, {
        amountMinor: settings.referralMoneyMinor,
        currency: 'USD',
        origin: 'referral',
        sourceRef,
        reason: `referral_${target.side}_reward`,
        holderUserId: target.userId,
        validityDays: settings.referralExpiryDays ?? settings.giftCardValidityDays,
        now,
      })
    } else if (settings.referralVisitCredits > 0) {
      await grantCredits(payload, {
        clientId: target.userId,
        creditsCount: settings.referralVisitCredits,
        sourceRef,
        reason: `referral_${target.side}_reward`,
        expiresAt,
        grantType: 'referral',
      })
    }
  }

  emitTelemetryEvent(payload, 'referral.vested', {
    redemptionId: claimed.redemptionId,
    reservationId: event.reservationId,
    kind: settings.referralRewardKind,
  })
  return { vested: true, redemptionId: claimed.redemptionId }
}

/**
 * Clawback referral rewards if the vesting reservation is later refunded/charged back.
 */
export async function clawbackReferralOnPostVestingRefund(
  payload: Payload,
  reservationId: number,
  actorId = 'SYSTEM',
): Promise<{ clawedBack: boolean }> {
  const db: any = payload.db
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      UPDATE referral_redemptions
      SET status = 'CANCELLED', updated_at = now()
      WHERE vesting_reservation_id = ${reservationId} AND status = 'VESTED'
      RETURNING id
    `,
  })
  const row = res.rows?.[0] as { id: number } | undefined
  if (!row) return { clawedBack: false }

  const redemptionId = Number(row.id)
  const gcRows = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT DISTINCT gift_card_id
      FROM gift_card_transactions
      WHERE type = 'issue'
        AND source_ref IN (${`referral:${redemptionId}:referrer`}, ${`referral:${redemptionId}:referee`})
    `,
  })
  for (const gc of (gcRows.rows ?? []) as Array<{ gift_card_id: number }>) {
    await clawbackGiftCard(payload, {
      giftCardId: Number(gc.gift_card_id),
      sourceRef: `referral_clawback:${redemptionId}:${gc.gift_card_id}`,
      actorId,
      reason: 'post_vesting_refund',
    }).catch(() => {})
  }

  return { clawedBack: true }
}

let listenerRegistered = false

export function ensureReferralVisitListenerRegistered(): void {
  if (listenerRegistered) return
  listenerRegistered = true
  registerVisitClosedListener(async (payload, evt) => {
    await vestReferralOnCompletedVisit(payload, evt)
  })
}
