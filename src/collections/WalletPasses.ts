import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Apple Wallet & Google Wallet pass registrations (spec 018 FR-018-09).
 * Stores ONLY salted authTokenHash (never plaintext token) and device registration state.
 * Pass payload contains strictly minimal non-PII fields (service title, time, resource).
 */
export const WalletPasses: CollectionConfig = {
  slug: 'wallet-passes',
  access: {
    create: () => false,
    update: () => false,
    delete: () => false,
    read: adminOnly,
  },
  admin: {
    group: 'Booking',
    defaultColumns: ['serialNumber', 'platform', 'reservation', 'status', 'updatedAt'],
  },
  fields: [
    { name: 'reservation', type: 'relationship', relationTo: 'slot-reservations', required: true },
    {
      name: 'platform',
      type: 'select',
      required: true,
      options: ['apple', 'google'],
    },
    { name: 'serialNumber', type: 'text', required: true, unique: true, maxLength: 64 },
    { name: 'authTokenHash', type: 'text', required: true, maxLength: 128 },
    { name: 'deviceLibraryIdentifier', type: 'text', maxLength: 128 },
    { name: 'pushToken', type: 'text', maxLength: 256 },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'ACTIVE',
      options: ['ACTIVE', 'DEGRADED_STATIC', 'REVOKED'],
    },
    { name: 'lastUpdatedTs', type: 'date' },
  ],
  timestamps: true,
}
