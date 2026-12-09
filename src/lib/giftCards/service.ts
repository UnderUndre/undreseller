import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { getFeatureSettings } from '@/globals/FeatureSettings'
import { emitTelemetryEvent } from '@/lib/ops/telemetry'
import { generateOpaque128BitCode, hashEmail, hashGiftCardCode } from '@/lib/security/piiHash'

export type GiftCardStatus = 'ISSUED' | 'ACTIVE' | 'REDEEMED' | 'EXPIRED' | 'CLAWBACK'
export type GiftCardOrigin = 'purchased' | 'compensation' | 'referral'
export type GiftCardTxType = 'issue' | 'redeem' | 'refund' | 'clawback' | 'expire'

export class GiftCardError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export interface IssuedGiftCardResult {
  id: number
  code: string
  amountMinor: number
  balanceMinor: number
  currency: string
  status: GiftCardStatus
  origin: GiftCardOrigin
  expiryTs: string
}

/** Pure state transition validator matching FR-018-07 state machine. */
export function canTransitionGiftCard(from: GiftCardStatus, to: GiftCardStatus): boolean {
  switch (from) {
    case 'ISSUED':
      return to === 'ACTIVE' || to === 'CLAWBACK' || to === 'EXPIRED'
    case 'ACTIVE':
      return to === 'ACTIVE' || to === 'REDEEMED' || to === 'EXPIRED' || to === 'CLAWBACK'
    case 'REDEEMED':
      return to === 'ACTIVE' || to === 'EXPIRED'
    case 'EXPIRED':
    case 'CLAWBACK':
      return false
  }
}

/**
 * Issue a new gift card (purchased, compensation, or referral).
 * Returns plaintext 128-bit code ONCE; DB stores only salted SHA-256 codeHash.
 */
export async function issueGiftCard(
  payload: Payload,
  input: {
    amountMinor: number
    currency: string
    origin: GiftCardOrigin
    sourceRef: string
    reason: string
    issuedByOrderId?: number | null
    holderUserId?: number | null
    recipientEmail?: string | null
    recipientEmailHash?: string | null
    validityDays?: number
    now?: Date
  },
): Promise<IssuedGiftCardResult> {
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new GiftCardError('INVALID_AMOUNT', 422, 'amountMinor must be a positive integer')
  }
  const currency = input.currency.trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new GiftCardError('INVALID_CURRENCY', 422, 'currency must be a 3-letter ISO code')
  }

  const settings = await getFeatureSettings(payload)
  const validityDays = input.validityDays ?? settings.giftCardValidityDays
  const now = input.now ?? new Date()
  const expiryTs = new Date(now.getTime() + validityDays * 86_400_000).toISOString()
  const recipientHash =
    input.recipientEmailHash ?? (input.recipientEmail ? hashEmail(input.recipientEmail) : null)

  const rawCode = generateOpaque128BitCode('GC-')
  const codeHash = hashGiftCardCode(rawCode)
  const initialStatus: GiftCardStatus = input.holderUserId ? 'ACTIVE' : 'ISSUED'

  const db: any = payload.db
  const result = await db.drizzle.transaction(async (trx: any) => {
    // Idempotency check on issue sourceRef
    const existingTx = await trx.execute(sql`
      SELECT gc.id, gc.amount_minor, gc.balance_minor, gc.currency, gc.status, gc.origin, gc.expiry_ts
      FROM gift_card_transactions t
      JOIN gift_cards gc ON gc.id = t.gift_card_id
      WHERE t.type = 'issue' AND t.source_ref = ${input.sourceRef}
      LIMIT 1
    `)
    if ((existingTx.rows?.length ?? 0) > 0) {
      const r = existingTx.rows[0] as Record<string, unknown>
      return {
        id: Number(r.id),
        code: '', // never re-disclosed on replay
        amountMinor: Number(r.amount_minor),
        balanceMinor: Number(r.balance_minor),
        currency: String(r.currency),
        status: String(r.status) as GiftCardStatus,
        origin: String(r.origin) as GiftCardOrigin,
        expiryTs: String(r.expiry_ts),
      }
    }

    const inserted = await trx.execute(sql`
      INSERT INTO gift_cards (
        code_hash, amount_minor, currency, balance_minor, holder_user_id,
        recipient_email_hash, expiry_ts, transferable, status, origin,
        issued_by_order_id, created_ts, created_at, updated_at
      )
      VALUES (
        ${codeHash}, ${input.amountMinor}, ${currency}, ${input.amountMinor},
        ${input.holderUserId ?? null}, ${recipientHash}, ${expiryTs}::timestamptz,
        true, ${initialStatus}, ${input.origin}, ${input.issuedByOrderId ?? null},
        ${now.toISOString()}::timestamptz, now(), now()
      )
      RETURNING id
    `)
    const cardId = Number((inserted.rows[0] as { id: number }).id)

    await trx.execute(sql`
      INSERT INTO gift_card_transactions (
        gift_card_id, type, amount_minor, source_ref, reason, created_ts, created_at, updated_at
      )
      VALUES (
        ${cardId}, 'issue', ${input.amountMinor}, ${input.sourceRef},
        ${input.reason}, ${now.toISOString()}::timestamptz, now(), now()
      )
    `)

    return {
      id: cardId,
      code: rawCode,
      amountMinor: input.amountMinor,
      balanceMinor: input.amountMinor,
      currency,
      status: initialStatus,
      origin: input.origin,
      expiryTs,
    }
  })

  emitTelemetryEvent(payload, 'gift_card.issued', {
    cardId: result.id,
    origin: result.origin,
    amountMinor: result.amountMinor,
  })
  return result
}

/**
 * Claim a gift card by its 128-bit code (`ISSUED → ACTIVE`), binding holderUserId.
 * Idempotent if already claimed by the same user.
 */
export async function claimGiftCardByCode(
  payload: Payload,
  input: { code: string; userId: number; now?: Date },
): Promise<{ giftCardId: number; balanceMinor: number; currency: string; status: GiftCardStatus }> {
  const codeHash = hashGiftCardCode(input.code)
  const now = input.now ?? new Date()
  const db: any = payload.db

  return await db.drizzle.transaction(async (trx: any) => {
    const found = await trx.execute(sql`
      SELECT id, status, balance_minor, currency, holder_user_id, expiry_ts
      FROM gift_cards
      WHERE code_hash = ${codeHash}
      LIMIT 1
    `)
    const card = found.rows?.[0] as
      | {
          id: number
          status: GiftCardStatus
          balance_minor: number
          currency: string
          holder_user_id: number | null
          expiry_ts: string
        }
      | undefined
    if (!card) {
      throw new GiftCardError('GIFT_CARD_NOT_FOUND', 404, 'Invalid gift card code')
    }

    await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('giftcard:' || ${String(card.id)}))`)

    const freshRes = await trx.execute(sql`
      SELECT id, status, balance_minor, currency, holder_user_id, expiry_ts
      FROM gift_cards WHERE id = ${card.id} LIMIT 1
    `)
    const fresh = freshRes.rows[0] as typeof card

    if (new Date(fresh.expiry_ts).getTime() <= now.getTime() || fresh.status === 'EXPIRED') {
      throw new GiftCardError('GIFT_CARD_EXPIRED', 422, 'Gift card has expired')
    }
    if (fresh.status === 'CLAWBACK') {
      throw new GiftCardError('GIFT_CARD_CLAWBACK', 422, 'Gift card is no longer valid')
    }
    if (fresh.holder_user_id !== null && Number(fresh.holder_user_id) !== Number(input.userId)) {
      throw new GiftCardError('GIFT_CARD_ALREADY_CLAIMED', 409, 'Gift card is already claimed by another account')
    }

    if (fresh.status === 'ISSUED') {
      await trx.execute(sql`
        UPDATE gift_cards
        SET holder_user_id = ${input.userId}, status = 'ACTIVE', updated_at = now()
        WHERE id = ${fresh.id}
      `)
      return {
        giftCardId: Number(fresh.id),
        balanceMinor: Number(fresh.balance_minor),
        currency: fresh.currency,
        status: 'ACTIVE' as GiftCardStatus,
      }
    }

    return {
      giftCardId: Number(fresh.id),
      balanceMinor: Number(fresh.balance_minor),
      currency: fresh.currency,
      status: fresh.status,
    }
  })
}

/**
 * Redeem balance from an ACTIVE gift card under advisory lock.
 * Idempotent on UNIQUE(gift_card_id, 'redeem', sourceRef).
 */
export async function applyGiftCardBalance(
  payload: Payload,
  input: {
    giftCardId: number
    userId: number
    amountMinor: number
    sourceRef: string
    reservationId?: number | null
    reason?: string
    now?: Date
  },
): Promise<{
  deduped: boolean
  balanceMinor: number
  status: GiftCardStatus
}> {
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new GiftCardError('INVALID_AMOUNT', 422, 'Redemption amount must be > 0')
  }
  const now = input.now ?? new Date()
  const db: any = payload.db

  return await db.drizzle.transaction(async (trx: any) => {
    await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('giftcard:' || ${String(input.giftCardId)}))`)

    const cardRes = await trx.execute(sql`
      SELECT id, status, balance_minor, holder_user_id, expiry_ts
      FROM gift_cards WHERE id = ${input.giftCardId} LIMIT 1
    `)
    const card = cardRes.rows?.[0] as
      | { id: number; status: GiftCardStatus; balance_minor: number; holder_user_id: number | null; expiry_ts: string }
      | undefined
    if (!card) throw new GiftCardError('GIFT_CARD_NOT_FOUND', 404, 'Gift card not found')
    if (Number(card.holder_user_id) !== Number(input.userId)) {
      throw new GiftCardError('FORBIDDEN', 403, 'Gift card belongs to a different user')
    }

    const dup = await trx.execute(sql`
      SELECT id FROM gift_card_transactions
      WHERE gift_card_id = ${input.giftCardId} AND type = 'redeem' AND source_ref = ${input.sourceRef}
      LIMIT 1
    `)
    if ((dup.rows?.length ?? 0) > 0) {
      return { deduped: true, balanceMinor: Number(card.balance_minor), status: card.status }
    }

    if (card.status === 'CLAWBACK') {
      throw new GiftCardError('GIFT_CARD_CLAWBACK', 422, 'Gift card has been clawed back')
    }
    if (card.status === 'EXPIRED' || new Date(card.expiry_ts).getTime() <= now.getTime()) {
      throw new GiftCardError('GIFT_CARD_EXPIRED', 422, 'Gift card has expired')
    }
    if (card.status !== 'ACTIVE') {
      throw new GiftCardError('GIFT_CARD_NOT_ACTIVE', 422, 'Gift card must be claimed/active before redemption')
    }

    const currentBalance = Number(card.balance_minor)
    if (currentBalance < input.amountMinor) {
      throw new GiftCardError(
        'INSUFFICIENT_GIFT_CARD_BALANCE',
        422,
        'Insufficient gift card balance',
      )
    }

    const nextBalance = currentBalance - input.amountMinor
    const nextStatus: GiftCardStatus = nextBalance === 0 ? 'REDEEMED' : 'ACTIVE'

    await trx.execute(sql`
      INSERT INTO gift_card_transactions (
        gift_card_id, type, amount_minor, source_ref, reservation_id, reason, created_ts, created_at, updated_at
      )
      VALUES (
        ${input.giftCardId}, 'redeem', ${-input.amountMinor}, ${input.sourceRef},
        ${input.reservationId ?? null}, ${input.reason ?? 'booking_payment'},
        ${now.toISOString()}::timestamptz, now(), now()
      )
    `)

    await trx.execute(sql`
      UPDATE gift_cards
      SET balance_minor = ${nextBalance}, status = ${nextStatus}, updated_at = now()
      WHERE id = ${input.giftCardId}
    `)

    return { deduped: false, balanceMinor: nextBalance, status: nextStatus }
  })
}

/**
 * Refund back to a gift card (`REDEEMED → ACTIVE` or `ACTIVE → ACTIVE`).
 * If the card is `CLAWBACK` or `EXPIRED`, returns `{ fallbackToCash: true }`
 * so the caller routes the refund to the original cash payment method.
 */
export async function refundToGiftCard(
  payload: Payload,
  input: {
    giftCardId: number
    amountMinor: number
    sourceRef: string
    reservationId?: number | null
    reason?: string
    now?: Date
  },
): Promise<{
  refundedToCard: boolean
  fallbackToCash: boolean
  deduped?: boolean
  balanceMinor: number
  status: GiftCardStatus
}> {
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new GiftCardError('INVALID_AMOUNT', 422, 'Refund amount must be > 0')
  }
  const now = input.now ?? new Date()
  const db: any = payload.db

  return await db.drizzle.transaction(async (trx: any) => {
    await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('giftcard:' || ${String(input.giftCardId)}))`)

    const cardRes = await trx.execute(sql`
      SELECT id, status, balance_minor, amount_minor, expiry_ts
      FROM gift_cards WHERE id = ${input.giftCardId} LIMIT 1
    `)
    const card = cardRes.rows?.[0] as
      | { id: number; status: GiftCardStatus; balance_minor: number; amount_minor: number; expiry_ts: string }
      | undefined
    if (!card) throw new GiftCardError('GIFT_CARD_NOT_FOUND', 404, 'Gift card not found')

    const dup = await trx.execute(sql`
      SELECT id FROM gift_card_transactions
      WHERE gift_card_id = ${input.giftCardId} AND type = 'refund' AND source_ref = ${input.sourceRef}
      LIMIT 1
    `)
    if ((dup.rows?.length ?? 0) > 0) {
      return {
        refundedToCard: true,
        fallbackToCash: false,
        deduped: true,
        balanceMinor: Number(card.balance_minor),
        status: card.status,
      }
    }

    if (
      card.status === 'CLAWBACK' ||
      card.status === 'EXPIRED' ||
      new Date(card.expiry_ts).getTime() <= now.getTime()
    ) {
      return {
        refundedToCard: false,
        fallbackToCash: true,
        balanceMinor: Number(card.balance_minor),
        status: card.status,
      }
    }

    const nextBalance = Number(card.balance_minor) + input.amountMinor
    await trx.execute(sql`
      INSERT INTO gift_card_transactions (
        gift_card_id, type, amount_minor, source_ref, reservation_id, reason, created_ts, created_at, updated_at
      )
      VALUES (
        ${input.giftCardId}, 'refund', ${input.amountMinor}, ${input.sourceRef},
        ${input.reservationId ?? null}, ${input.reason ?? 'reservation_refund'},
        ${now.toISOString()}::timestamptz, now(), now()
      )
    `)

    await trx.execute(sql`
      UPDATE gift_cards
      SET balance_minor = ${nextBalance}, status = 'ACTIVE', updated_at = now()
      WHERE id = ${input.giftCardId}
    `)

    return {
      refundedToCard: true,
      fallbackToCash: false,
      balanceMinor: nextBalance,
      status: 'ACTIVE' as GiftCardStatus,
    }
  })
}

/**
 * OWNER-only fraud/chargeback clawback (`ISSUED|ACTIVE → CLAWBACK`, balance → 0).
 */
export async function clawbackGiftCard(
  payload: Payload,
  input: {
    giftCardId: number
    sourceRef: string
    actorId: string
    reason: string
    now?: Date
  },
): Promise<{ status: GiftCardStatus; clawedBackMinor: number }> {
  const now = input.now ?? new Date()
  const db: any = payload.db

  return await db.drizzle.transaction(async (trx: any) => {
    await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('giftcard:' || ${String(input.giftCardId)}))`)

    const cardRes = await trx.execute(sql`
      SELECT id, status, balance_minor FROM gift_cards WHERE id = ${input.giftCardId} LIMIT 1
    `)
    const card = cardRes.rows?.[0] as { id: number; status: GiftCardStatus; balance_minor: number } | undefined
    if (!card) throw new GiftCardError('GIFT_CARD_NOT_FOUND', 404, 'Gift card not found')
    if (card.status === 'CLAWBACK') {
      return { status: 'CLAWBACK' as GiftCardStatus, clawedBackMinor: 0 }
    }
    if (!canTransitionGiftCard(card.status, 'CLAWBACK')) {
      throw new GiftCardError('INVALID_TRANSITION', 422, `Cannot clawback card in state ${card.status}`)
    }

    const forfeited = Number(card.balance_minor)
    await trx.execute(sql`
      INSERT INTO gift_card_transactions (
        gift_card_id, type, amount_minor, source_ref, reason, created_ts, created_at, updated_at
      )
      VALUES (
        ${input.giftCardId}, 'clawback', ${-forfeited}, ${input.sourceRef},
        ${input.reason}, ${now.toISOString()}::timestamptz, now(), now()
      )
      ON CONFLICT (gift_card_id, type, source_ref) DO NOTHING
    `)

    await trx.execute(sql`
      UPDATE gift_cards SET balance_minor = 0, status = 'CLAWBACK', updated_at = now()
      WHERE id = ${input.giftCardId}
    `)

    await trx.execute(sql`
      INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
      VALUES (
        'gift_card.clawback', ${input.actorId}, 'GIFT_CARD', ${String(input.giftCardId)},
        ${JSON.stringify({ forfeited, reason: input.reason })}::jsonb, now(), now()
      )
    `)

    return { status: 'CLAWBACK' as GiftCardStatus, clawedBackMinor: forfeited }
  })
}

/**
 * Nightly expiry sweep: transitions due ISSUED/ACTIVE/REDEEMED cards to EXPIRED.
 */
export async function expireDueGiftCards(
  payload: Payload,
  now = new Date(),
): Promise<{ expiredCount: number }> {
  const db: any = payload.db
  const nowIso = now.toISOString()

  const due = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT id, balance_minor
      FROM gift_cards
      WHERE status IN ('ISSUED', 'ACTIVE', 'REDEEMED')
        AND expiry_ts <= ${nowIso}::timestamptz
      LIMIT 500
    `,
  })

  let expiredCount = 0
  for (const row of (due.rows ?? []) as Array<{ id: number; balance_minor: number }>) {
    await db.drizzle.transaction(async (trx: any) => {
      await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('giftcard:' || ${String(row.id)}))`)
      const freshRes = await trx.execute(sql`
        SELECT id, status, balance_minor FROM gift_cards
        WHERE id = ${row.id} AND status IN ('ISSUED', 'ACTIVE', 'REDEEMED')
          AND expiry_ts <= ${nowIso}::timestamptz
        LIMIT 1
      `)
      const fresh = freshRes.rows?.[0] as { id: number; balance_minor: number } | undefined
      if (!fresh) return

      const forfeited = Number(fresh.balance_minor)
      await trx.execute(sql`
        INSERT INTO gift_card_transactions (
          gift_card_id, type, amount_minor, source_ref, reason, created_ts, created_at, updated_at
        )
        VALUES (
          ${fresh.id}, 'expire', ${-forfeited}, ${`expire:${fresh.id}`},
          'validity_elapsed', ${nowIso}::timestamptz, now(), now()
        )
        ON CONFLICT (gift_card_id, type, source_ref) DO NOTHING
      `)
      await trx.execute(sql`
        UPDATE gift_cards SET balance_minor = 0, status = 'EXPIRED', updated_at = now()
        WHERE id = ${fresh.id}
      `)
      expiredCount++
    })
  }

  return { expiredCount }
}
