'use client'

import { useEffect, useState } from 'react'

import { GiftCardCheckout } from '@/components/giftcards/GiftCardCheckout'

interface ReferralPayload {
  code: string
  status: string
  expiresAt: string | null
  stats: {
    pairedCount: number
    vestedCount: number
    perUserCap: number
    rewardKind: 'visit' | 'money'
    rewardAmount: number
  }
}

export function ReferralPanel({ giftCardPurchaseEnabled }: { giftCardPurchaseEnabled: boolean }) {
  const [data, setData] = useState<ReferralPayload | null>(null)
  const [copied, setCopied] = useState(false)
  const [friendCode, setFriendCode] = useState('')
  const [redeemMsg, setRedeemMsg] = useState<string | null>(null)
  const [giftCode, setGiftCode] = useState('')
  const [giftMsg, setGiftMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void fetch('/api/referral/code', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: ReferralPayload | null) => {
        if (json?.code) setData(json)
      })
      .catch(() => {})
  }, [])

  async function copyCode() {
    if (!data?.code) return
    try {
      await navigator.clipboard.writeText(data.code)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      setCopied(false)
    }
  }

  async function submitFriendCode(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setRedeemMsg(null)
    try {
      const res = await fetch('/api/referral/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: friendCode.trim() }),
      })
      const json = (await res.json()) as { status?: string; error?: string; message?: string }
      if (res.ok) {
        setRedeemMsg('Referral code paired! Your reward unlocks after your first completed visit.')
        setFriendCode('')
      } else {
        setRedeemMsg(json.message ?? json.error ?? 'Could not redeem code.')
      }
    } catch {
      setRedeemMsg('Network error.')
    } finally {
      setBusy(false)
    }
  }

  async function submitGiftCode(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setGiftMsg(null)
    try {
      const res = await fetch('/api/gift-cards/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: giftCode.trim() }),
      })
      const json = (await res.json()) as {
        balanceMinor?: number
        currency?: string
        error?: string
        message?: string
      }
      if (res.ok && typeof json.balanceMinor === 'number') {
        setGiftMsg(
          `Gift card claimed! Available balance: ${(json.balanceMinor / 100).toFixed(2)} ${json.currency ?? 'USD'}.`,
        )
        setGiftCode('')
      } else {
        setGiftMsg(json.message ?? json.error ?? 'Could not claim gift card.')
      }
    } catch {
      setGiftMsg('Network error.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-8" data-testid="referral-panel">
      <section className="rounded-lg border p-6 space-y-4">
        <h2 className="text-xl font-semibold">Invite friends & earn rewards</h2>
        <p className="text-sm text-neutral-600">
          Share your personal code. Once your friend completes their first paid visit, both of you receive a reward.
        </p>

        {data ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <code
                className="rounded border bg-neutral-50 px-3 py-2 font-mono text-base font-semibold"
                data-testid="referral-code-value"
              >
                {data.code}
              </code>
              <button
                type="button"
                onClick={copyCode}
                className="min-h-11 rounded bg-black px-4 py-2 text-sm font-medium text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
              >
                {copied ? 'Copied' : 'Copy code'}
              </button>
            </div>
            <p className="text-xs text-neutral-600">
              Paired: <strong>{data.stats.pairedCount}</strong> · Vested:{' '}
              <strong>{data.stats.vestedCount}</strong> / {data.stats.perUserCap}
            </p>
          </div>
        ) : (
          <p className="text-sm text-neutral-500">Loading your referral code…</p>
        )}

        <form onSubmit={submitFriendCode} className="pt-2 space-y-2 max-w-md">
          <label htmlFor="friend-referral-code" className="block text-sm font-medium">
            Have a friend&apos;s referral code?
          </label>
          <div className="flex gap-2">
            <input
              id="friend-referral-code"
              type="text"
              value={friendCode}
              onChange={(e) => setFriendCode(e.target.value)}
              placeholder="REF-XXXX"
              className="min-h-11 flex-1 rounded border px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={busy || !friendCode.trim()}
              className="min-h-11 rounded border px-4 py-2 text-sm font-medium hover:bg-neutral-50 disabled:opacity-50"
            >
              Apply
            </button>
          </div>
          {redeemMsg && (
            <p role="status" className="text-sm text-neutral-700">
              {redeemMsg}
            </p>
          )}
        </form>
      </section>

      <section className="rounded-lg border p-6 space-y-4">
        <h2 className="text-xl font-semibold">Claim a gift card</h2>
        <form onSubmit={submitGiftCode} className="space-y-2 max-w-md">
          <label htmlFor="gift-card-code" className="block text-sm font-medium">
            Gift card code
          </label>
          <div className="flex gap-2">
            <input
              id="gift-card-code"
              type="text"
              value={giftCode}
              onChange={(e) => setGiftCode(e.target.value)}
              placeholder="GC-XXXX"
              className="min-h-11 flex-1 rounded border px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={busy || !giftCode.trim()}
              className="min-h-11 rounded bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              Claim
            </button>
          </div>
          {giftMsg && (
            <p role="status" className="text-sm text-neutral-700">
              {giftMsg}
            </p>
          )}
        </form>
      </section>

      {giftCardPurchaseEnabled ? (
        <section>
          <GiftCardCheckout enabled={giftCardPurchaseEnabled} />
        </section>
      ) : null}
    </div>
  )
}
