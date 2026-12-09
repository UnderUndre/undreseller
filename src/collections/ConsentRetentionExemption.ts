import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Dispute-evidence retention exemption table (spec 018 FR-018-03).
 * Stores salted pseudonymous hashes (ipHash, emailHash) + stripeCustomerId for
 * 370 days to support Visa CE 3.0 dispute defence after raw PII is purged at 90d.
 * API writes are locked; reads of hash columns are OWNER-only and audited via
 * /api/admin/dispute-evidence/[reservationId].
 */
export const ConsentRetentionExemption: CollectionConfig = {
  slug: 'consent-retention-exemptions',
  access: {
    create: () => false,
    update: () => false,
    delete: () => false,
    read: adminOnly,
  },
  admin: {
    group: 'Compliance',
    defaultColumns: ['reservation', 'reason', 'retainedUntilTs', 'disputeOpenedAt', 'purgedAt'],
  },
  fields: [
    {
      name: 'reservation',
      type: 'relationship',
      relationTo: 'slot-reservations',
      required: true,
      unique: true,
    },
    {
      name: 'stripeCustomerId',
      type: 'text',
      admin: { description: 'Stripe Customer ID (nulled by disputeEvidencePurge)' },
    },
    {
      name: 'ipHash',
      type: 'text',
      maxLength: 64,
      admin: { description: 'Salted SHA-256 of client IP at booking creation (nulled on purge)' },
    },
    {
      name: 'emailHash',
      type: 'text',
      maxLength: 64,
      admin: { description: 'Salted SHA-256 of normalized lowercase email (nulled on purge)' },
    },
    {
      name: 'retainedUntilTs',
      type: 'date',
      required: true,
      admin: { description: 'Finalized to paidAt + 370 days on payment success' },
    },
    {
      name: 'reason',
      type: 'select',
      required: true,
      defaultValue: 'visa_ce3_0',
      options: ['visa_ce3_0', 'legal'],
    },
    {
      name: 'policyVersion',
      type: 'text',
      required: true,
      maxLength: 64,
    },
    {
      name: 'disputeOpenedAt',
      type: 'date',
    },
    {
      name: 'disputeClosedAt',
      type: 'date',
      admin: { description: 'Open disputes hold purge until disputeClosedAt + 370d' },
    },
    {
      name: 'purgedAt',
      type: 'date',
    },
  ],
  timestamps: true,
}
