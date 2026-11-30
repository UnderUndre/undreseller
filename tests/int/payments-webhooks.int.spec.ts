import type { PayloadRequest } from 'payload'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fulfillPackagePurchase } from '@/lib/memberships/packageFulfillment'
import { canonicalPaymentIntentId } from '@/lib/payments/paymentIntent'
import { stripeWebhookHandlers } from '@/lib/payments/webhookHandlers'

vi.mock('@/lib/memberships/packageFulfillment', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/memberships/packageFulfillment')>()
  return {
    ...actual,
    fulfillPackagePurchase: vi.fn(async () => ({ granted: 4, duplicate: false })),
  }
})

function request(payload: unknown): PayloadRequest {
  return { payload } as PayloadRequest
}

describe('T016 Stripe webhook canonicalization', () => {
  beforeEach(() => {
    vi.mocked(fulfillPackagePurchase).mockClear()
  })

  it('accepts string and expanded object PaymentIntent ids only', () => {
    expect(canonicalPaymentIntentId(' pi_123 ')).toBe('pi_123')
    expect(canonicalPaymentIntentId({ id: 'pi_456' })).toBe('pi_456')
    expect(canonicalPaymentIntentId({ id: '' })).toBeNull()
    expect(canonicalPaymentIntentId({ session: 'cs_123' })).toBeNull()
    expect(canonicalPaymentIntentId(null)).toBeNull()
  })

  it('fails closed and alerts when a paid package has no canonical PI', async () => {
    const payload = {
      logger: { error: vi.fn() },
      create: vi.fn(async () => ({})),
    }
    const event = {
      id: 'evt_missing_pi',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_session_only',
          payment_status: 'paid',
          metadata: { membership_purchase: 'package', planVersionId: '1', clientId: '2' },
        },
      },
    }

    await expect(
      stripeWebhookHandlers['checkout.session.completed']({ event, req: request(payload) }),
    ).rejects.toThrow('STRIPE_PAYMENT_INTENT_MISSING')
    expect(fulfillPackagePurchase).not.toHaveBeenCalled()
    expect(payload.create).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'audit-events',
        data: expect.objectContaining({ action: 'payment.alert', aggregateId: 'evt_missing_pi' }),
      }),
    )
  })

  it('uses the expanded PaymentIntent id instead of the Checkout session id', async () => {
    const payload = { logger: { error: vi.fn() }, create: vi.fn() }
    const event = {
      id: 'evt_object_pi',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_session_only',
          payment_intent: { id: 'pi_canonical' },
          payment_status: 'paid',
          metadata: { membership_purchase: 'package', planVersionId: '1', clientId: '2' },
        },
      },
    }

    await stripeWebhookHandlers['checkout.session.completed']({ event, req: request(payload) })
    expect(fulfillPackagePurchase).toHaveBeenCalledWith(
      payload,
      { planVersionId: 1, clientId: 2 },
      'pi_canonical',
      { eventId: 'evt_object_pi' },
    )
  })
})
