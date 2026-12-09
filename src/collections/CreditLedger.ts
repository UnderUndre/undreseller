import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Credit ledger (spec 016 FR-1605): the append-only source of truth for visit
 * credits. Every balance change is a row with a reason and a sourceRef —
 * "почему у меня минус" is answerable from the journal alone. Units are VISITS
 * (creditsCount), never money (fix F10 antigravity: amountMinor is reserved for
 * cash). Lot accounting (fix F3): consume/restore/expire carry `grantId` so the
 * expiry sweep writes only the UNUSED remainder of a lot. Rows are written via
 * raw SQL inside domain transactions (creditLedger.ts) — API writes are locked.
 */
export const CreditLedger: CollectionConfig = {
  slug: 'credit-ledger',
  access: {
    // STRIDE Tampering: append-only by access control; compensation rows
    // (restore) are written through the ledger service, never edits.
    create: () => false,
    delete: () => false,
    read: adminOnly, // client reads go through /api/memberships/me
    update: () => false,
  },
  admin: {
    group: 'Memberships',
    defaultColumns: ['client', 'type', 'amount', 'sourceRef', 'expiresAt'],
  },
  fields: [
    { name: 'client', type: 'relationship', relationTo: 'users', required: true },
    { name: 'membership', type: 'relationship', relationTo: 'memberships' },
    { name: 'planVersion', type: 'relationship', relationTo: 'plan-versions' },
    { name: 'type', type: 'select', required: true, options: ['grant', 'consume', 'restore', 'expire'] },
    { name: 'amount', type: 'number', required: true, admin: { description: 'Signed visits: grant/restore > 0, consume/expire < 0' } },
    { name: 'grantRef', type: 'relationship', relationTo: 'credit-ledger', admin: { description: 'Self-FK credit_ledger.grant_ref_id → credit_ledger(id) — lot accounting (fix F3)' } },
    { name: 'sourceRef', type: 'text', required: true, admin: { description: 'booking:<intentId>:<pos> / order:<id>:<pos> / stripe:in_<id> / cron:expiry:<runId>:<client>:<grant>' } },
    { name: 'reason', type: 'text', required: true },
    { name: 'expiresAt', type: 'date' },
    {
      name: 'grantType',
      type: 'select',
      defaultValue: 'standard',
      options: ['standard', 'referral'],
      admin: { description: 'Visits-only grant classification (spec 018 FR-018-08)' },
    },
  ],
  timestamps: true,
}
