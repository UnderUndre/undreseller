import type { Payload } from 'payload'

import type { ReadinessCheckItem, ReadinessReport } from './types'

function isValidIanaTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/**
 * Deterministic launch readiness evaluator («Пусковой кран», spec 019 Phase 5).
 * Checks 4 booking-critical invariants before opening storefront booking:
 * 1. `ShopSettings.timeZone` is configured and valid IANA (not blank)
 * 2. At least 1 published `bookable: true` Product exists
 * 3. At least 1 `active: true` Resource has >= 1 `WeeklyHours` row
 * 4. Zero published `paymentMode: 'DEPOSIT'` Products with invalid `depositAmount`
 */
export async function evaluateCatalogReadiness(payload: Payload): Promise<ReadinessReport> {
  const [shopSettings, publishedProducts, activeResources, weeklyHours] = await Promise.all([
    payload.findGlobal({ slug: 'shop-settings', overrideAccess: true }).catch(() => null),
    payload.find({
      collection: 'products',
      where: { _status: { equals: 'published' } },
      limit: 500,
      depth: 0,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'resources',
      where: { active: { equals: true } },
      limit: 500,
      depth: 0,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'weekly-hours',
      limit: 2000,
      depth: 0,
      overrideAccess: true,
    }),
  ])

  const tzRaw = String((shopSettings as { timeZone?: string } | null)?.timeZone ?? '').trim()
  const hasValidTz = tzRaw.length > 0 && isValidIanaTimeZone(tzRaw)

  const pubDocs = publishedProducts.docs as unknown as Array<Record<string, unknown>>
  const bookablePublished = pubDocs.filter((p) => p.bookable === true)

  const activeResIds = new Set<number>(
    (activeResources.docs as unknown as Array<Record<string, unknown>>).map((r) => Number(r.id)),
  )
  const resourcesWithHours = new Set<number>()
  for (const wh of weeklyHours.docs as unknown as Array<Record<string, unknown>>) {
    const rid =
      typeof wh.resourceId === 'object' && wh.resourceId !== null
        ? Number((wh.resourceId as { id?: number }).id)
        : Number(wh.resourceId)
    if (activeResIds.has(rid)) resourcesWithHours.add(rid)
  }

  let invalidDeposits = 0
  for (const p of bookablePublished) {
    if (p.paymentMode === 'DEPOSIT') {
      const isFreeAddOn = p.addOn === true && Number(p.priceInUSD ?? 0) === 0
      const dep = Number(p.depositAmount ?? 0)
      const price = Number(p.priceInUSD ?? 0)
      if (!(isFreeAddOn && dep === 0) && (dep <= 0 || (price > 0 && dep > price))) {
        invalidDeposits++
      }
    }
  }

  const checks: ReadinessCheckItem[] = [
    {
      id: 'shop_timezone',
      passed: hasValidTz,
      labelKey: 'catalogImport.readiness.shopTimezone',
      detail: hasValidTz ? tzRaw : 'Shop timezone is missing or invalid',
      fixHref: '/admin/globals/shop-settings',
    },
    {
      id: 'published_bookable_service',
      passed: bookablePublished.length > 0,
      labelKey: 'catalogImport.readiness.publishedBookable',
      detail: `${bookablePublished.length} published bookable service(s)`,
      fixHref: '/admin/catalog-import',
    },
    {
      id: 'active_resource_with_hours',
      passed: resourcesWithHours.size > 0,
      labelKey: 'catalogImport.readiness.activeResourceHours',
      detail: `${resourcesWithHours.size} active resource(s) with weekly hours`,
      fixHref: '/admin/catalog-import?tab=schedule',
    },
    {
      id: 'valid_deposit_products',
      passed: invalidDeposits === 0,
      labelKey: 'catalogImport.readiness.validDeposits',
      detail:
        invalidDeposits === 0
          ? 'All deposit policies valid'
          : `${invalidDeposits} published deposit product(s) have invalid depositAmount`,
      fixHref: '/admin/catalog-import?tab=bulk',
    },
  ]

  const completedCount = checks.filter((c) => c.passed).length
  return {
    ready: completedCount === checks.length,
    completedCount,
    totalChecks: checks.length,
    checks,
  }
}
