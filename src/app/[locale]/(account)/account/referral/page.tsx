import { headers as getHeaders } from 'next/headers'
import { redirect } from 'next/navigation'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { ReferralPanel } from '@/components/account/ReferralPanel'
import { getFeatureSettings } from '@/globals/FeatureSettings'

export const dynamic = 'force-dynamic'

export default async function AccountReferralPage() {
  const headers = await getHeaders()
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers })

  if (!user) {
    redirect(`/login?warning=${encodeURIComponent('Please sign in to access referrals and gift cards.')}`)
  }

  const settings = await getFeatureSettings(payload)
  const giftCardPurchaseEnabled =
    settings.giftCardPurchaseEnabled && Boolean(settings.giftCardJurisdictionCheckAt)

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-medium">Referrals &amp; Gift Cards</h1>
      <ReferralPanel giftCardPurchaseEnabled={giftCardPurchaseEnabled} />
    </div>
  )
}
