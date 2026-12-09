import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Booking cancellation-policy consent snapshots (spec 018 FR-018-02).
 * Written exclusively by the booking domain service inside the reservation
 * transaction; API writes are fail-closed. Contains ZERO customer PII.
 */
export const BookingConsentSnapshots: CollectionConfig = {
  slug: 'booking-consent-snapshots',
  access: {
    create: () => false,
    update: () => false,
    delete: () => false,
    read: adminOnly,
  },
  admin: {
    group: 'Bookings',
    defaultColumns: ['reservation', 'policyVersion', 'channel', 'locale', 'acceptedAt'],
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
      name: 'policyVersion',
      type: 'text',
      required: true,
      maxLength: 64,
    },
    {
      name: 'policyHash',
      type: 'text',
      required: true,
      maxLength: 64,
      admin: { description: 'SHA-256 hex digest of policyText' },
    },
    {
      name: 'policyText',
      type: 'textarea',
      required: true,
    },
    {
      name: 'policyUrl',
      type: 'text',
      required: true,
    },
    {
      name: 'acceptedAt',
      type: 'date',
      required: true,
    },
    {
      name: 'channel',
      type: 'select',
      required: true,
      defaultValue: 'web',
      options: ['web', 'telegram', 'embed'],
    },
    {
      name: 'locale',
      type: 'text',
      required: true,
      maxLength: 16,
    },
  ],
  timestamps: true,
}
