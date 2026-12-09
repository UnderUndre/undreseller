'use client'

import React, { useState } from 'react'
import { ExpressCheckoutElement, useElements, useStripe } from '@stripe/react-stripe-js'
import type { StripeExpressCheckoutElementConfirmEvent } from '@stripe/stripe-js'

export interface ExpressCheckoutProps {
  onSuccess: () => void
  onError: (message: string) => void
  onAvailabilityChange?: (available: boolean) => void
  taxNotice?: string | null
  openInNewTabUrl?: string | null
}

/**
 * Stripe Express Checkout Element (spec 018 FR-018-01, FR-018-14, T007/T028).
 * Renders Apple Pay, Google Pay, Link, Klarna and LPMs at the top of checkout.
 * Falls back cleanly to PaymentElement when `available` reports false.
 */
export function ExpressCheckout({
  onSuccess,
  onError,
  onAvailabilityChange,
  taxNotice,
  openInNewTabUrl,
}: ExpressCheckoutProps) {
  const stripe = useStripe()
  const elements = useElements()
  const [available, setAvailable] = useState<boolean | null>(null)
  const [processing, setProcessing] = useState(false)

  const handleConfirm = async (_event: StripeExpressCheckoutElementConfirmEvent) => {
    if (!stripe || !elements || processing) return
    setProcessing(true)
    try {
      const { error, paymentIntent } = await stripe.confirmPayment({
        elements,
        redirect: 'if_required',
      })
      if (error) {
        onError(error.message ?? 'Express checkout failed')
      } else if (
        paymentIntent &&
        (paymentIntent.status === 'succeeded' || paymentIntent.status === 'processing')
      ) {
        onSuccess()
      }
    } catch {
      onError('Network error during express checkout')
    } finally {
      setProcessing(false)
    }
  }

  return (
    <div data-testid="express-checkout-wrapper" className="flex flex-col gap-2">
      {available !== false ? (
        <div className="min-h-11" data-testid="express-checkout-element">
          <ExpressCheckoutElement
            onReady={({ availablePaymentMethods }) => {
              const hasWallet = Boolean(
                availablePaymentMethods &&
                  Object.values(availablePaymentMethods).some(Boolean),
              )
              setAvailable(hasWallet)
              onAvailabilityChange?.(hasWallet)
            }}
            onConfirm={(evt) => void handleConfirm(evt)}
            options={{
              buttonHeight: 44,
              paymentMethods: {
                applePay: 'auto',
                googlePay: 'auto',
                link: 'auto',
              },
            }}
          />
        </div>
      ) : null}

      {taxNotice ? (
        <p data-testid="tax-inclusive-notice" className="text-xs text-neutral-500">
          {taxNotice}
        </p>
      ) : null}

      {openInNewTabUrl ? (
        <a
          href={openInNewTabUrl}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="embed-open-new-tab"
          className="inline-flex min-h-7 items-center text-xs text-primary underline focus:outline-2 focus:outline-offset-2 focus:outline-primary"
        >
          Open checkout in a new tab (if Apple Pay is unavailable in an embedded frame)
        </a>
      ) : null}
    </div>
  )
}
