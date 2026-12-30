import { sql } from '@payloadcms/db-postgres'
import { getPayload } from 'payload'
import { getTranslations } from 'next-intl/server'

import configPromise from '@payload-config'

import { ReschedulePicker } from '@/components/booking/ReschedulePicker'
import { verifyTokenHash } from '@/lib/booking/tokens'

/** GET prefill page (spec 003 US4): scanner-safe — validates the one-time
 * reschedule token and reports the prefilled service without consuming it.
 * The atomic exchange happens only when the user confirms a new slot (POST). */
export default async function ReschedulePage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ bookingId?: string; token?: string }>
}) {
  const { locale } = await props.params
  const t = await getTranslations({ locale, namespace: 'booking.reschedulePage' })
  const { bookingId = '', token = '' } = await props.searchParams

  if (!bookingId || !token) {
    return <p>{t('invalidLink')}</p>
  }

  const payload = await getPayload({ config: configPromise })
  const db: any = payload.db
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`SELECT sr.status, sr.start_time, sr.reschedule_token_hash, sr.item_id, sr.items_json
             FROM slot_reservations sr WHERE sr.id = ${bookingId} LIMIT 1`,
  })
  const row = res.rows?.[0] as
    | { status: string; start_time: string; reschedule_token_hash: string | null; item_id: string | null; items_json: Array<{ productId?: string }> | null }
    | undefined

  if (!row) return <p>{t('notFound')}</p>
  if (row.status === 'RELEASED') return <p>{t('alreadyCancelled')}</p>
  if (!verifyTokenHash(token, row.reschedule_token_hash)) {
    return <p>{t('invalidToken')}</p>
  }

  // 015 (fix AG-F5): composite containers reschedule against the FULL basket —
  // the picker receives the itemIds so its availability grid shows container
  // duration slots (Σ + buffers), not the primary product's own 60-min grid.
  const itemIds = Array.isArray(row.items_json)
    ? (row.items_json as Array<{ productId?: string }>)
        .map((it) => String(it.productId ?? ''))
        .filter((s) => s.length > 0)
    : []

  return (
    <div>
      <h1>{t('heading')}</h1>
      <p>{t('currentAppointment', { value: new Date(row.start_time).toLocaleString(locale) })}</p>
      <p>{t('staysSafe')}</p>
      {row.item_id ? (
        <ReschedulePicker productId={row.item_id} bookingId={bookingId} token={token} itemIds={itemIds} />
      ) : (
        <p>{t('missingService')}</p>
      )}
    </div>
  )
}
