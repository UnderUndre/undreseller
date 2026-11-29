import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Plan versions (spec 016 FR-1601): write-once immutable snapshots of the plan
 * configuration. `access.update/delete: () => false` is the Tampering guard —
 * a sold version can never change under a client (Stripe Price is immutable,
 * research D7; edits create a NEW version via planService). Mirrors migration
 * 20261122_000003.
 */
export interface PlanRules {
  rolloverMax: number
  expiryDays: number
  minTermMonths: number
  pauseAllowed: boolean
  noticePeriodDays: number
  noShowBurnsVisit: boolean
  refundRestoresCredit: boolean
  discountAppliesFromPeriod: number
}

export interface PlanSnapshot {
  priceMinor: number
  currency: string
  interval: 'month' | 'week' | 'year' | null
  discountPercent: number | null
  discountFixedMinor: number | null
  serviceIds: string[]
  productIds: string[]
  rules: PlanRules
}

export const PlanVersions: CollectionConfig = {
  slug: 'plan-versions',
  access: {
    // Write-once (STRIDE Tampering): inserts happen via planService / purchase
    // flows with overrideAccess; no API mutation, no deletion, ever.
    create: () => false,
    delete: () => false,
    read: () => true,
    update: () => false,
  },
  admin: {
    group: 'Memberships',
    defaultColumns: ['plan', 'version', 'priceMinor'],
  },
  fields: [
    { name: 'plan', type: 'relationship', relationTo: 'membership-plans', required: true },
    { name: 'version', type: 'number', required: true },
    { name: 'visitsCount', type: 'number', admin: { description: 'Units granted per package purchase / billing period (kind=visits only)' } },
    { name: 'priceMinor', type: 'number', required: true },
    { name: 'currency', type: 'text', required: true, defaultValue: 'USD' },
    { name: 'interval', type: 'select', options: ['month', 'week', 'year'] },
    { name: 'discountPercent', type: 'number' },
    { name: 'discountFixedMinor', type: 'number' },
    { name: 'services', type: 'relationship', relationTo: 'products', hasMany: true },
    { name: 'products', type: 'relationship', relationTo: 'products', hasMany: true },
    { name: 'rules', type: 'json', required: true },
    { name: 'stripePriceId', type: 'text', admin: { description: 'Wave 2 (research D7): one immutable Stripe Price per version' } },
  ],
  indexes: [{ unique: true, fields: ['plan', 'version'] }],
  timestamps: true,
}
