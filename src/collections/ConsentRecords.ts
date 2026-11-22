import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Consent records (spec 016 FR-1611, STRIDE Repudiation): proof that a client
 * accepted the recurring terms (price, interval, cancel rules, min-term
 * commitment, first-period discount rule) BEFORE payment. Local record is
 * canonical for the legal envelope (ROSCA / state ARLs / EU — research D10):
 * reminders and notice periods are OUR logic, not Stripe's.
 */
export const ConsentRecords: CollectionConfig = {
  slug: 'consent-records',
  access: {
    create: () => false, // written only at subscription purchase time
    delete: () => false,
    read: adminOnly,
    update: () => false,
  },
  admin: {
    group: 'Memberships',
    defaultColumns: ['client', 'planVersion', 'termsVersion', 'channel', 'acceptedAt'],
  },
  fields: [
    { name: 'client', type: 'relationship', relationTo: 'users', required: true },
    { name: 'planVersion', type: 'relationship', relationTo: 'plan-versions', required: true },
    { name: 'termsVersion', type: 'text', required: true },
    { name: 'channel', type: 'select', required: true, options: ['web', 'telegram'] },
  ],
  timestamps: true,
}
