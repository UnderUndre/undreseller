'use client'

import { FormEvent, useState } from 'react'
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js'
import { loadStripe } from '@stripe/stripe-js'
import { useTranslations } from 'next-intl'

import { ExpressCheckout } from '@/components/booking/ExpressCheckout'

interface DepositPaymentProps {
  clientSecret: string
  bookingId: string | number
  depositAmount: number
  totalPrice?: number
  publishableKey?: string
  taxNotice?: string | null
  isEmbedded?: boolean
}

function DepositForm({
  depositAmount,
  totalPrice,
  taxNotice,
  isEmbedded,
}: {
  depositAmount: number
  totalPrice?: number
  taxNotice?: string | null
  isEmbedded?: boolean
}) {
  const stripe = useStripe()
  const elements = useElements()
  const t = useTranslations('confirmation.deposit')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [paid, setPaid] = useState(false)
  const [expressAvailable, setExpressAvailable] = useState<boolean | null>(null)

  const remaining =
    typeof totalPrice === 'number' && totalPrice > depositAmount
      ? (totalPrice - depositAmount).toFixed(2)
      : null

  const markPaid = () => {
    setPaid(true)
    setTimeout(() => {
      window.location.reload()
    }, 1500)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!stripe || !elements) return

    setSubmitting(true)
    setError(null)

    try {
      const { error: stripeError, paymentIntent } = await stripe.confirmPayment({
        elements,
        redirect: 'if_required',
      })

      if (stripeError) {
        setError(stripeError.message ?? t('paymentFailed'))
      } else if (
        paymentIntent &&
        (paymentIntent.status === 'succeeded' || paymentIntent.status === 'processing')
      ) {
        markPaid()
      }
    } catch {
      setError(t('networkError'))
    } finally {
      setSubmitting(false)
    }
  }

  if (paid) {
    return (
      <div
        className="rounded-lg border border-primary/20 bg-primary/5 p-6 text-center"
        data-testid="deposit-success"
      >
        <p className="text-lg font-semibold text-primary">{t('depositReceived')}</p>
        <p className="mt-1 text-sm text-muted-foreground">{t('refreshing')}</p>
      </div>
    )
  }

  const openInNewTabUrl =
    isEmbedded && typeof window !== 'undefined' ? window.location.href : null

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-4 rounded-lg border border-border p-6"
      data-testid="deposit-payment-form"
    >
      <div data-testid="checkout-total-summary">
        <h2 className="text-xl font-bold">{t('title')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('depositNotice', { amount: `$${depositAmount.toFixed(2)}` })}
          {remaining && ` ${t('remainingNotice', { remaining: `$${remaining}` })}`}
        </p>
        {typeof totalPrice === 'number' && totalPrice > 0 ? (
          <p className="mt-1 text-sm font-medium">
            Total due now: ${depositAmount.toFixed(2)} (service total: ${totalPrice.toFixed(2)}, tax included)
          </p>
        ) : null}
      </div>

      {/* Express Checkout (Apple Pay, Google Pay, Link, LPMs, Klarna) at top */}
      <ExpressCheckout
        onSuccess={markPaid}
        onError={(msg) => setError(msg)}
        onAvailabilityChange={(avail) => setExpressAvailable(avail)}
        taxNotice={taxNotice}
        openInNewTabUrl={openInNewTabUrl}
      />

      {expressAvailable ? (
        <div className="relative my-1 flex items-center justify-center">
          <span className="h-px flex-1 bg-border" />
          <span className="px-3 text-xs uppercase tracking-wider text-muted-foreground">or card</span>
          <span className="h-px flex-1 bg-border" />
        </div>
      ) : null}

      <div className="my-1" data-testid="payment-element-fallback">
        <PaymentElement />
      </div>

      {error && (
        <p role="alert" className="text-sm text-error">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={!stripe || !elements || submitting}
        data-testid="deposit-pay-button"
        className="min-h-11 rounded bg-primary px-4 py-3 font-medium text-white transition-opacity focus:outline-2 focus:outline-offset-2 focus:outline-primary disabled:opacity-50"
      >
        {submitting ? t('processing') : t('payDeposit', { amount: `$${depositAmount.toFixed(2)}` })}
      </button>
    </form>
  )
}

export function DepositPayment({
  clientSecret,
  depositAmount,
  totalPrice,
  publishableKey,
  taxNotice,
  isEmbedded,
}: DepositPaymentProps) {
  const t = useTranslations('confirmation.deposit')
  const isFakeSecret = clientSecret.startsWith('pi_e2e_')
  const apiKey = publishableKey || process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || ''
  const [stripePromise] = useState(() => (!isFakeSecret && apiKey ? loadStripe(apiKey) : null))

  const remaining =
    typeof totalPrice === 'number' && totalPrice > depositAmount
      ? (totalPrice - depositAmount).toFixed(2)
      : null

  if (isFakeSecret) {
    return (
      <div className="my-6 max-w-lg" data-testid="deposit-payment-section">
        <form
          className="flex flex-col gap-4 rounded-lg border border-border p-6"
          data-testid="deposit-payment-form"
        >
          <div data-testid="checkout-total-summary">
            <h2 className="text-xl font-bold">{t('title')}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('depositNotice', { amount: `$${depositAmount}` })}
              {remaining && ` ${t('remainingNotice', { remaining: `$${remaining}` })}`}
            </p>
          </div>
          {taxNotice ? (
            <p data-testid="tax-inclusive-notice" className="text-xs text-neutral-500">
              {taxNotice}
            </p>
          ) : null}
          <button
            type="button"
            disabled
            data-testid="deposit-pay-button"
            className="min-h-11 rounded bg-primary px-4 py-3 font-medium text-white transition-opacity focus:outline-2 focus:outline-offset-2 focus:outline-primary disabled:opacity-50"
          >
            {t('payDeposit', { amount: `$${depositAmount}` })}
          </button>
        </form>
      </div>
    )
  }

  if (!apiKey || !stripePromise) {
    return null
  }

  return (
    <div className="my-6 max-w-lg" data-testid="deposit-payment-section">
      <Elements stripe={stripePromise} options={{ clientSecret }}>
        <DepositForm
          depositAmount={depositAmount}
          totalPrice={totalPrice}
          taxNotice={taxNotice}
          isEmbedded={isEmbedded}
        />
      </Elements>
    </div>
  )
}
