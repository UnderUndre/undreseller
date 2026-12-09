import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Append-only stored-value gift card journal (spec 018 FR-018-07).
 * Idempotent on UNIQUE(gift_card_id, type, source_ref). API writes locked.
 */
export const GiftCardTransactions: CollectionConfig = {
  slug: 'gift-card-transactions',
  access: {
    create: () => false,
    update: () => false,
    delete: () => false,
    read: adminOnly,
  },
  admin: {
    group: 'Loyalty',
    defaultColumns: ['giftCard', 'type', 'amountMinor', 'sourceRef', 'createdTs'],
  },
  fields: [
    { name: 'giftCard', type: 'relationship', relationTo: 'gift-cards', required: true },
    {
      name: 'type',
      type: 'select',
      required: true,
      options: ['issue', 'redeem', 'refund', 'clawback', 'expire'],
    },
    { name: 'amountMinor', type: 'number', required: true },
    { name: 'sourceRef', type: 'text', required: true },
    { name: 'reservation', type: 'relationship', relationTo: 'slot-reservations' },
    { name: 'reason', type: 'text', required: true },
    { name: 'createdTs', type: 'date', required: true },
  ],
  timestamps: true,
}
