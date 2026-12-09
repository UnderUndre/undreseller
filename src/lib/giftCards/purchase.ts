import { randomUUID } from 'node:crypto'
import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { getFeatureSettings } from '@/globals/FeatureSettings'
import { GiftCardError, issueGiftCard } from '@/lib/giftCards/service'
import { stripeGateway, type PaymentGateway } from '@/lib/payments/stripeGateway'
import { hashEmail } from '@/lib/security/piiHash'

export interface GiftCardPurchaseMetadata {
  orderId: number
  amountMinor: number
  currency: string
  recipientEmailHash: string | null
}

export function readGiftCardPurchaseMetadata(
  obj: Record<string, unknown>,
): GiftCardPurchaseMetadata | null {
  const meta = obj.metadata as Record<string, unknown> | undefined
  if (!meta || meta.gift_card_purchase !== 'true') return null
  const orderId = Number(meta.orderId)
  const amountMinor = Number(meta.amountMinor)
  const currency = typeof meta.currency === 'string' ? meta.currency.toUpperCase() : 'USD'
  if (!Number.isInteger(orderId) || orderId <= 0 || !Number.isInteger(amountMinor) || amountMinor <= 0) {
    return null
  }
  return {
    orderId,
    amountMinor,
    currency,
    recipientEmailHash:
      typeof meta.recipientEmailHash === 'string' && meta.recipientEmailHash.length === 64
        ? meta.recipientEmailHash
        : null,
  }
}

/**
 * Initiates a gift card purchase checkout session (FR-018-07, T016).
 * Strictly gated by BOTH `giftCardPurchaseEnabled === true` AND a recorded
 * `giftCardJurisdictionCheckAt` timestamp.
 */
export async function initiateGiftCardPurchase(
  payload: Payload,
  input: {
    buyerUserId: number
    buyerEmail: string
    amountMinor: number
    currency?: string
    recipientEmail?: string | null
    regionCode?: string
    gateway?: PaymentGateway
  },
): Promise<{ orderId: number; checkoutUrl: string }> {
  const settings = await getFeatureSettings(payload)
  if (!settings.giftCardPurchaseEnabled || !settings.giftCardJurisdictionCheckAt) {
    throw new GiftCardError(
      'GIFT_CARDS_DISABLED',
      403,
      'Gift card purchase is disabled until enabled by the store owner after jurisdiction review',
    )
  }

  if (!Number.isInteger(input.amountMinor) || input.amountMinor < 100 || input.amountMinor > 1_000_000) {
    throw new GiftCardError('INVALID_AMOUNT', 422, 'Gift card amount must be between 1.00 and 10,000.00')
  }

  const currency = (input.currency ?? 'USD').trim().toUpperCase()
  const recipientEmailHash = input.recipientEmail ? hashEmail(input.recipientEmail) : null

  const db: any = payload.db
  const orderRes = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      INSERT INTO orders (customer_id, customer_email, status, amount, currency, access_token, created_at, updated_at)
      VALUES (${input.buyerUserId}, ${input.buyerEmail}, 'processing', ${input.amountMinor}, ${currency}, ${randomUUID()}, now(), now())
      RETURNING id
    `,
  })
  const orderId = Number((orderRes.rows[0] as { id: number }).id)

  const gw = input.gateway ?? stripeGateway
  if (!gw.createGiftCardCheckoutSession) {
    throw new GiftCardError('PAYMENT_UNAVAILABLE', 502, 'Gift card checkout session unavailable')
  }

  const session = await gw.createGiftCardCheckoutSession({
    orderId,
    amountMinor: input.amountMinor,
    currency,
    buyerEmail: input.buyerEmail,
    recipientEmailHash,
    taxRegions: settings.taxRegions,
    regionCode: input.regionCode,
  })

  return { orderId, checkoutUrl: session.url }
}

/**
 * Webhook fulfillment for a paid gift card checkout session (idempotent via
 * `sourceRef = order:<orderId>`).
 */
export async function fulfillGiftCardPurchase(
  payload: Payload,
  meta: GiftCardPurchaseMetadata,
  providerRef: string,
): Promise<{ cardId: number; code: string }> {
  const db: any = payload.db
  await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      UPDATE orders
      SET status = 'completed',
          stripe_payment_intent_ref = COALESCE(stripe_payment_intent_ref, ${providerRef}),
          updated_at = now()
      WHERE id = ${meta.orderId}
    `,
  })

  const issued = await issueGiftCard(payload, {
    amountMinor: meta.amountMinor,
    currency: meta.currency,
    origin: 'purchased',
    sourceRef: `order:${meta.orderId}`,
    reason: 'gift_card_purchase',
    issuedByOrderId: meta.orderId,
    recipientEmailHash: meta.recipientEmailHash,
  })

  return { cardId: issued.id, code: issued.code }
}
