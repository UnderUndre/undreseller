import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

/**
 * Verified-visit customer reviews (spec 018 FR-018-15).
 * - Strictly 1 review per Completed Visit reservation (`UNIQUE(reservation_id)`).
 * - Starts PENDING; requires OWNER moderation to publish.
 * - Rendered as plain text ONLY; author contact info never exposed publicly.
 * - REJECTED reviews purged after 180 days.
 */
export const Reviews: CollectionConfig = {
  slug: 'reviews',
  access: {
    create: () => false,
    update: () => false,
    delete: () => false,
    read: adminOnly,
  },
  admin: {
    group: 'Loyalty',
    defaultColumns: ['product', 'rating', 'status', 'publishedAt', 'createdAt'],
  },
  fields: [
    { name: 'reservation', type: 'relationship', relationTo: 'slot-reservations', required: true, unique: true },
    { name: 'product', type: 'relationship', relationTo: 'products', required: true },
    { name: 'authorUser', type: 'relationship', relationTo: 'users', required: true },
    { name: 'rating', type: 'number', required: true, min: 1, max: 5 },
    { name: 'text', type: 'textarea', maxLength: 1000 },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'PENDING',
      options: ['PENDING', 'PUBLISHED', 'REJECTED'],
    },
    { name: 'moderationNote', type: 'text', maxLength: 500 },
    { name: 'publishedAt', type: 'date' },
  ],
  timestamps: true,
}
