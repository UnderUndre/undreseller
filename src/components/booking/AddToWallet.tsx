'use client'

import { useState } from 'react'

export function AddToWallet({
  reservationId,
  accessToken,
}: {
  reservationId: string
  accessToken: string
}) {
  const [googleUrl, setGoogleUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const appleHref = `/api/wallet/apple/latest?reservationId=${encodeURIComponent(reservationId)}&accessToken=${encodeURIComponent(accessToken)}`

  async function openGoogleWallet() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(
        `/api/wallet/google/latest?reservationId=${encodeURIComponent(reservationId)}&accessToken=${encodeURIComponent(accessToken)}`,
        { cache: 'no-store' },
      )
      const json = (await res.json()) as { saveUrl?: string; error?: string }
      if (res.ok && json.saveUrl) {
        setGoogleUrl(json.saveUrl)
      } else {
        setError(json.error ?? 'Could not prepare Google Wallet pass.')
      }
    } catch {
      setError('Network error.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-6 space-y-2" data-testid="add-to-wallet">
      <p className="text-sm font-medium text-neutral-800">Save your appointment pass</p>
      <div className="flex flex-wrap gap-3">
        <a
          href={appleHref}
          className="inline-flex min-h-11 items-center rounded bg-black px-4 py-2 text-sm font-medium text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
          data-testid="apple-wallet-link"
        >
          Add to Apple Wallet
        </a>
        {googleUrl ? (
          <a
            href={googleUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded border border-neutral-800 px-4 py-2 text-sm font-medium text-neutral-900 hover:bg-neutral-50"
            data-testid="google-wallet-save-link"
          >
            Open Google Wallet pass
          </a>
        ) : (
          <button
            type="button"
            onClick={openGoogleWallet}
            disabled={busy}
            className="min-h-11 rounded border border-neutral-800 px-4 py-2 text-sm font-medium text-neutral-900 hover:bg-neutral-50 disabled:opacity-50"
            data-testid="google-wallet-button"
          >
            {busy ? 'Preparing…' : 'Add to Google Wallet'}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}
