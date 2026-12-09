import type { PayloadRequest } from 'payload'

import { applyGatewayEvent } from '@/lib/booking/bookingService'
import { fulfillGiftCardPurchase, readGiftCardPurchaseMetadata } from '@/lib/giftCards/purchase'
import { fulfillPackagePurchase, readPackageMetadata } from '@/lib/memberships/packageFulfillment'
import { canonicalPaymentIntentId } from '@/lib/payments/paymentIntent'

/**
 * Stripe webhook handlers (spec 003 US2, research D2): registered through the
 * ecommerce plugin adapter's `webhooks` prop — signature verification (400 on
 * tamper) and 200-JSON come from the plugin; this module contributes only the
 * event routing. Any throw inside a handler escapes the plugin endpoint as a
 * 5xx so Stripe retries; the InboxEvent dedupe lives INSIDE the processing
 * transaction, so retries reprocess atomically (never a silent loss, NFR-303).
 */

interface WebhookEventArgs {
  /** Structural view of Stripe.Event — assignable from the SDK type without coupling. */
  event: { id: string; type: string; data: { object: unknown } }
  req: PayloadRequest
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

async function rejectMissingPaymentIntent(args: WebhookEventArgs, eventId: string): Promise<never> {
  const message = 'STRIPE_PAYMENT_INTENT_MISSING'
  args.req.payload.logger.error({ message, eventId, eventType: args.event.type })
  await args.req.payload.create({
    collection: 'audit-events',
    data: {
      action: 'payment.alert',
      actorId: 'SYSTEM',
      aggregateType: 'STRIPE',
      aggregateId: eventId,
      metadataJson: { reason: message, eventType: args.event.type },
    },
    overrideAccess: true,
  })
  throw new Error(message)
}

async function handleEvent({ event, req }: WebhookEventArgs): Promise<void> {
  const eventId = event.id?.trim()
  if (!eventId) throw new Error('STRIPE_EVENT_ID_MISSING')
  const admittedAt = new Date()
  const obj = (event.data?.object ?? {}) as Record<string, unknown>
  switch (event.type) {
    case 'payment_intent.succeeded': {
      const pi = canonicalPaymentIntentId(obj.id)
      if (!pi) return rejectMissingPaymentIntent({ event, req }, eventId)
      // 016 package dispatch (fix AG-F1): a purchase WITHOUT a slot reservation
      // must never fall through to the booking join (it would land in
      // payment_events as UNMATCHED with money collected and no credits).
      const pkgMeta = readPackageMetadata(obj)
      if (pkgMeta) {
        await fulfillPackagePurchase(
          req.payload,
          { planVersionId: Number(pkgMeta.planVersionId), clientId: Number(pkgMeta.clientId) },
          pi,
          { eventId },
        )
        return
      }
      await applyGatewayEvent(req.payload, {
        provider: 'STRIPE',
        eventId,
        providerRef: pi,
        eventType: 'payment_intent.succeeded',
        amountMinor: typeof obj.amount === 'number' ? obj.amount : undefined,
        currency: typeof obj.currency === 'string' ? obj.currency : undefined,
        stripeCustomerId: typeof obj.customer === 'string' ? obj.customer : null,
        admittedAt,
      })
      return
    }
    case 'payment_intent.payment_failed': {
      const pi = canonicalPaymentIntentId(obj.id)
      if (!pi) return rejectMissingPaymentIntent({ event, req }, eventId)
      await applyGatewayEvent(req.payload, {
        provider: 'STRIPE',
        eventId,
        providerRef: pi,
        eventType: 'payment_intent.payment_failed',
        admittedAt,
      })
      return
    }
    case 'charge.refunded': {
      const pi = canonicalPaymentIntentId(obj.payment_intent)
      if (!pi) return rejectMissingPaymentIntent({ event, req }, eventId)
      await applyGatewayEvent(req.payload, {
        provider: 'STRIPE',
        eventId,
        providerRef: pi,
        eventType: 'charge.refunded',
        // 008 T810 (SEC-A-15): cumulative refunded amount for partial-refund detection.
        amountRefundedMinor: typeof obj.amount_refunded === 'number' ? obj.amount_refunded : undefined,
        chargeAmountMinor: typeof obj.amount === 'number' ? obj.amount : undefined,
        providerStatus: typeof obj.status === 'string' ? obj.status : undefined,
        currency: typeof obj.currency === 'string' ? obj.currency : undefined,
        admittedAt,
      })
      return
    }
    case 'checkout.session.completed': {
      // 016 package dispatch rides the session metadata too (Checkout mode=
      // payment keeps it on the session object).
      const sessionPkgMeta = readPackageMetadata(obj)
      if (sessionPkgMeta && obj.payment_status === 'paid') {
        const pi = canonicalPaymentIntentId(obj.payment_intent)
        if (!pi) return rejectMissingPaymentIntent({ event, req }, eventId)
        await fulfillPackagePurchase(
          req.payload,
          { planVersionId: Number(sessionPkgMeta.planVersionId), clientId: Number(sessionPkgMeta.clientId) },
          pi,
          { eventId },
        )
        return
      }
      const gcMeta = readGiftCardPurchaseMetadata(obj)
      if (gcMeta && obj.payment_status === 'paid') {
        const pi = canonicalPaymentIntentId(obj.payment_intent) ?? String(obj.id ?? eventId)
        await fulfillGiftCardPurchase(req.payload, gcMeta, pi)
        return
      }
      // Template parity: route a paid session to the same fulfillment path.
      if (obj.payment_status === 'paid') {
        const pi = canonicalPaymentIntentId(obj.payment_intent)
        if (!pi) return rejectMissingPaymentIntent({ event, req }, eventId)
        await applyGatewayEvent(req.payload, {
          provider: 'STRIPE',
          eventId,
          providerRef: pi,
          eventType: 'payment_intent.succeeded',
          amountMinor: typeof obj.amount_total === 'number' ? obj.amount_total : undefined,
          currency: typeof obj.currency === 'string' ? obj.currency : undefined,
          stripeCustomerId: typeof obj.customer === 'string' ? obj.customer : null,
          admittedAt,
        })
      }
      return
    }
    default:
      // Unknown event types ACK 200 no-op (ACK matrix) — nothing to do.
      return
  }
}

/** Wrapped so unexpected handler errors log with context before escaping as 5xx. */
export const stripeWebhookHandlers = {
  'payment_intent.succeeded': async (args: WebhookEventArgs) => {
    try {
      await handleEvent(args)
    } catch (err) {
      args.req.payload.logger.error({ err, message: `webhook ${args.event.type} failed: ${errorMessage(err)}` })
      throw err
    }
  },
  'payment_intent.payment_failed': async (args: WebhookEventArgs) => {
    try {
      await handleEvent(args)
    } catch (err) {
      args.req.payload.logger.error({ err, message: `webhook ${args.event.type} failed: ${errorMessage(err)}` })
      throw err
    }
  },
  'charge.refunded': async (args: WebhookEventArgs) => {
    try {
      await handleEvent(args)
    } catch (err) {
      args.req.payload.logger.error({ err, message: `webhook ${args.event.type} failed: ${errorMessage(err)}` })
      throw err
    }
  },
  'checkout.session.completed': async (args: WebhookEventArgs) => {
    try {
      await handleEvent(args)
    } catch (err) {
      args.req.payload.logger.error({ err, message: `webhook ${args.event.type} failed: ${errorMessage(err)}` })
      throw err
    }
  },
} as const
