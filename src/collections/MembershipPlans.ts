import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Membership plans (spec 016 FR-1601/1602): the OFFER config. Two axes form the
 * matrix — kind (visits|discount) × grantSource (package|subscription). The
 * discount+package cell is a hard veto (FR-1602): a discount without a time
 * commitment is the abuse magnet (Via Negativa §1.3.1). The plan is VERSIONED:
 * edits create a new immutable PlanVersion (Stripe Price is immutable, research
 * D7) — active memberships ride on their sold version. Raw-SQL table created by
 * migration 20261122_000003 (T004); this config mirrors the schema.
 */
export const MembershipPlans: CollectionConfig = {
  slug: 'membership-plans',
  access: {
    // FR-1603: OWNER manages all plans; PERFORMER scoping is enforced by
    // planService.create/update validation (eligibility ⊆ own services) —
    // app surfaces never write via REST directly.
    create: adminOnly,
    delete: () => false, // plans are deactivated, never deleted (audit trail)
    read: () => true, // storefront surfaces render active plans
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
    { name: 'performerId', type: 'relationship', relationTo: 'users' },
    { name: 'currentVersion', type: 'relationship', relationTo: 'plan-versions' },
    { name: 'title', type: 'text', required: true, localized: true },
    { name: 'description', type: 'textarea', localized: true },
  ],
  timestamps: true,
}
