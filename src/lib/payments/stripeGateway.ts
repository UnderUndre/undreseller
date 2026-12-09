import Stripe from 'stripe'

import { BookingError } from '@/lib/booking/bookingService'

/**
 * Payment gateway seam (spec 003 research D4): the booking/refund services call
 * this interface instead of the Stripe SDK directly, so the money path is
 * integration-testable without network. Production binding is `stripeGateway`
 * (lazy client — a missing key fails at first use, never at boot/build).
 */
export interface GatewayRefund {
  id: string
  paymentIntentId: string
  amount: number
  currency: string
  status: string | null
  metadata: Record<string, string>
}

/** Regions excluded from Stripe Tax (spec 018 FR-018-14). */
export const EXCLUDED_TAX_REGIONS = new Set(['RU', 'EDT'])

export function resolveStripeTaxPolicy(
  regionCode: string | null | undefined,
  configuredTaxRegions: readonly string[] = [],
): {
  automaticTaxEnabled: boolean
  excluded: boolean
  taxInclusiveNotice: string | null
} {
  const code = (regionCode ?? '').trim().toUpperCase()
  if (code && EXCLUDED_TAX_REGIONS.has(code)) {
    return {
      automaticTaxEnabled: false,
      excluded: true,
      taxInclusiveNotice: 'Prices include applicable local taxes (Stripe Tax not active in this region).',
    }
  }
  const normalizedConfigured = new Set(
    configuredTaxRegions.map((r) => r.trim().toUpperCase()).filter((r) => r && !EXCLUDED_TAX_REGIONS.has(r)),
  )
  if (code && normalizedConfigured.has(code)) {
    return {
      automaticTaxEnabled: true,
      excluded: false,
      taxInclusiveNotice: null,
    }
  }
  return {
    automaticTaxEnabled: false,
    excluded: false,
    taxInclusiveNotice: 'Prices are shown tax-inclusive.',
  }
}

export interface PaymentGateway {
  createPaymentIntent(params: {
    amountMinor: number
    currency: string
    bookingId: number
    customerEmail?: string
    customerName?: string
    stripeCustomerId?: string
  }): Promise<{ id: string; clientSecret: string | null; stripeCustomerId?: string | null }>
  createRefund(params: {
    paymentIntentId: string
    idempotencyKey?: string
    orderId?: number
    attemptId?: string
    retryGeneration?: number
    amountMinor?: number
    currency?: string
  }): Promise<{ id: string }>
  listRefunds?(params: {
    paymentIntentId: string
    limit?: number
    startingAfter?: string
  }): Promise<{ data: GatewayRefund[]; hasMore: boolean }>
  createPackageCheckoutSession?(params: {
    planVersionId: number
    clientId: number
    priceMinor: number
    currency: string
    title: string
  }): Promise<{ url: string }>
  createPaymentLink?(params: {
    orderId: number
    kind: 'tip' | 'add_on'
    amountMinor: number
    currency: string
    title: string
    expiresAt: Date
  }): Promise<{ id: string; url: string }>
  createGiftCardCheckoutSession?(params: {
    orderId: number
    amountMinor: number
    currency: string
    buyerEmail?: string
    recipientEmailHash?: string | null
    taxRegions?: string[]
    regionCode?: string
  }): Promise<{ id: string; url: string }>
}

let client: Stripe | null = null

function getStripe(): Stripe {
  if (client) return client
  const key = process.env.STRIPE_SECRET_KEY
  if (!key) {
    throw new BookingError(
      'PAYMENT_INIT_FAILED',
      502,
      'STRIPE_SECRET_KEY is not configured (fail-closed): prepayment unavailable',
    )
  }
  client = new Stripe(key)
  return client
}

const fakeRefunds = new Map<string, GatewayRefund[]>()

const fakeGateway: PaymentGateway = {
  async createPaymentIntent({ bookingId, customerEmail }) {
    return {
      id: `pi_e2e_${bookingId}`,
      clientSecret: `pi_e2e_${bookingId}_secret_e2e`,
      stripeCustomerId: customerEmail ? `cus_e2e_${bookingId}` : null,
    }
  },
  async createRefund({ paymentIntentId, idempotencyKey, orderId, attemptId, retryGeneration, amountMinor, currency }) {
    const metadata: Record<string, string> = {}
    if (orderId !== undefined) metadata.orderId = String(orderId)
    if (attemptId !== undefined) metadata.attemptId = attemptId
    if (retryGeneration !== undefined) metadata.retryGeneration = String(retryGeneration)
    if (idempotencyKey !== undefined) metadata.idempotencyKey = idempotencyKey
    const refund: GatewayRefund = {
      id: `re_e2e_${paymentIntentId}`,
      paymentIntentId,
      amount: amountMinor ?? 0,
      currency: currency ?? 'usd',
      status: 'succeeded',
      metadata,
    }
    fakeRefunds.set(paymentIntentId, [...(fakeRefunds.get(paymentIntentId) ?? []), refund])
    return { id: refund.id }
  },
  async listRefunds({ paymentIntentId, limit = 100, startingAfter }) {
    const all = fakeRefunds.get(paymentIntentId) ?? []
    const start = startingAfter ? all.findIndex((refund) => refund.id === startingAfter) + 1 : 0
    const data = all.slice(start, start + limit)
    return { data, hasMore: start + data.length < all.length }
  },
  async createPackageCheckoutSession({ planVersionId, clientId }) {
    return { url: `/memberships?e2eCheckout=pi_e2e_pkg_${planVersionId}_${clientId}` }
  },
  async createPaymentLink({ orderId, kind }) {
    const id = `plink_e2e_${orderId}_${kind}`
    return { id, url: `https://checkout.stripe.com/c/pay/${id}` }
  },
  async createGiftCardCheckoutSession({ orderId }) {
    const id = `cs_e2e_gc_${orderId}`
    return { id, url: `/account/referral?giftCardCheckout=${id}` }
  },
}

const isFakeGateway = process.env.E2E_GATEWAY === 'fake'
if (isFakeGateway && process.env.NODE_ENV === 'production') {
  throw new Error('E2E_GATEWAY=fake is forbidden in production')
}

async function ensureStripeCustomerForEmail(
  email?: string,
  name?: string,
): Promise<string | undefined> {
  if (!email) return undefined
  const stripe = getStripe()
  const normalized = email.trim().toLowerCase()
  const existing = await stripe.customers.list({ email: normalized, limit: 1 })
  if (existing.data[0]?.id) return existing.data[0].id
  const created = await stripe.customers.create({
    email: normalized,
    ...(name ? { name } : {}),
  })
  return created.id
}

export const stripeGateway: PaymentGateway = isFakeGateway
  ? fakeGateway
  : {
      async createPaymentIntent({ amountMinor, currency, bookingId, customerEmail, customerName, stripeCustomerId }) {
        const customer =
          stripeCustomerId ?? (await ensureStripeCustomerForEmail(customerEmail, customerName).catch(() => undefined))
        const intent = await getStripe().paymentIntents.create({
          amount: amountMinor,
          currency: currency.toLowerCase(),
          ...(customer ? { customer } : {}),
          metadata: { bookingId: String(bookingId) },
          automatic_payment_methods: { enabled: true },
        })
        return {
          id: intent.id,
          clientSecret: intent.client_secret,
          stripeCustomerId: typeof intent.customer === 'string' ? intent.customer : customer ?? null,
        }
      },

      async createRefund({ paymentIntentId, idempotencyKey, orderId, attemptId, retryGeneration }) {
        const metadata: Record<string, string> = {}
        if (orderId !== undefined) metadata.orderId = String(orderId)
        if (attemptId !== undefined) metadata.attemptId = attemptId
        if (retryGeneration !== undefined) metadata.retryGeneration = String(retryGeneration)
        if (idempotencyKey !== undefined) metadata.idempotencyKey = idempotencyKey
        const refund = await getStripe().refunds.create(
          { payment_intent: paymentIntentId, ...(Object.keys(metadata).length > 0 ? { metadata } : {}) },
          idempotencyKey ? { idempotencyKey, timeout: 10_000 } : { timeout: 10_000 },
        )
        return { id: refund.id }
      },

      async listRefunds({ paymentIntentId, limit = 100, startingAfter }) {
        const page = await getStripe().refunds.list({
          payment_intent: paymentIntentId,
          limit,
          ...(startingAfter ? { starting_after: startingAfter } : {}),
        })
        return {
          data: page.data.map((refund) => ({
            id: refund.id,
            paymentIntentId,
            amount: refund.amount,
            currency: refund.currency,
            status: refund.status,
            metadata: (refund.metadata ?? {}) as Record<string, string>,
          })),
          hasMore: page.has_more,
        }
      },

      async createPackageCheckoutSession({ planVersionId, clientId, priceMinor, currency, title }) {
        const origin = process.env.NEXT_PUBLIC_SITE_URL ?? process.env.SERVER_URL ?? 'http://localhost:3000'
        const session = await getStripe().checkout.sessions.create({
          mode: 'payment',
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: currency.toLowerCase(),
                unit_amount: priceMinor,
                product_data: { name: title },
              },
            },
          ],
          metadata: {
            membership_purchase: 'package',
            planVersionId: String(planVersionId),
            clientId: String(clientId),
          },
          success_url: `${origin}/memberships?purchase=success`,
          cancel_url: `${origin}/memberships?purchase=cancelled`,
        })
        return { url: session.url ?? '' }
      },

      async createPaymentLink({ orderId, kind, amountMinor, currency, title, expiresAt }) {
        const origin = process.env.NEXT_PUBLIC_SITE_URL ?? process.env.SERVER_URL ?? 'http://localhost:3000'
        const session = await getStripe().checkout.sessions.create({
          mode: 'payment',
          expires_at: Math.floor(expiresAt.getTime() / 1000),
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: currency.toLowerCase(),
                unit_amount: amountMinor,
                tax_behavior: 'inclusive',
                product_data: { name: title },
              },
            },
          ],
          metadata: {
            staff_payment_link: 'true',
            orderId: String(orderId),
            kind,
          },
          success_url: `${origin}/?paymentLink=success`,
          cancel_url: `${origin}/?paymentLink=cancelled`,
        })
        return { id: session.id, url: session.url ?? '' }
      },

      async createGiftCardCheckoutSession({
        orderId,
        amountMinor,
        currency,
        buyerEmail,
        recipientEmailHash,
        taxRegions,
        regionCode,
      }) {
        const origin = process.env.NEXT_PUBLIC_SITE_URL ?? process.env.SERVER_URL ?? 'http://localhost:3000'
        const tax = resolveStripeTaxPolicy(regionCode, taxRegions)
        const session = await getStripe().checkout.sessions.create({
          mode: 'payment',
          ...(buyerEmail ? { customer_email: buyerEmail } : {}),
          ...(tax.automaticTaxEnabled ? { automatic_tax: { enabled: true } } : {}),
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: currency.toLowerCase(),
                unit_amount: amountMinor,
                tax_behavior: 'inclusive',
                product_data: { name: 'Merchant Gift Card' },
              },
            },
          ],
          metadata: {
            gift_card_purchase: 'true',
            orderId: String(orderId),
            amountMinor: String(amountMinor),
            currency: currency.toUpperCase(),
            ...(recipientEmailHash ? { recipientEmailHash } : {}),
          },
          success_url: `${origin}/account/referral?giftCard=success`,
          cancel_url: `${origin}/account/referral?giftCard=cancelled`,
        })
        return { id: session.id, url: session.url ?? '' }
      },
    }

/**
 * Retrieve client_secret for an existing PaymentIntent on server-rendered pages (spec 012).
 */
export async function retrieveClientSecret(paymentIntentId: string): Promise<string | null> {
  if (isFakeGateway && paymentIntentId.startsWith('pi_e2e_')) {
    return `${paymentIntentId}_secret_e2e`
  }
  try {
    const intent = await getStripe().paymentIntents.retrieve(paymentIntentId)
    return intent.client_secret
  } catch {
    return null
  }
}
