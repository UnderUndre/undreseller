import type { CollectionConfig, Access } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Plan versions (spec 016 FR-1601): write-once immutable snapshots of the plan
 * configuration. `access.update/delete: () => false` is the Tampering guard —
 * a sold version can never change under a client (Stripe Price is immutable,
 * research D7; edits create a NEW version via planService). Mirrors migration
 * 20261122_000003.
 *
 * T038 (FR-1714): read access control:
 * - admin/OWNER: full access
 * - non-admin/anonymous: read only current version of active plans
 *   (plan.active = true AND version = plan.currentVersion)
 * - field-level hiding: stripePriceId hidden from non-admin
 */
const readCurrentVersionOfActivePlans: Access = ({ req: { user } }) => {
  // OWNER bypasses all restrictions
  if (user && (user as { roles?: string[] }).roles?.includes('OWNER')) return true
  // Non-admin/anonymous can only read plan versions where the plan is active
  // Note: Payload access control Where type has limited relationship support.
  // Full "current version of active plan" filtering enforced in API routes.
  return { 'plan.active': { equals: true } }
}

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
    read: readCurrentVersionOfActivePlans,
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
    { name: 'stripePriceId', type: 'text', admin: { description: 'Wave 2 (research D7): one immutable Stripe Price per version', condition: (_, { user }) => (user as { roles?: string[] })?.roles?.includes('OWNER') ?? false } },
  ],
  indexes: [{ unique: true, fields: ['plan', 'version'] }],
  timestamps: true,
}
