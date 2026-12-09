import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Referral pairings & vesting state (spec 018 FR-018-08).
 * Enforces UNIQUE(referee_user_id) (one referral per referee, ever) and
 * UNIQUE(code_id, referee_user_id). API writes locked.
 */
export const ReferralRedemptions: CollectionConfig = {
  slug: 'referral-redemptions',
  access: {
    create: () => false,
    update: () => false,
    delete: () => false,
    read: adminOnly,
  },
  admin: {
    group: 'Loyalty',
    defaultColumns: ['code', 'referrerUser', 'refereeUser', 'status', 'pairedAt'],
  },
  fields: [
    { name: 'code', type: 'relationship', relationTo: 'referral-codes', required: true },
    { name: 'referrerUser', type: 'relationship', relationTo: 'users', required: true },
    { name: 'refereeUser', type: 'relationship', relationTo: 'users', required: true, unique: true },
    { name: 'refereeEmailHash', type: 'text', required: true, maxLength: 64 },
    { name: 'vestingReservation', type: 'relationship', relationTo: 'slot-reservations' },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'PAIRED',
      options: ['PAIRED', 'VESTED', 'CANCELLED'],
    },
    { name: 'pairedAt', type: 'date', required: true },
  ],
  timestamps: true,
}
