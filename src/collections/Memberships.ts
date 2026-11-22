import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Memberships (spec 016 FR-1601): a concrete client ↔ planVersion instance with
 * the status mirror. Statuses track Stripe's subscription lifecycle in Wave 2
 * (research D3: grant on invoice.paid, discount only while `active`); package
 * memberships go straight to `active` and expire by their credits. The
 * partial-unique "one active subscription membership per (client, version)"
 * lives in the migration (fix F1 analyze#1: package purchases create SEPARATE
 * rows — banking packages of the same plan is legal).
 */
export const MEMBERSHIP_STATUSES = ['active', 'past_due', 'paused', 'canceled', 'unpaid', 'expired'] as const
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number]

export const Memberships: CollectionConfig = {
  slug: 'memberships',
  access: {
    create: () => false, // created only via purchase flow / webhook fulfillment
    delete: adminOnly, // GDPR purge cascade only (FR-1616)
    read: adminOnly, // client reads go through /api/memberships/me (ownership-scoped)
    update: () => false, // status transitions via subscriptionService / cron only
  },
  admin: {
    group: 'Memberships',
    defaultColumns: ['client', 'planVersion', 'status', 'currentPeriodEnd'],
  },
  fields: [
    { name: 'client', type: 'relationship', relationTo: 'users', required: true },
    { name: 'planVersion', type: 'relationship', relationTo: 'plan-versions', required: true },
    { name: 'grantSource', type: 'select', required: true, options: ['package', 'subscription'] },
    { name: 'kind', type: 'select', required: true, options: ['visits', 'discount'], admin: { description: 'Denormalized from the version for settlement filters' } },
    { name: 'status', type: 'select', required: true, options: [...MEMBERSHIP_STATUSES], defaultValue: 'active' },
    { name: 'currentPeriodStart', type: 'date' },
    { name: 'currentPeriodEnd', type: 'date' },
    { name: 'stripeSubscriptionId', type: 'text', admin: { description: 'Wave 2 mirror (research D3)' } },
    { name: 'stripeLatestInvoiceId', type: 'text' },
    { name: 'cancelAtPeriodEnd', type: 'checkbox', defaultValue: false, admin: { description: 'Legal parity FR-1613: cancel is ALWAYS available; privileges ride to period end' } },
    { name: 'pausedAt', type: 'date' },
    { name: 'canceledAt', type: 'date' },
    { name: 'consentRecord', type: 'relationship', relationTo: 'consent-records', admin: { description: 'Required for Wave 2 subscriptions (Repudiation guard)' } },
  ],
  timestamps: true,
}
