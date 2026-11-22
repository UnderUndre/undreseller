'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'

/**
 * Client account surface (spec 016 FR-1609, minimal Wave 1 slice): own balance,
 * next expiry and the ledger tail — ownership-scoped by the session cookie; no
 * id parameter exists to guess (IDOR guard, STRIDE).
 */
interface MeResponse {
  memberships: Array<{ id: number; status: string; kind: string; grantSource: string; planTitle: string | null; priceMinor: number | null; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean }>
  balance: { available: number; nextExpiry: { units: number; at: string } | null }
  ledger: Array<{ type: string; amount: number; sourceRef: string; reason: string; expiresAt: string | null; createdAt: string }>
  error?: string
}

export default function MembershipsAccountPage() {
  const [data, setData] = useState<MeResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/memberships/me')
      .then(async (res) => {
        const json = (await res.json()) as MeResponse
        if (!res.ok) setError(json.error ?? `HTTP ${res.status}`)
        else setData(json)
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  return (
    <main style={{ maxWidth: 720, margin: '0 auto', padding: 24 }}>
      <h1>Мои визиты</h1>
      {error ? (
        <p>
          {error === 'UNAUTHENTICATED' ? 'Нужен вход в аккаунт.' : `Ошибка: ${error}`} ·{' '}
          <Link href="/login">Войти</Link>
        </p>
      ) : !data ? (
        <p>Загрузка…</p>
      ) : (
        <>
          <div style={{ border: '1px solid #ccc', borderRadius: 8, padding: 16, marginBottom: 16 }}>
            <strong>Баланс: {data.balance.available} визит(ов)</strong>
            {data.balance.nextExpiry ? (
              <div style={{ color: '#555' }}>
                {data.balance.nextExpiry.units} сгорят {new Date(data.balance.nextExpiry.at).toLocaleDateString()}
              </div>
            ) : null}
          </div>
          <h2>Членства</h2>
          {data.memberships.length === 0 ? (
            <p>Пока нет. <Link href="/memberships">Смотреть планы</Link></p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 8 }}>
              {data.memberships.map((m) => (
                <li key={m.id} style={{ border: '1px solid #ccc', borderRadius: 8, padding: 12 }}>
                  {m.planTitle ?? 'План'} · {m.status} · {m.kind === 'visits' ? 'визиты' : 'скидка'}
                </li>
              ))}
            </ul>
          )}
          <h2>История</h2>
          <ul style={{ listStyle: 'none', padding: 0, fontSize: 14 }}>
            {data.ledger.map((l, i) => (
              <li key={i}>
                {l.createdAt.slice(0, 10)} · {l.type} {l.amount > 0 ? `+${l.amount}` : l.amount} · {l.reason}
              </li>
            ))}
          </ul>
          <p style={{ marginTop: 24 }}>
            <Link href="/memberships">← Планы</Link>
          </p>
        </>
      )}
    </main>
  )
}
