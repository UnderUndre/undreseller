import type { CollectionConfig } from 'payload'

import { hasMinimumRole } from '@/access/roles'

/**
 * Staff-issued Payment Links for tips & add-ons after Completed Visit (spec 018 FR-018-10).
 * Enforces UNIQUE(order_id, kind) and 24h TTL. API writes locked.
 */
export const PaymentLinks: CollectionConfig = {
  slug: 'payment-links',
  access: {
    create: () => false,
    update: () => false,
    delete: () => false,
    read: ({ req: { user } }) => hasMinimumRole(user?.roles, 'OPERATOR'),
  },
  admin: {
    group: 'Payments',
    defaultColumns: ['order', 'kind', 'amountMinor', 'currency', 'status', 'expiresAt'],
  },
  fields: [
    { name: 'order', type: 'relationship', relationTo: 'orders', required: true },
    {
      name: 'kind',
      type: 'select',
      required: true,
      options: ['tip', 'add_on'],
    },
    { name: 'amountMinor', type: 'number', required: true },
    { name: 'currency', type: 'text', required: true, maxLength: 3 },
    { name: 'stripePaymentLinkId', type: 'text', required: true, maxLength: 128 },
    { name: 'url', type: 'text', required: true, maxLength: 512 },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'ACTIVE',
      options: ['ACTIVE', 'COMPLETED', 'EXPIRED'],
    },
    { name: 'createdByUser', type: 'relationship', relationTo: 'users' },
    { name: 'expiresAt', type: 'date', required: true },
  ],
  timestamps: true,
}
