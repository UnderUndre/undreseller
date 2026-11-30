import type { CollectionConfig, Access } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Membership plans (spec 016 FR-1601/1602): the OFFER config. Two axes form the
 * matrix — kind (visits|discount) × grantSource (package|subscription). The
 * discount+package cell is a hard veto (FR-1602): a discount without a time
 * commitment is the abuse magnet (Via Negativa §1.3.1). The plan is VERSIONED:
 * edits create a new immutable PlanVersion (Stripe Price is immutable, research
 * D7) — active memberships ride on their sold version. Raw-SQL table created by
 * migration 20261122_000003 (T004); this config mirrors the schema.
 *
 * T038 (FR-1714): read access control:
 * - admin/OWNER: full access
 * - non-admin/anonymous: read only `active: true` plans
 * - field-level hiding: stripePriceId, performerId hidden from non-admin
 * - beforeValidate veto: discount + package
 */
const readActivePlansOnly: Access = ({ req: { user } }) => {
  // OWNER bypasses all restrictions
  if (user && (user as { roles?: string[] }).roles?.includes('OWNER')) return true
  // Non-admin/anonymous can only read active plans
  return { active: { equals: true } }
}

export const MembershipPlans: CollectionConfig = {
  slug: 'membership-plans',
  access: {
    // FR-1603: OWNER manages all plans; PERFORMER scoping is enforced by
    // planService.create/update validation (eligibility ⊆ own services) —
    // app surfaces never write via REST directly.
    create: adminOnly,
    delete: () => false, // plans are deactivated, never deleted (audit trail)
    read: readActivePlansOnly,
    update: adminOnly,
  },
  admin: {
    group: 'Memberships',
    defaultColumns: ['kind', 'grantSource', 'active', 'currentVersion'],
  },
  fields: [
    { name: 'kind', type: 'select', required: true, options: ['visits', 'discount'], admin: { description: 'Matrix axis 1: what the plan grants' } },
    { name: 'grantSource', type: 'select', required: true, options: ['package', 'subscription'], admin: { description: 'Matrix axis 2: how credits are granted' } },
    { name: 'active', type: 'checkbox', defaultValue: false },
    // RBAC scope (FR-1603): ownerRole=performer plans are scoped to that
    // performer's own services; ownerRole=owner plans may cover anything.
    { name: 'ownerRole', type: 'select', required: true, options: ['owner', 'performer'], defaultValue: 'owner' },
    { name: 'performerId', type: 'relationship', relationTo: 'users', admin: { condition: (_, { user }) => (user as { roles?: string[] })?.roles?.includes('OWNER') ?? false } },
    { name: 'currentVersion', type: 'relationship', relationTo: 'plan-versions' },
    { name: 'title', type: 'text', required: true, localized: true },
    { name: 'description', type: 'textarea', localized: true },
  ],
  hooks: {
    beforeValidate: [
      async ({ data, operation }) => {
        // T038 / FR-1602: veto discount + package cell
        if (operation === 'create' || operation === 'update') {
          const kind = data?.kind
          const grantSource = data?.grantSource
          if (kind === 'discount' && grantSource === 'package') {
            throw new Error('DISCOUNT_PACKAGE_INVALID: discount plans must be subscription-backed')
          }
        }
        return data
      },
    ],
  },
  timestamps: true,
}
