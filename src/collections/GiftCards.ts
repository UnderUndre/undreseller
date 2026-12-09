import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Closed-loop stored-value gift cards in money (spec 018 FR-018-07).
 * Never written to CreditLedger (visits-only invariant). API writes locked.
 */
export const GiftCards: CollectionConfig = {
  slug: 'gift-cards',
  access: {
    create: () => false,
    update: () => false,
    delete: () => false,
    read: adminOnly,
  },
  admin: {
    group: 'Loyalty',
    defaultColumns: ['status', 'origin', 'balanceMinor', 'currency', 'holderUser', 'expiryTs'],
  },
  fields: [
    { name: 'codeHash', type: 'text', required: true, unique: true, maxLength: 64 },
    { name: 'amountMinor', type: 'number', required: true, min: 1 },
    { name: 'currency', type: 'text', required: true, maxLength: 3 },
    { name: 'balanceMinor', type: 'number', required: true, min: 0 },
    { name: 'holderUser', type: 'relationship', relationTo: 'users' },
    { name: 'recipientEmailHash', type: 'text', maxLength: 64 },
    { name: 'expiryTs', type: 'date', required: true },
    { name: 'transferable', type: 'checkbox', defaultValue: true },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'ISSUED',
      options: ['ISSUED', 'ACTIVE', 'REDEEMED', 'EXPIRED', 'CLAWBACK'],
    },
    {
      name: 'origin',
      type: 'select',
      required: true,
      defaultValue: 'purchased',
      options: ['purchased', 'compensation', 'referral'],
    },
    { name: 'issuedByOrder', type: 'relationship', relationTo: 'orders' },
    { name: 'createdTs', type: 'date', required: true },
  ],
  timestamps: true,
}
