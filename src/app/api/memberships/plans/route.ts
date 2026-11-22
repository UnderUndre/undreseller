import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

/**
 * Public plans list (spec 016 FR-1604 / contracts §1): active plans with their
 * current (sold-to) version snapshot. Server-side eligibility only — the client
 * never sends discount inputs (STRIDE Tampering, FR-1606).
 */
function relIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((entry) => (typeof entry === 'object' && entry !== null ? String((entry as { id: unknown }).id) : String(entry))).filter((id) => id !== 'undefined')
}

export async function GET(_req: NextRequest): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const plans = await payload.find({
    collection: 'membership-plans',
    depth: 1,
    limit: 50,
    overrideAccess: true,
    where: { active: { equals: true } },
  })
  const out = plans.docs.map((p) => {
    const v = p.currentVersion as Record<string, unknown> | null
    return {
      id: Number(p.id),
      kind: p.kind,
      grantSource: p.grantSource,
      title: p.title,
      description: p.description ?? null,
      versionId: v ? Number(v.id) : null,
      versionNumber: v ? Number(v.version ?? 1) : null,
      priceMinor: v ? Number(v.priceMinor ?? 0) : null,
      currency: v ? String(v.currency ?? 'USD') : null,
      interval: v ? (v.interval ?? null) : null,
      visitsCount: v ? Number(v.visitsCount ?? 0) : null,
      discountPercent: v ? (v.discountPercent === null || v.discountPercent === undefined ? null : Number(v.discountPercent)) : null,
      discountFixedMinor: v ? (v.discountFixedMinor === null || v.discountFixedMinor === undefined ? null : Number(v.discountFixedMinor)) : null,
      serviceIds: v ? relIds(v.services) : [],
      productIds: v ? relIds(v.products) : [],
    }
  })
  return NextResponse.json({ plans: out })
}
