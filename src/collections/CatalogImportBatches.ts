import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'
import {
  CATALOG_IMPORT_SOURCE_OPTIONS,
  CATALOG_IMPORT_STATUS_OPTIONS,
} from '@/lib/catalog/types'

/**
 * Audit-grade catalog import batch journal (spec 019-catalog-import-ai-agents).
 *
 * Security posture:
 * - Read: OWNER-only (`adminOnly`).
 * - Create/Update/Delete: fail-closed (`() => false`) on REST/GraphQL/Admin UI;
 *   all state transitions happen strictly through `catalogImportService` using
 *   Local API with `overrideAccess: true` for journal bookkeeping while target
 *   catalog writes execute with `overrideAccess: false` + `user: actorUser`.
 */
export const CatalogImportBatches: CollectionConfig = {
  slug: 'catalog-import-batches',
  access: {
    read: adminOnly,
    create: () => false,
    update: () => false,
    delete: () => false,
  },
  admin: {
    group: 'Bookings',
    useAsTitle: 'id',
    defaultColumns: ['id', 'source', 'status', 'totalRows', 'createdCount', 'updatedCount', 'failedCount', 'createdAt'],
    description:
      'Audit trail of staged, applied, published, and rolled-back catalog import batches (spec 019).',
  },
  fields: [
    {
      name: 'source',
      type: 'select',
      required: true,
      defaultValue: 'jsonl',
      options: [...CATALOG_IMPORT_SOURCE_OPTIONS],
      admin: { readOnly: true },
    },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'planned',
      options: [...CATALOG_IMPORT_STATUS_OPTIONS],
      index: true,
      admin: { readOnly: true },
    },
    {
      name: 'actorUser',
      type: 'relationship',
      relationTo: 'users',
      admin: { readOnly: true },
    },
    {
      name: 'idempotencyKey',
      type: 'text',
      unique: true,
      index: true,
      admin: { readOnly: true },
    },
    {
      name: 'payloadSha256',
      type: 'text',
      admin: { readOnly: true },
    },
    {
      name: 'totalRows',
      type: 'number',
      required: true,
      defaultValue: 0,
      min: 0,
      admin: { readOnly: true },
    },
    {
      name: 'processedRows',
      type: 'number',
      required: true,
      defaultValue: 0,
      min: 0,
      admin: { readOnly: true },
    },
    {
      name: 'createdCount',
      type: 'number',
      required: true,
      defaultValue: 0,
      min: 0,
      admin: { readOnly: true },
    },
    {
      name: 'updatedCount',
      type: 'number',
      required: true,
      defaultValue: 0,
      min: 0,
      admin: { readOnly: true },
    },
    {
      name: 'skippedCount',
      type: 'number',
      required: true,
      defaultValue: 0,
      min: 0,
      admin: { readOnly: true },
    },
    {
      name: 'failedCount',
      type: 'number',
      required: true,
      defaultValue: 0,
      min: 0,
      admin: { readOnly: true },
    },
    {
      name: 'stagedPlanJson',
      type: 'json',
      admin: {
        readOnly: true,
        description: 'Staged normalized plan payload; nulled after 90 days by gdprPurge.',
      },
    },
    {
      name: 'summaryJson',
      type: 'json',
      admin: { readOnly: true },
    },
    {
      name: 'errorsJson',
      type: 'json',
      admin: { readOnly: true },
    },
    {
      name: 'warningsJson',
      type: 'json',
      admin: { readOnly: true },
    },
    {
      name: 'rollbackSnapshotJson',
      type: 'json',
      admin: { readOnly: true },
    },
    {
      name: 'chunksReceived',
      type: 'number',
      defaultValue: 0,
      admin: { readOnly: true },
    },
    {
      name: 'appliedAt',
      type: 'date',
      admin: { readOnly: true },
    },
    {
      name: 'publishedAt',
      type: 'date',
      admin: { readOnly: true },
    },
    {
      name: 'rolledBackAt',
      type: 'date',
      admin: { readOnly: true },
    },
  ],
  timestamps: true,
}
