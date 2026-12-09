'use client'

import React, { useState } from 'react'

export function GiftCardCheckout({ enabled, isRu = false }: { enabled: boolean; isRu?: boolean }) {
  const [amountUsd, setAmountUsd] = useState('50')
  const [recipientEmail, setRecipientEmail] = useState('')
  const [redeemCode, setRedeemCode] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const handlePurchase = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const amountMinor = Math.round(Number(amountUsd) * 100)
      const res = await fetch('/api/gift-cards/purchase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountMinor,
          currency: 'USD',
          recipientEmail: recipientEmail.trim() || undefined,
        }),
      })
      const data = (await res.json()) as { checkoutUrl?: string; error?: string }
      if (!res.ok) {
        setError(data.error ?? 'Purchase unavailable')
        return
      }
      if (data.checkoutUrl) {
        window.location.href = data.checkoutUrl
      }
    } catch {
      setError('Network error')
    } finally {
      setBusy(false)
    }
  }

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const res = await fetch('/api/gift-cards/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: redeemCode.trim() }),
      })
      const data = (await res.json()) as { balanceMinor?: number; currency?: string; error?: string }
      if (!res.ok) {
        setError(data.error ?? 'Invalid gift card code')
        return
      }
      setRedeemCode('')
      setMessage(
        isRu
          ? `Карта активирована! Баланс: ${((data.balanceMinor ?? 0) / 100).toFixed(2)} ${data.currency ?? 'USD'}`
          : `Gift card claimed! Balance: ${((data.balanceMinor ?? 0) / 100).toFixed(2)} ${data.currency ?? 'USD'}`,
      )
    } catch {
      setError('Network error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleRedeem} className="space-y-3 rounded-lg border border-border p-4">
        <h3 className="text-base font-semibold">
          {isRu ? 'Активировать подарочную карту' : 'Redeem a gift card'}
        </h3>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={redeemCode}
            onChange={(e) => setRedeemCode(e.target.value)}
            placeholder="GC-..."
            aria-label={isRu ? 'Код подарочной карты' : 'Gift card code'}
            className="min-h-11 flex-1 rounded border border-neutral-300 px-3 py-2 text-sm"
            required
          />
          <button
            type="submit"
            disabled={busy || !redeemCode.trim()}
            className="min-h-11 rounded bg-primary px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {isRu ? 'Активировать' : 'Claim card'}
          </button>
        </div>
      </form>

      {enabled ? (
        <form onSubmit={handlePurchase} className="space-y-3 rounded-lg border border-border p-4">
          <h3 className="text-base font-semibold">
            {isRu ? 'Купить подарочную карту' : 'Purchase a gift card'}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span>{isRu ? 'Сумма (USD)' : 'Amount (USD)'}</span>
              <input
                type="number"
                min="5"
                max="1000"
                step="1"
                value={amountUsd}
                onChange={(e) => setAmountUsd(e.target.value)}
                className="min-h-11 rounded border border-neutral-300 px-3 py-2"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span>{isRu ? 'Email получателя (необязательно)' : 'Recipient email (optional)'}</span>
              <input
                type="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                className="min-h-11 rounded border border-neutral-300 px-3 py-2"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="min-h-11 rounded bg-primary px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {isRu ? 'Перейти к оплате' : 'Continue to payment'}
          </button>
        </form>
      ) : null}

      {message ? (
        <p role="status" className="text-sm text-emerald-700">
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  )
}
