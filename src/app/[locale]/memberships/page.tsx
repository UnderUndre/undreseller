import Link from 'next/link'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

/**
 * Storefront surfaces for 016 (FR-1604/1609, minimal Wave 1 slice): active
 * plans + (if logged in) the client's own balance/ledger. Server-rendered;
 * the client-side balance lives behind the session cookie — we render the
 * plans and link to the client API-driven account section.
 */
export const dynamic = 'force-dynamic'

interface PlanView {
  id: number
  kind: string
  grantSource: string
  title: string
  description: string | null
  versionId: number | null
  priceMinor: number | null
  currency: string | null
  visitsCount: number | null
  discountPercent: number | null
}

export default async function MembershipsPage(): Promise<React.JSX.Element> {
  const payload = await getPayload({ config: configPromise })
  const plans = await payload
    .find({
      collection: 'membership-plans',
      depth: 1,
      limit: 50,
      overrideAccess: true,
      where: { active: { equals: true } },
    })
    .catch(() => ({ docs: [] as Array<Record<string, unknown>> }))

  const views: PlanView[] = (plans.docs as Array<Record<string, unknown>>).map((p) => {
    const v = p.currentVersion as Record<string, unknown> | null
    return {
      id: Number(p.id),
      kind: String(p.kind),
      grantSource: String(p.grantSource),
      title: String(p.title ?? ''),
      description: (p.description as string | null) ?? null,
      versionId: v ? Number(v.id) : null,
      priceMinor: v ? Number(v.priceMinor ?? 0) : null,
      currency: v ? String(v.currency ?? 'USD') : null,
      visitsCount: v ? Number(v.visitsCount ?? 0) : null,
      discountPercent: v && v.discountPercent !== null && v.discountPercent !== undefined ? Number(v.discountPercent) : null,
    }
  })

  return (
    <main style={{ maxWidth: 720, margin: '0 auto', padding: 24 }}>
      <h1>Memberships</h1>
      <p>Постоянным клиентам: пакеты визитов (услуги и товары) и скидки. Оплата через Stripe.</p>
      {views.length === 0 ? (
        <p>Сейчас активных планов нет.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 16 }}>
          {views.map((p) => (
            <li key={p.id} style={{ border: '1px solid #ccc', borderRadius: 8, padding: 16 }}>
              <strong>{p.title}</strong>
              <div>
                {p.kind === 'visits'
                  ? `${p.visitsCount ?? 0} визит(ов) · ${p.grantSource === 'package' ? 'разовый пакет' : 'подписка'}`
                  : `скидка ${p.discountPercent ?? 0}% · подписка`}
              </div>
              {p.description ? <div style={{ color: '#555' }}>{p.description}</div> : null}
              <div style={{ fontWeight: 600, marginTop: 8 }}>
                {((p.priceMinor ?? 0) / 100).toFixed(2)} {p.currency}
              </div>
              {p.grantSource === 'package' && p.versionId ? (
                <form action="/api/memberships/purchase-page" method="get" style={{ marginTop: 8 }}>
                  <a
                    href={`/api/memberships/buy?versionId=${p.versionId}`}
                    style={{
                      display: 'inline-block',
                      background: '#111',
                      color: '#fff',
                      padding: '8px 14px',
                      borderRadius: 6,
                      textDecoration: 'none',
                    }}
                  >
                    Купить
                  </a>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <p style={{ marginTop: 24 }}>
        <Link href="/">← На главную</Link> · <Link href="/memberships/account">Мои визиты</Link>
      </p>
    </main>
  )
}
