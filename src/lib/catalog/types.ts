import type { IntakeFieldDef } from '@/lib/booking/intakeValidation'

export const CATALOG_PLAN_SCHEMA_VERSION = 1 as const
export const MAX_CATALOG_IMPORT_ROWS = 2000
export const MAX_CATALOG_PAYLOAD_BYTES = 5 * 1024 * 1024 // 5 MB
export const CATALOG_APPLY_CHUNK_SIZE = 25

export type CatalogImportSource = 'csv' | 'xlsx' | 'jsonl' | 'cli' | 'preset' | 'bulk_edit'

export type CatalogImportStatus =
  | 'staging'
  | 'planned'
  | 'applying'
  | 'applied'
  | 'partial'
  | 'failed'
  | 'published'
  | 'rolling_back'
  | 'rolled_back'
  | 'rollback_failed'

export const CATALOG_IMPORT_STATUS_OPTIONS: readonly CatalogImportStatus[] = [
  'staging',
  'planned',
  'applying',
  'applied',
  'partial',
  'failed',
  'published',
  'rolling_back',
  'rolled_back',
  'rollback_failed',
] as const

export const CATALOG_IMPORT_SOURCE_OPTIONS: readonly CatalogImportSource[] = [
  'csv',
  'xlsx',
  'jsonl',
  'cli',
  'preset',
  'bulk_edit',
] as const

export type CatalogEntityType =
  | 'categories'
  | 'media'
  | 'resources'
  | 'products'
  | 'weekly-hours'
  | 'availability-exceptions'
  | 'membership-plans'

export const CATALOG_ENTITY_ORDER: readonly CatalogEntityType[] = [
  'categories',
  'media',
  'resources',
  'products',
  'weekly-hours',
  'availability-exceptions',
  'membership-plans',
] as const

/** Canonical Payload Products.paymentMode values */
export type CanonicalPaymentMode = 'NONE' | 'FULL_PREPAYMENT' | 'DEPOSIT'
/** Accepted import aliases (normalized into CanonicalPaymentMode) */
export type PaymentModeInput = CanonicalPaymentMode | 'ON_SITE' | 'FULL'

export type MembershipKind = 'visits' | 'discount'
export type MembershipGrantSource = 'package' | 'subscription'
export type PriceUnitMode = 'major_usd' | 'minor_cents'
export type ImportAction = 'create' | 'update' | 'noop' | 'error'

export interface CategoryImportRow {
  tempRef?: string
  title: string
  slug?: string
}

export interface MediaImportRow {
  tempRef?: string
  filename: string
  alt?: string
  existingId?: number
}

export interface ResourceImportRow {
  tempRef?: string
  name: string
  active?: boolean
  /** Forbidden — rejected by validator with FORBIDDEN_FIELD_FEED_TOKEN_VERSION */
  feedTokenVersion?: unknown
}

export interface ProductImportRow {
  tempRef?: string
  title: string
  slug?: string
  descriptionMarkdown?: string
  categorySlugs?: string[]
  categoryRefs?: string[]
  priceInUSD?: number | string | null
  priceUnit?: PriceUnitMode
  bookable?: boolean
  addOn?: boolean
  durationMin?: number | null
  bufferBeforeMin?: number | null
  bufferAfterMin?: number | null
  outCallEnabled?: boolean
  paymentMode?: PaymentModeInput | string | null
  depositAmount?: number | string | null
  cancellationCutoffHours?: number | null
  cutoffMin?: number | null
  rebookIntervalDays?: number | null
  intakeFormSchema?: IntakeFieldDef[] | null
  reviewsEnabled?: boolean
  status?: 'draft' | 'published'
}

export interface WeeklyHourImportRow {
  tempRef?: string
  resourceRef?: string
  resourceName?: string
  resourceId?: number
  /** ISO weekday 1 (Mon) .. 7 (Sun) */
  weekday?: number
  /** Legacy alias: 0 (Sun) .. 6 (Sat) converted to ISO 1..7 */
  dayOfWeek?: number
  startMin?: number
  endMin?: number
  /** HH:MM alias converted to minutes from midnight */
  startTime?: string
  endTime?: string
  breakStartMin?: number | null
  breakEndMin?: number | null
  breakStartTime?: string | null
  breakEndTime?: string | null
}

export interface AvailabilityExceptionImportRow {
  tempRef?: string
  resourceRef?: string
  resourceName?: string
  resourceId?: number
  date: string
  isClosed?: boolean
  /** Alias: CLOSED -> isClosed=true, OVERRIDE -> isClosed=false */
  kind?: 'CLOSED' | 'OVERRIDE'
  startMin?: number | null
  endMin?: number | null
  startTime?: string | null
  endTime?: string | null
}

export interface MembershipPlanImportRow {
  tempRef?: string
  title: string
  description?: string
  kind: MembershipKind
  grantSource: MembershipGrantSource
  ownerRole?: 'owner' | 'performer'
  active?: boolean
}

export interface CatalogImportEntities {
  categories?: CategoryImportRow[]
  media?: MediaImportRow[]
  resources?: ResourceImportRow[]
  products?: ProductImportRow[]
  'weekly-hours'?: WeeklyHourImportRow[]
  'availability-exceptions'?: AvailabilityExceptionImportRow[]
  'membership-plans'?: MembershipPlanImportRow[]
}

export interface CatalogImportPlan {
  schemaVersion: 1
  source?: CatalogImportSource
  priceUnit?: PriceUnitMode
  entities: CatalogImportEntities
}

export type CatalogErrorCode =
  | 'EMPTY_IMPORT_PLAN'
  | 'BATCH_LIMIT_EXCEEDED'
  | 'UNSUPPORTED_CURRENCY'
  | 'INVALID_PRICE'
  | 'INVALID_DURATION'
  | 'INVALID_BUFFER'
  | 'INVALID_CUTOFF'
  | 'INVALID_DEPOSIT'
  | 'INVALID_PAYMENT_MODE'
  | 'INVALID_INTAKE_FIELDS'
  | 'INVALID_TIME_RANGE'
  | 'INVALID_DAY_OF_WEEK'
  | 'INVALID_DATE'
  | 'DISCOUNT_PACKAGE_INVALID'
  | 'FORBIDDEN_FIELD_FEED_TOKEN_VERSION'
  | 'UNRESOLVED_TEMP_REF'
  | 'CYCLIC_TEMP_REF'
  | 'DUPLICATE_KEY_IN_PLAN'
  | 'INVALID_SLUG'
  | 'MISSING_REQUIRED_FIELD'
  | 'INVALID_CHUNK_SEQUENCE'
  | 'SCHEMA_VALIDATION_ERROR'
  | 'APPLY_ROW_FAILED'
  | 'PUBLISH_INVARIANT_FAILED'

export type CatalogWarningCode =
  | 'EXISTING_RESERVATIONS_CONFLICT'
  | 'MEDIA_ALT_FALLBACK'
  | 'PUBLISHED_FORCED_TO_DRAFT'
  | 'RESOURCE_FORCED_INACTIVE'
  | 'MEMBERSHIP_FORCED_INACTIVE'
  | 'PARTIAL_ROLLBACK_REFERENCED_ROW'
  | 'UNREFERENCED_MEDIA_SKIPPED'

export interface CatalogRowIssue {
  entity: CatalogEntityType
  rowIndex: number
  key: string
  field?: string
  code: CatalogErrorCode
  message: string
}

export interface CatalogRowWarning {
  entity: CatalogEntityType
  rowIndex: number
  key: string
  code: CatalogWarningCode
  message: string
  affectedCount?: number
}

export interface NormalizedPlanRow {
  entity: CatalogEntityType
  rowIndex: number
  key: string
  tempRef?: string
  action: ImportAction
  existingId?: number
  normalizedData: Record<string, unknown>
}

export interface EntityDiffCounts {
  create: number
  update: number
  noop: number
  error: number
}

export interface CatalogPlanSummary {
  totalRows: number
  create: number
  update: number
  noop: number
  error: number
  byEntity: Record<CatalogEntityType, EntityDiffCounts>
}

export interface RollbackRecord {
  entity: CatalogEntityType
  docId: number
  key: string
  operation: 'created' | 'updated'
  before: Record<string, unknown> | null
}

export interface PartialRollbackWarning {
  entity: CatalogEntityType
  docId: number
  key: string
  reason: string
  fallbackAction: 'drafted' | 'deactivated'
}

export interface CatalogBatchReport {
  batchId: number
  status: CatalogImportStatus
  source: CatalogImportSource
  idempotencyKey: string | null
  payloadSha256: string | null
  totalRows: number
  processedRows: number
  createdCount: number
  updatedCount: number
  skippedCount: number
  failedCount: number
  summary: CatalogPlanSummary
  errors: CatalogRowIssue[]
  warnings: CatalogRowWarning[]
  partialRollbackWarnings?: PartialRollbackWarning[]
  createdAt?: string
  updatedAt?: string
  appliedAt?: string | null
  publishedAt?: string | null
  rolledBackAt?: string | null
}

export interface ReadinessCheckItem {
  id: 'shop_timezone' | 'published_bookable_service' | 'active_resource_with_hours' | 'valid_deposit_products'
  passed: boolean
  labelKey: string
  detail: string
  fixHref: string
}

export interface ReadinessReport {
  ready: boolean
  completedCount: number
  totalChecks: number
  checks: ReadinessCheckItem[]
}
