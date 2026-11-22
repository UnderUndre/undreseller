import 'dotenv/config'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { createPlan, setActiveVersion } from '@/lib/memberships/planService'

/**
 * Seed utility (spec 016 quickstart §2): creates a demo visits+package plan
 * covering existing services/products so the storefront has something to sell.
 * Idempotent-ish: skips when a plan with the same title already exists.
 */
async function main(): Promise<void> {
  const payload = await getPayload({ config: configPromise })
  const existing = await payload.find({
    collection: 'membership-plans',
    where: { title: { equals: 'Пакет 2 визита' } },
    limit: 1,
    overrideAccess: true,
  })
  if (existing.docs.length > 0) {
    console.log('seed: plan already exists, skipping')
    return
  }
  const products = await payload.find({ collection: 'products', limit: 3, overrideAccess: true, depth: 0 })
  const serviceIds = products.docs.slice(0, 2).map((d) => String(d.id))
  const productIds = products.docs.slice(2, 3).map((d) => String(d.id))
  const { planId, versionId } = await createPlan(payload, {
    kind: 'visits',
    grantSource: 'package',
    title: 'Пакет 2 визита',
    description: '2 визита на любые базовые услуги + товар из списка',
    priceMinor: 8000,
    currency: 'USD',
    visitsCount: 2,
    serviceIds,
    productIds,
    rules: { expiryDays: 90, rolloverMax: 1, noShowBurnsVisit: true, refundRestoresCredit: true },
  })
  await setActiveVersion(payload, planId, versionId)
  console.log(`seed: plan ${planId} v${1} (${versionId}) active with ${visitsCountVisits()}`)
  function visitsCountVisits(): string {
    return '2 visits'
  }
}

void main().catch((err) => {
  console.error('seed failed:', err)
  process.exit(1)
})
