import { getPayload } from 'payload'
import { getTranslations } from 'next-intl/server'

import configPromise from '@payload-config'

import { ConfirmCancelForm } from '@/components/booking/ConfirmCancelForm'
import { verifyCancelToken } from '@/lib/booking/cancelValidation'

/**
 * Customer cancel page (spec 003 US4): GET renders the confirmation form and
 * NEVER consumes the token — email prefetch scanners (SafeLinks, Google
 * Workspace) hit this page safely; only the form POST consumes the token.
 */
export default async function CancelBookingPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ bookingId?: string; token?: string }>
}) {
  const { locale } = await props.params
  const t = await getTranslations({ locale, namespace: 'booking.cancel' })
  const { bookingId = '', token = '' } = await props.searchParams

  if (!bookingId || !token) {
    return <p>{t('invalidLink')}</p>
  }

  const payload = await getPayload({ config: configPromise })
  const view = await verifyCancelToken(payload, bookingId, token)

  if (!view) return <p>{t('notFound')}</p>
  if (!view.valid) return <p>{t('invalidLinkState')}</p>
  if (view.status === 'RELEASED') return <p>{t('alreadyCancelled')}</p>

  return (
    <div>
      <h1>{t('heading')}</h1>
      <p>{t('appointment', { value: new Date(view.startTime).toLocaleString(locale) })}</p>
      {view.paymentMode === 'FULL_PREPAYMENT' && (
        <p>
          {view.cutoffPassed
                ? t('cutoffPassed')
                : t('insideWindow')}
        </p>
      )}
      <ConfirmCancelForm bookingId={bookingId} token={token} />
    </div>
  )
}
