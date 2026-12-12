import { z } from 'zod'

import {
  CATALOG_ENTITY_ORDER,
  CATALOG_IMPORT_SOURCE_OPTIONS,
  CATALOG_PLAN_SCHEMA_VERSION,
} from './types'

const priceInputSchema = z.union([z.number(), z.string(), z.null()]).optional()

export const priceUnitSchema = z.enum(['major_usd', 'minor_cents'])

export const intakeFieldSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(200),
  type: z.enum(['text', 'textarea', 'select', 'checkbox', 'number', 'date']),
  required: z.boolean().optional(),
  options: z.array(z.string().min(1).max(120)).max(50).optional(),
  maxLength: z.number().int().min(1).max(2000).optional(),
})

export const categoryImportRowSchema = z.object({
  tempRef: z.string().min(1).max(128).optional(),
  title: z.string().min(1).max(200),
  slug: z.string().max(160).optional(),
})

export const mediaImportRowSchema = z.object({
  tempRef: z.string().min(1).max(128).optional(),
  filename: z.string().min(1).max(255),
  alt: z.string().max(255).optional(),
  existingId: z.number().int().positive().optional(),
})

export const resourceImportRowSchema = z.object({
  tempRef: z.string().min(1).max(128).optional(),
  name: z.string().min(1).max(200),
  active: z.boolean().optional(),
  // Intentionally accepted at Zod parse time so planValidator emits
  // explicit FORBIDDEN_FIELD_FEED_TOKEN_VERSION error.
  feedTokenVersion: z.unknown().optional(),
})

export const productImportRowSchema = z.object({
  tempRef: z.string().min(1).max(128).optional(),
  title: z.string().min(1).max(240),
  slug: z.string().max(160).optional(),
  descriptionMarkdown: z.string().max(20000).optional(),
  categorySlugs: z.array(z.string().min(1).max(160)).max(20).optional(),
  categoryRefs: z.array(z.string().min(1).max(128)).max(20).optional(),
  priceInUSD: priceInputSchema,
  priceUnit: priceUnitSchema.optional(),
  bookable: z.boolean().optional(),
  addOn: z.boolean().optional(),
  durationMin: z.number().nullable().optional(),
  bufferBeforeMin: z.number().nullable().optional(),
  bufferAfterMin: z.number().nullable().optional(),
  outCallEnabled: z.boolean().optional(),
  paymentMode: z.string().nullable().optional(),
  depositAmount: priceInputSchema,
  cancellationCutoffHours: z.number().nullable().optional(),
  cutoffMin: z.number().nullable().optional(),
  rebookIntervalDays: z.number().nullable().optional(),
  intakeFormSchema: z.array(intakeFieldSchema).max(25).nullable().optional(),
  reviewsEnabled: z.boolean().optional(),
  status: z.enum(['draft', 'published']).optional(),
})

export const weeklyHourImportRowSchema = z.object({
  tempRef: z.string().min(1).max(128).optional(),
  resourceRef: z.string().min(1).max(128).optional(),
  resourceName: z.string().min(1).max(200).optional(),
  resourceId: z.number().int().positive().optional(),
  weekday: z.number().int().optional(),
  dayOfWeek: z.number().int().optional(),
  startMin: z.number().int().optional(),
  endMin: z.number().int().optional(),
  startTime: z.string().max(16).optional(),
  endTime: z.string().max(16).optional(),
  breakStartMin: z.number().int().nullable().optional(),
  breakEndMin: z.number().int().nullable().optional(),
  breakStartTime: z.string().max(16).nullable().optional(),
  breakEndTime: z.string().max(16).nullable().optional(),
})

export const availabilityExceptionImportRowSchema = z.object({
  tempRef: z.string().min(1).max(128).optional(),
  resourceRef: z.string().min(1).max(128).optional(),
  resourceName: z.string().min(1).max(200).optional(),
  resourceId: z.number().int().positive().optional(),
  date: z.string().min(1).max(32),
  isClosed: z.boolean().optional(),
  kind: z.enum(['CLOSED', 'OVERRIDE']).optional(),
  startMin: z.number().int().nullable().optional(),
  endMin: z.number().int().nullable().optional(),
  startTime: z.string().max(16).nullable().optional(),
  endTime: z.string().max(16).nullable().optional(),
})

export const membershipPlanImportRowSchema = z.object({
  tempRef: z.string().min(1).max(128).optional(),
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  kind: z.enum(['visits', 'discount']),
  grantSource: z.enum(['package', 'subscription']),
  ownerRole: z.enum(['owner', 'performer']).optional(),
  active: z.boolean().optional(),
})

export const catalogImportEntitiesSchema = z.object({
  categories: z.array(categoryImportRowSchema).optional(),
  media: z.array(mediaImportRowSchema).optional(),
  resources: z.array(resourceImportRowSchema).optional(),
  products: z.array(productImportRowSchema).optional(),
  'weekly-hours': z.array(weeklyHourImportRowSchema).optional(),
  'availability-exceptions': z.array(availabilityExceptionImportRowSchema).optional(),
  'membership-plans': z.array(membershipPlanImportRowSchema).optional(),
})

export const catalogImportPlanSchema = z.object({
  schemaVersion: z.literal(CATALOG_PLAN_SCHEMA_VERSION),
  source: z.enum(CATALOG_IMPORT_SOURCE_OPTIONS).optional(),
  priceUnit: priceUnitSchema.optional(),
  entities: catalogImportEntitiesSchema,
})

export const applyBatchRequestSchema = z.object({
  idempotencyKey: z.string().min(1).max(128).optional(),
})

export const publishBatchRequestSchema = z.object({
  activateResources: z.boolean().optional().default(false),
  activateMembershipPlans: z.boolean().optional().default(false),
})

export const rollbackBatchRequestSchema = z.object({
  reason: z.string().max(255).optional(),
})

/** JSON Schema descriptor returned by GET /api/admin/catalog/schema */
export function buildCatalogJsonSchema(): Record<string, unknown> {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'UndresellerCatalogImportPlan',
    schemaVersion: CATALOG_PLAN_SCHEMA_VERSION,
    currency: 'USD',
    priceStorage: 'integer_cents_usd',
    limits: {
      maxRowsPerBatch: 2000,
      maxPayloadBytes: 5 * 1024 * 1024,
      chunkSize: 25,
    },
    entityOrder: [...CATALOG_ENTITY_ORDER],
    auth: {
      planApplyRollback:
        'OWNER session cookie OR OWNER API key (Authorization: Bearer <key> or users API-Key <key>)',
      publish:
        'OWNER browser session cookie ONLY (API keys rejected with 403 SESSION_REQUIRED_FOR_PUBLISH)',
    },
    entities: {
      categories: {
        naturalKey: 'slug (auto-transliterated from title if omitted)',
        fields: {
          tempRef: 'string (optional)',
          title: 'string (required)',
          slug: 'string (optional, lowercase ASCII)',
        },
      },
      resources: {
        naturalKey: 'name (trimmed exact match)',
        forbiddenFields: ['feedTokenVersion'],
        forcedDefaultsOnImport: { active: false },
        fields: {
          tempRef: 'string (optional)',
          name: 'string (required)',
          active: 'boolean (forced false during import; activate via publish)',
        },
      },
      products: {
        naturalKey: 'slug (auto-transliterated from title if omitted)',
        forcedDefaultsOnImport: { _status: 'draft' },
        fields: {
          tempRef: 'string (optional)',
          title: 'string (required)',
          slug: 'string (optional)',
          descriptionMarkdown: 'string Markdown (sanitized to Lexical)',
          categorySlugs: 'string[]',
          categoryRefs: 'string[] (tempRef)',
          priceInUSD: 'integer USD cents (or decimal USD string/number when priceUnit="major_usd")',
          priceUnit: '"major_usd" | "minor_cents"',
          bookable: 'boolean',
          addOn: 'boolean (free add-on with price=0 & duration=0 allowed)',
          durationMin: 'integer >= 5 (or >= 0 for addOn=true)',
          bufferBeforeMin: 'integer >= 0',
          bufferAfterMin: 'integer >= 0',
          paymentMode: '"NONE" | "FULL_PREPAYMENT" | "DEPOSIT" (aliases: "ON_SITE", "FULL")',
          depositAmount: 'integer cents; required > 0 and <= priceInUSD when paymentMode="DEPOSIT"',
          cancellationCutoffHours: 'integer 0..168 (alias: cutoffMin in minutes)',
          rebookIntervalDays: 'integer 0..365',
          intakeFormSchema: 'IntakeFieldDef[] (max 20, types: text|textarea|select|checkbox|number|date)',
          reviewsEnabled: 'boolean',
        },
      },
      'weekly-hours': {
        naturalKey: '(resourceRef|resourceName|resourceId, weekday, startMin, endMin)',
        fields: {
          resourceRef: 'string (tempRef)',
          resourceName: 'string',
          resourceId: 'integer',
          weekday: 'ISO integer 1 (Mon) .. 7 (Sun) (alias: dayOfWeek 0=Sun..6=Sat)',
          startMin: 'integer 0..1440 (alias: startTime "HH:MM")',
          endMin: 'integer 0..1440 > startMin (alias: endTime "HH:MM")',
          breakStartMin: 'integer 0..1440 (alias: breakStartTime "HH:MM")',
          breakEndMin: 'integer 0..1440 > breakStartMin (alias: breakEndTime "HH:MM")',
        },
      },
      'availability-exceptions': {
        naturalKey: '(resourceRef|resourceName|resourceId, date)',
        fields: {
          resourceRef: 'string (tempRef)',
          resourceName: 'string',
          resourceId: 'integer',
          date: 'YYYY-MM-DD',
          isClosed: 'boolean (alias: kind "CLOSED" | "OVERRIDE")',
          startMin: 'integer 0..1440 when isClosed=false (alias: startTime "HH:MM")',
          endMin: 'integer 0..1440 > startMin when isClosed=false (alias: endTime "HH:MM")',
        },
      },
      'membership-plans': {
        naturalKey: 'title',
        forcedDefaultsOnImport: { active: false },
        hardVeto: 'kind="discount" with grantSource="package" -> DISCOUNT_PACKAGE_INVALID',
        fields: {
          title: 'string (required)',
          description: 'string (optional)',
          kind: '"visits" | "discount"',
          grantSource: '"package" | "subscription"',
          ownerRole: '"owner" | "performer" (default "owner")',
        },
      },
    },
  }
}
