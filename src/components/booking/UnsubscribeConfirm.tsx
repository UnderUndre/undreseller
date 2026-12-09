'use client'

import React, { useState } from 'react'

export function UnsubscribeConfirm({ token, isRu }: { token: string; isRu: boolean }) {
  const [status, setStatus] = useState<'idle' | 'submitting' | 'done' | 'error'>('idle')

  if (!token) {
    return (
      <p role="alert" className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {isRu ? 'Некорректная ссылка отписки.' : 'Invalid unsubscribe link.'}
      </p>
    )
  }

  const submit = async (channel: 'email' | 'all') => {
    setStatus('submitting')
    try {
      const res = await fetch('/api/consent/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, channel }),
      })
      setStatus(res.ok ? 'done' : 'error')
    } catch {
      setStatus('error')
    }
  }

  if (status === 'done') {
    return (
      <p
        role="status"
        data-testid="unsubscribe-done"
        className="rounded border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
      >
        {isRu
          ? 'Вы успешно отписались от маркетинговых уведомлений.'
          : 'You have been unsubscribed from optional reminders and review requests.'}
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        disabled={status === 'submitting'}
        onClick={() => void submit('email')}
        className="min-h-11 rounded bg-primary px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"
      >
        {isRu ? 'Отписаться от email-уведомлений' : 'Unsubscribe from email reminders'}
      </button>
      <button
        type="button"
        disabled={status === 'submitting'}
        onClick={() => void submit('all')}
        className="min-h-11 rounded border border-neutral-300 px-4 py-2.5 text-sm font-medium disabled:opacity-50"
      >
        {isRu ? 'Отписаться от всех каналов' : 'Unsubscribe from all channels'}
      </button>
      {status === 'error' ? (
        <p role="alert" className="text-sm text-red-600">
          {isRu
            ? 'Не удалось обновить настройки. Проверьте ссылку.'
            : 'Could not update your preferences. Please check the link.'}
        </p>
      ) : null}
    </div>
  )
}
