'use client'

import { useState } from 'react'

/**
 * Client confirmation form (spec 003 US4, review F4): the POST — the only
 * token-consuming action — happens strictly after an explicit user click, so
 * email prefetch scanners that hit the GET page can never burn the token.
 */
export function ConfirmCancelForm({ bookingId, token }: { bookingId: string; token: string }) {
  const [step, setStep] = useState<'intercept' | 'confirm'>('intercept')
  const [state, setState] = useState<'idle' | 'working' | 'rescheduling' | 'cancelled' | 'error'>('idle')
  const [message, setMessage] = useState('')

  async function startReschedule() {
    setState('rescheduling')
    setMessage('')
    try {
      const res = await fetch(`/api/booking/${bookingId}/reschedule-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cancelToken: token }),
      })
      const data = (await res.json()) as { rescheduleToken?: string; error?: string }
      if (res.ok && data.rescheduleToken) {
        window.location.href = `/booking/reschedule?bookingId=${encodeURIComponent(bookingId)}&token=${encodeURIComponent(data.rescheduleToken)}`
        return
      }
      setState('error')
      setMessage(
        data.error === 'TOKEN_ALREADY_CONSUMED'
          ? 'This cancellation link has already been used.'
          : 'Rescheduling is unavailable for this booking. You can still cancel below.',
      )
    } catch {
      setState('error')
      setMessage('Network error, try again.')
    }
  }

  async function submit() {
    setState('working')
    try {
      const res = await fetch(`/api/booking/${bookingId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cancelToken: token }),
      })
      const data = (await res.json()) as { status?: string; refund?: string; error?: string }
      if (res.ok && data.status === 'cancelled') {
        setState('cancelled')
        setMessage(
          data.refund === 'auto-refunded'
            ? 'Booking cancelled. Your refund is on its way.'
            : data.refund === 'refund_requested'
              ? 'Booking cancelled. A refund request was sent to the staff (24h SLA).'
              : 'Booking cancelled.',
        )
      } else {
        setState('error')
        setMessage(data.error === 'TOKEN_ALREADY_CONSUMED' ? 'Already cancelled.' : `Failed: ${data.error ?? res.status}`)
      }
    } catch {
      setState('error')
      setMessage('Network error, try again.')
    }
  }

  if (state === 'cancelled') return <p role="status" data-testid="cancel-status">{message}</p>

  if (step === 'intercept') {
    return (
      <div className="space-y-4" data-testid="cancel-intercept">
        <p className="text-base">
          Need a different time? You can reschedule your appointment instead of cancelling.
        </p>
        {state === 'error' && (
          <p role="alert" className="text-sm text-red-700" data-testid="cancel-error">
            {message}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={startReschedule}
            disabled={state === 'rescheduling'}
            data-testid="intercept-reschedule-button"
            className="min-h-11 rounded bg-black px-5 py-2.5 text-sm font-medium text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50"
          >
            {state === 'rescheduling' ? 'Opening reschedule…' : 'Reschedule instead'}
          </button>
          <button
            type="button"
            onClick={() => {
              setStep('confirm')
              setState('idle')
              setMessage('')
            }}
            data-testid="intercept-cancel-anyway-button"
            className="min-h-11 rounded border border-neutral-400 px-5 py-2.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
          >
            Cancel anyway
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4" data-testid="cancel-confirm">
      <p>Do you really want to cancel this booking?</p>
      {state === 'error' && <p role="alert" className="text-sm text-red-700" data-testid="cancel-error">{message}</p>}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={submit}
          disabled={state === 'working'}
          data-testid="cancel-confirm-button"
          className="min-h-11 rounded bg-red-700 px-5 py-2.5 text-sm font-medium text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50"
        >
          {state === 'working' ? 'Cancelling…' : 'Confirm cancellation'}
        </button>
        <button
          type="button"
          onClick={() => setStep('intercept')}
          disabled={state === 'working'}
          className="min-h-11 rounded border border-neutral-400 px-5 py-2.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
        >
          Back
        </button>
      </div>
    </div>
  )
}
