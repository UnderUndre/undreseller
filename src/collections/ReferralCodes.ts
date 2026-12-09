import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Personal referral codes (spec 018 FR-018-08).
 * One active ('ASSIGNED') code per referrer enforced via partial unique index.
 * API writes locked; managed exclusively by src/lib/referrals/service.ts.
 */
export const ReferralCodes: CollectionConfig = {
  slug: 'referral-codes',
  access: {
    create: () => false,
    update: () => false,
    delete: () => false,
    read: adminOnly,
  },
  admin: {
    group: 'Loyalty',
    defaultColumns: ['code', 'referrerUser', 'status', 'expiresAt', 'createdTs'],
  },
  fields: [
    { name: 'code', type: 'text', required: true, unique: true, maxLength: 32 },
    { name: 'referrerUser', type: 'relationship', relationTo: 'users', required: true },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'ASSIGNED',
      options: ['ASSIGNED', 'USED', 'EXPIRED'],
    },
    { name: 'expiresAt', type: 'date' },
    { name: 'createdTs', type: 'date', required: true },
  ],
  timestamps: true,
}
