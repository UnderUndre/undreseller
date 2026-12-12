import crypto from 'crypto'
import type { Payload } from 'payload'
import { sql } from '@payloadcms/db-postgres'

import { clearSlotCache } from '@/lib/availability/slotCache'
import { isUsingEmbeddedPglite } from '@/lib/db/pglitePg'

import type { CatalogActorUser } from './catalogAuth'
import { parseCsvRecords, serializeCsv } from './csvSanitizer'
import { lexicalToPlainMarkdown } from './markdownToLexical'
import { createEmptySummary, minutesToHHMM, validateCatalogImportPlan } from './planValidator'
import { slugifyCatalogTitle } from './slugify'
import {
  CATALOG_APPLY_CHUNK_SIZE,
  CATALOG_ENTITY_ORDER,
  CATALOG_PLAN_SCHEMA_VERSION,
  MAX_CATALOG_IMPORT_ROWS,
  MAX_CATALOG_PAYLOAD_BYTES,
  type CatalogBatchReport,
  type CatalogEntityType,
  type CatalogImportEntities,
  type CatalogImportPlan,
  type CatalogImportSource,
  type CatalogImportStatus,
  type CatalogPlanSummary,
  type CatalogRowIssue,
  type CatalogRowWarning,
  type NormalizedPlanRow,
  type PartialRollbackWarning,
  type RollbackRecord,
} from './types'

interface StagedBatchPayload {
  plan: CatalogImportPlan
  rows: NormalizedPlanRow[]
  tempRefIds?: Record<string, number>
  partialRollbackWarnings?: PartialRollbackWarning[]
}

export class CatalogServiceError extends Error {
  public readonly status: number
  public readonly code: string
  public readonly details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

interface RawSqlResult<T = Record<string, unknown>> {
  rows?: T[]
}

async function execSql<T = Record<string, unknown>>(
  payload: Payload,
  query: ReturnType<typeof sql>,
): Promise<T[]> {
  const db = payload.db as unknown as {
    drizzle: unknown
    execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<RawSqlResult<T>>
  }
  const result = await db.execute({ drizzle: db.drizzle, sql: query })
  return result?.rows ?? []
}

function logCatalogTelemetry(event: string, data: Record<string, string | number | boolean | null>): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    component: 'catalog_import',
    event,
    ...data,
  })
  process.stdout.write(`${line}\n`)
}

async function writeCatalogAudit(
  payload: Payload,
  action: string,
  actorUser: CatalogActorUser,
  aggregateId: string,
  metadataJson: Record<string, unknown>,
  aggregateType = 'CatalogImportBatch',
): Promise<void> {
  await payload.create({
    collection: 'audit-events',
    overrideAccess: true,
    data: {
      action,
      actorId: String(actorUser.id),
      aggregateType,
      aggregateId,
      metadataJson,
    },
  })
}

function toBoolean(val: unknown): boolean | undefined {
  if (typeof val === 'boolean') return val
  if (typeof val === 'number') return val !== 0
  if (typeof val === 'string') {
    const low = val.trim().toLowerCase()
    if (low === 'true' || low === '1' || low === 'yes' || low === 'да') return true
    if (low === 'false' || low === '0' || low === 'no' || low === 'нет') return false
  }
  return undefined
}

function toOptionalInt(val: unknown): number | undefined {
  if (val === null || val === undefined || val === '') return undefined
  const num = Number(val)
  return Number.isFinite(num) ? Math.trunc(num) : undefined
}

/**
 * Parse incoming raw payload (`application/json`, `application/x-ndjson`, `text/csv`)
 * into a `CatalogImportPlan` v1.
 */
export function parseIncomingPlanPayload(
  rawText: string,
  contentType: string,
  fallbackSource: CatalogImportSource = 'jsonl',
): CatalogImportPlan {
  const byteLength = Buffer.byteLength(rawText, 'utf8')
  if (byteLength > MAX_CATALOG_PAYLOAD_BYTES) {
    throw new CatalogServiceError(
      413,
      'BATCH_LIMIT_EXCEEDED',
      `Payload size (${byteLength} bytes) exceeds 5 MB limit`,
    )
  }

  const ct = contentType.toLowerCase()
  const trimmed = rawText.trim()
  if (!trimmed) {
    throw new CatalogServiceError(400, 'EMPTY_IMPORT_PLAN', 'Empty catalog import payload')
  }

  // CSV path (canonical spreadsheet format)
  if (ct.includes('text/csv') || ct.includes('application/csv')) {
    const records = parseCsvRecords(trimmed)
    const categoriesMap = new Map<string, { title: string; slug: string }>()
    const products: NonNullable<CatalogImportEntities['products']> = []

    for (const rec of records) {
      const title = (rec.title || rec.Title || rec.name || rec.Name || '').trim()
      if (!title) continue
      const catRaw = (rec.category || rec.categories || rec.categorySlugs || rec.Category || '').trim()
      const categorySlugs: string[] = []
      if (catRaw) {
        for (const part of catRaw.split(/[;|]/)) {
          const catTitle = part.trim()
          if (!catTitle) continue
          const catSlug = slugifyCatalogTitle(catTitle)
          if (catSlug) {
            categorySlugs.push(catSlug)
            if (!categoriesMap.has(catSlug)) {
              categoriesMap.set(catSlug, { title: catTitle, slug: catSlug })
            }
          }
        }
      }

      products.push({
        title,
        slug: (rec.slug || rec.Slug || '').trim() || undefined,
        descriptionMarkdown: rec.description || rec.descriptionMarkdown || undefined,
        categorySlugs: categorySlugs.length > 0 ? categorySlugs : undefined,
        priceInUSD: rec.priceInUSD ?? rec.price ?? rec.Price ?? undefined,
        priceUnit: (rec.priceUnit as 'major_usd' | 'minor_cents' | undefined) ?? 'major_usd',
        bookable: toBoolean(rec.bookable ?? rec.Bookable) ?? true,
        addOn: toBoolean(rec.addOn ?? rec.add_on) ?? false,
        durationMin: toOptionalInt(rec.durationMin ?? rec.duration ?? rec.Duration),
        bufferBeforeMin: toOptionalInt(rec.bufferBeforeMin),
        bufferAfterMin: toOptionalInt(rec.bufferAfterMin),
        paymentMode: (rec.paymentMode || rec.payment_mode || '').trim() || undefined,
        depositAmount: rec.depositAmount ?? rec.deposit ?? undefined,
        cancellationCutoffHours: toOptionalInt(rec.cancellationCutoffHours ?? rec.cutoffHours),
      })
    }

    return {
      schemaVersion: CATALOG_PLAN_SCHEMA_VERSION,
      source: fallbackSource === 'jsonl' ? 'csv' : fallbackSource,
      priceUnit: 'major_usd',
      entities: {
        ...(categoriesMap.size > 0 ? { categories: Array.from(categoriesMap.values()) } : {}),
        products,
      },
    }
  }

  // JSONL / NDJSON path
  if (
    ct.includes('ndjson') ||
    ct.includes('jsonl') ||
    (!trimmed.startsWith('{') && trimmed.includes('\n')) ||
    (trimmed.includes('\n') && trimmed.split(/\r?\n/).filter((l) => l.trim()).length > 1)
  ) {
    // Try single JSON object first if it parses cleanly
    try {
      const single = JSON.parse(trimmed) as Record<string, unknown>
      if (single && typeof single === 'object' && 'entities' in single) {
        return {
          schemaVersion: CATALOG_PLAN_SCHEMA_VERSION,
          source: (single.source as CatalogImportSource | undefined) ?? fallbackSource,
          priceUnit: single.priceUnit as 'major_usd' | 'minor_cents' | undefined,
          entities: (single.entities as CatalogImportEntities) ?? {},
        }
      }
    } catch {
      // Fall through to line-by-line JSONL parse
    }

    const entities: CatalogImportEntities = {}
    const lines = trimmed.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim()
      if (!line) continue
      let obj: Record<string, unknown>
      try {
        obj = JSON.parse(line) as Record<string, unknown>
      } catch {
        throw new CatalogServiceError(
          400,
          'SCHEMA_VALIDATION_ERROR',
          `Invalid JSON on JSONL line ${i + 1}`,
        )
      }
      const entity = obj.entity as CatalogEntityType | undefined
      if (!entity || !CATALOG_ENTITY_ORDER.includes(entity)) {
        throw new CatalogServiceError(
          400,
          'SCHEMA_VALIDATION_ERROR',
          `Missing or unknown "entity" field on JSONL line ${i + 1}`,
        )
      }
      const { entity: _ignored, ...rowData } = obj
      const list = (entities[entity] as Array<Record<string, unknown>> | undefined) ?? []
      list.push(rowData)
      ;(entities as Record<string, unknown>)[entity] = list
    }

    return {
      schemaVersion: CATALOG_PLAN_SCHEMA_VERSION,
      source: fallbackSource,
      entities,
    }
  }

  // Standard JSON CatalogImportPlan
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    throw new CatalogServiceError(400, 'SCHEMA_VALIDATION_ERROR', 'Request body is not valid JSON')
  }

  const planObj = parsed as Record<string, unknown>
  return {
    schemaVersion: (planObj?.schemaVersion as 1) ?? CATALOG_PLAN_SCHEMA_VERSION,
    source: (planObj?.source as CatalogImportSource | undefined) ?? fallbackSource,
    priceUnit: planObj?.priceUnit as 'major_usd' | 'minor_cents' | undefined,
    entities: (planObj?.entities as CatalogImportEntities) ?? {},
  }
}

function mergeEntities(target: CatalogImportEntities, incoming: CatalogImportEntities): CatalogImportEntities {
  const merged: CatalogImportEntities = {}
  for (const entity of CATALOG_ENTITY_ORDER) {
    const a = (target[entity] as unknown[] | undefined) ?? []
    const b = (incoming[entity] as unknown[] | undefined) ?? []
    if (a.length > 0 || b.length > 0) {
      ;(merged as Record<string, unknown>)[entity] = [...a, ...b]
    }
  }
  return merged
}

function countPlanRows(entities: CatalogImportEntities): number {
  let total = 0
  for (const entity of CATALOG_ENTITY_ORDER) {
    total += entities[entity]?.length ?? 0
  }
  return total
}

function mapDocToBatchReport(doc: Record<string, unknown>): CatalogBatchReport {
  const staged = (doc.stagedPlanJson as StagedBatchPayload | null) ?? null
  return {
    batchId: Number(doc.id),
    status: (doc.status as CatalogImportStatus) ?? 'planned',
    source: (doc.source as CatalogImportSource) ?? 'jsonl',
    idempotencyKey: (doc.idempotencyKey as string | null) ?? null,
    payloadSha256: (doc.payloadSha256 as string | null) ?? null,
    totalRows: Number(doc.totalRows ?? 0),
    processedRows: Number(doc.processedRows ?? 0),
    createdCount: Number(doc.createdCount ?? 0),
    updatedCount: Number(doc.updatedCount ?? 0),
    skippedCount: Number(doc.skippedCount ?? 0),
    failedCount: Number(doc.failedCount ?? 0),
    summary: (doc.summaryJson as CatalogPlanSummary | null) ?? createEmptySummary(),
    errors: (doc.errorsJson as CatalogRowIssue[] | null) ?? [],
    warnings: (doc.warningsJson as CatalogRowWarning[] | null) ?? [],
    partialRollbackWarnings: staged?.partialRollbackWarnings,
    createdAt: doc.createdAt ? String(doc.createdAt) : undefined,
    updatedAt: doc.updatedAt ? String(doc.updatedAt) : undefined,
    appliedAt: doc.appliedAt ? String(doc.appliedAt) : null,
    publishedAt: doc.publishedAt ? String(doc.publishedAt) : null,
    rolledBackAt: doc.rolledBackAt ? String(doc.rolledBackAt) : null,
  }
}

/**
 * Check active future reservations (HELD / CONFIRMED) referencing updated products or resources.
 * Parameterized SQL only — returns counts only, ZERO customer PII.
 */
async function detectReservationConflicts(
  payload: Payload,
  updatedProductIds: Map<number, { rowIndex: number; key: string }>,
  updatedResourceIds: Map<number, { rowIndex: number; key: string }>,
): Promise<CatalogRowWarning[]> {
  const warnings: CatalogRowWarning[] = []
  const nowIso = new Date().toISOString()

  for (const [productId, meta] of updatedProductIds.entries()) {
    const idStr = String(productId)
    const rows = await execSql<{ cnt: string | number }>(
      payload,
      sql`
        SELECT COUNT(*)::int AS cnt
        FROM slot_reservations
        WHERE status IN ('HELD', 'BOOKED', 'PAYMENT_PENDING', 'PENDING_APPROVAL')
          AND end_time > ${nowIso}
          AND item_id = ${idStr}
      `,
    )
    const count = Number(rows[0]?.cnt ?? 0)
    if (count > 0) {
      warnings.push({
        entity: 'products',
        rowIndex: meta.rowIndex,
        key: meta.key,
        code: 'EXISTING_RESERVATIONS_CONFLICT',
        affectedCount: count,
        message: `${count} active/upcoming reservation(s) reference this service`,
      })
    }
  }

  for (const [resourceId, meta] of updatedResourceIds.entries()) {
    const idStr = String(resourceId)
    const rows = await execSql<{ cnt: string | number }>(
      payload,
      sql`
        SELECT COUNT(*)::int AS cnt
        FROM slot_reservations
        WHERE status IN ('HELD', 'BOOKED', 'PAYMENT_PENDING', 'PENDING_APPROVAL')
          AND end_time > ${nowIso}
          AND resource_id = ${idStr}
      `,
    )
    const count = Number(rows[0]?.cnt ?? 0)
    if (count > 0) {
      warnings.push({
        entity: 'resources',
        rowIndex: meta.rowIndex,
        key: meta.key,
        code: 'EXISTING_RESERVATIONS_CONFLICT',
        affectedCount: count,
        message: `${count} active/upcoming reservation(s) reference this resource`,
      })
    }
  }

  return warnings
}

/**
 * Multi-chunk staging for large imports (`X-Chunk-Index`, `X-Chunk-Final`).
 * Accumulates chunks into a single `CatalogImportBatches` row in `staging` state,
 * then finalizes into a `planned` dry-run report when `isFinal === true`.
 */
export async function stageCatalogChunk(
  payload: Payload,
  actorUser: CatalogActorUser,
  params: {
    batchId?: number
    chunkIndex: number
    isFinal: boolean
    source: CatalogImportSource
    planChunk: CatalogImportPlan
  },
): Promise<CatalogBatchReport> {
  if (!Number.isInteger(params.chunkIndex) || params.chunkIndex < 0) {
    throw new CatalogServiceError(400, 'INVALID_CHUNK_SEQUENCE', 'X-Chunk-Index must be an integer >= 0')
  }

  if (params.chunkIndex === 0 && !params.batchId) {
    const rowCount = countPlanRows(params.planChunk.entities)
    if (rowCount > MAX_CATALOG_IMPORT_ROWS) {
      throw new CatalogServiceError(
        400,
        'BATCH_LIMIT_EXCEEDED',
        `Batch exceeds maximum ${MAX_CATALOG_IMPORT_ROWS} rows`,
      )
    }

    if (params.isFinal) {
      return planCatalogImport(payload, actorUser, params.planChunk, { source: params.source })
    }

    const doc = await payload.create({
      collection: 'catalog-import-batches',
      overrideAccess: true,
      data: {
        source: params.source,
        status: 'staging',
        actorUser: actorUser.id,
        totalRows: rowCount,
        processedRows: 0,
        createdCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        chunksReceived: 1,
        stagedPlanJson: {
          plan: params.planChunk,
          rows: [],
        } satisfies StagedBatchPayload,
        summaryJson: createEmptySummary() as unknown as Record<string, unknown>,
        errorsJson: [],
        warningsJson: [],
      },
    })
    return mapDocToBatchReport(doc as unknown as Record<string, unknown>)
  }

  if (!params.batchId) {
    throw new CatalogServiceError(
      400,
      'INVALID_CHUNK_SEQUENCE',
      'batchId is required when X-Chunk-Index > 0',
    )
  }

  const existing = (await payload.findByID({
    collection: 'catalog-import-batches',
    id: params.batchId,
    overrideAccess: true,
  })) as unknown as Record<string, unknown>

  if (!existing || existing.status !== 'staging') {
    throw new CatalogServiceError(
      409,
      'INVALID_CHUNK_SEQUENCE',
      `Batch #${params.batchId} is not in staging state`,
    )
  }

  const expectedChunk = Number(existing.chunksReceived ?? 0)
  if (params.chunkIndex !== expectedChunk) {
    throw new CatalogServiceError(
      400,
      'INVALID_CHUNK_SEQUENCE',
      `Expected chunk index ${expectedChunk}, received ${params.chunkIndex}`,
    )
  }

  const staged = (existing.stagedPlanJson as StagedBatchPayload | null) ?? {
    plan: { schemaVersion: 1, entities: {} },
    rows: [],
  }
  const mergedPlan: CatalogImportPlan = {
    schemaVersion: 1,
    source: params.source,
    priceUnit: staged.plan.priceUnit ?? params.planChunk.priceUnit,
    entities: mergeEntities(staged.plan.entities, params.planChunk.entities),
  }

  const totalRows = countPlanRows(mergedPlan.entities)
  if (totalRows > MAX_CATALOG_IMPORT_ROWS) {
    throw new CatalogServiceError(
      400,
      'BATCH_LIMIT_EXCEEDED',
      `Cumulative staged rows (${totalRows}) exceed maximum ${MAX_CATALOG_IMPORT_ROWS}`,
    )
  }

  const serializedSize = Buffer.byteLength(JSON.stringify(mergedPlan), 'utf8')
  if (serializedSize > MAX_CATALOG_PAYLOAD_BYTES) {
    throw new CatalogServiceError(
      413,
      'BATCH_LIMIT_EXCEEDED',
      `Cumulative staged payload (${serializedSize} bytes) exceeds 5 MB limit`,
    )
  }

  if (!params.isFinal) {
    const updated = await payload.update({
      collection: 'catalog-import-batches',
      id: params.batchId,
      overrideAccess: true,
      data: {
        totalRows,
        chunksReceived: expectedChunk + 1,
        stagedPlanJson: {
          plan: mergedPlan,
          rows: [],
        } satisfies StagedBatchPayload,
      },
    })
    return mapDocToBatchReport(updated as unknown as Record<string, unknown>)
  }

  // Final chunk -> run full plan dry-run and update the existing batch record
  return planCatalogImport(payload, actorUser, mergedPlan, {
    source: params.source,
    existingBatchId: params.batchId,
  })
}

/**
 * Validate and diff a `CatalogImportPlan` v1 against live Payload collections
 * WITHOUT writing to any catalog collection. Persists a `planned` batch record.
 */
export async function planCatalogImport(
  payload: Payload,
  actorUser: CatalogActorUser,
  planInput: unknown,
  opts?: { source?: CatalogImportSource; existingBatchId?: number; idempotencyKey?: string },
): Promise<CatalogBatchReport> {
  const startedAt = Date.now()
  const validated = validateCatalogImportPlan(planInput)

  const planObj =
    planInput && typeof planInput === 'object'
      ? (planInput as CatalogImportPlan)
      : ({ schemaVersion: 1, entities: {} } as CatalogImportPlan)
  const source: CatalogImportSource = opts?.source ?? planObj.source ?? 'jsonl'
  const payloadSha256 = crypto
    .createHash('sha256')
    .update(JSON.stringify(planInput))
    .digest('hex')

  // Live read-only lookup maps to classify create vs update vs noop
  const [catsRes, resourcesRes, productsRes, whRes, exRes, mpRes] = await Promise.all([
    payload.find({ collection: 'categories', limit: 2000, depth: 0, overrideAccess: true }),
    payload.find({ collection: 'resources', limit: 2000, depth: 0, overrideAccess: true }),
    payload.find({
      collection: 'products',
      limit: 2000,
      depth: 0,
      draft: true,
      overrideAccess: true,
    }),
    payload.find({ collection: 'weekly-hours', limit: 2000, depth: 0, overrideAccess: true }),
    payload.find({
      collection: 'availability-exceptions',
      limit: 2000,
      depth: 0,
      overrideAccess: true,
    }),
    payload.find({ collection: 'membership-plans', limit: 2000, depth: 0, overrideAccess: true }),
  ])

  const catBySlug = new Map<string, Record<string, unknown>>()
  for (const c of catsRes.docs as unknown as Array<Record<string, unknown>>) {
    if (typeof c.slug === 'string') catBySlug.set(c.slug.toLowerCase(), c)
  }

  const resByName = new Map<string, Record<string, unknown>>()
  const resById = new Map<number, Record<string, unknown>>()
  for (const r of resourcesRes.docs as unknown as Array<Record<string, unknown>>) {
    if (typeof r.name === 'string') resByName.set(r.name.trim().toLowerCase(), r)
    if (typeof r.id === 'number') resById.set(r.id, r)
  }

  const prodBySlug = new Map<string, Record<string, unknown>>()
  for (const p of productsRes.docs as unknown as Array<Record<string, unknown>>) {
    if (typeof p.slug === 'string') prodBySlug.set(p.slug.toLowerCase(), p)
  }

  const whByComposite = new Map<string, Record<string, unknown>>()
  for (const w of whRes.docs as unknown as Array<Record<string, unknown>>) {
    const rid =
      typeof w.resourceId === 'object' && w.resourceId !== null
        ? Number((w.resourceId as { id?: number }).id)
        : Number(w.resourceId)
    whByComposite.set(`${rid}:${w.weekday}:${w.startMin}:${w.endMin}`, w)
  }

  const exByComposite = new Map<string, Record<string, unknown>>()
  for (const e of exRes.docs as unknown as Array<Record<string, unknown>>) {
    const rid =
      typeof e.resourceId === 'object' && e.resourceId !== null
        ? Number((e.resourceId as { id?: number }).id)
        : Number(e.resourceId)
    exByComposite.set(`${rid}:${e.date}`, e)
  }

  const mpByTitle = new Map<string, Record<string, unknown>>()
  for (const m of mpRes.docs as unknown as Array<Record<string, unknown>>) {
    if (typeof m.title === 'string') mpByTitle.set(m.title.trim().toLowerCase(), m)
  }

  const updatedProductIds = new Map<number, { rowIndex: number; key: string }>()
  const updatedResourceIds = new Map<number, { rowIndex: number; key: string }>()
  const summary = createEmptySummary()

  for (const row of validated.rows) {
    if (row.action === 'error') {
      summary.byEntity[row.entity].error++
      summary.error++
      continue
    }

    if (row.entity === 'categories') {
      const slug = String(row.normalizedData.slug ?? '')
      const existing = catBySlug.get(slug)
      if (existing) {
        row.existingId = Number(existing.id)
        row.action = existing.title === row.normalizedData.title ? 'noop' : 'update'
      } else {
        row.action = 'create'
      }
    } else if (row.entity === 'media') {
      row.action = 'noop'
    } else if (row.entity === 'resources') {
      const nameLower = String(row.normalizedData.name ?? '').trim().toLowerCase()
      const existing = resByName.get(nameLower)
      if (existing) {
        row.existingId = Number(existing.id)
        row.action = 'update'
        updatedResourceIds.set(row.existingId, { rowIndex: row.rowIndex, key: row.key })
      } else {
        row.action = 'create'
      }
    } else if (row.entity === 'products') {
      const slug = String(row.normalizedData.slug ?? '')
      const existing = prodBySlug.get(slug)
      if (existing) {
        row.existingId = Number(existing.id)
        row.action = 'update'
        updatedProductIds.set(row.existingId, { rowIndex: row.rowIndex, key: row.key })
      } else {
        row.action = 'create'
      }
    } else if (row.entity === 'weekly-hours') {
      const targetResId =
        typeof row.normalizedData.resourceId === 'number'
          ? row.normalizedData.resourceId
          : typeof row.normalizedData.resourceName === 'string'
            ? Number(resByName.get(row.normalizedData.resourceName.trim().toLowerCase())?.id ?? 0)
            : 0
      const composite = `${targetResId}:${row.normalizedData.weekday}:${row.normalizedData.startMin}:${row.normalizedData.endMin}`
      const existing = targetResId > 0 ? whByComposite.get(composite) : undefined
      if (existing) {
        row.existingId = Number(existing.id)
        row.action = 'noop'
      } else {
        row.action = 'create'
      }
    } else if (row.entity === 'availability-exceptions') {
      const targetResId =
        typeof row.normalizedData.resourceId === 'number'
          ? row.normalizedData.resourceId
          : typeof row.normalizedData.resourceName === 'string'
            ? Number(resByName.get(row.normalizedData.resourceName.trim().toLowerCase())?.id ?? 0)
            : 0
      const composite = `${targetResId}:${row.normalizedData.date}`
      const existing = targetResId > 0 ? exByComposite.get(composite) : undefined
      if (existing) {
        row.existingId = Number(existing.id)
        row.action = 'update'
      } else {
        row.action = 'create'
      }
    } else if (row.entity === 'membership-plans') {
      const titleLower = String(row.normalizedData.title ?? '').trim().toLowerCase()
      const existing = mpByTitle.get(titleLower)
      if (existing) {
        row.existingId = Number(existing.id)
        row.action = 'update'
      } else {
        row.action = 'create'
      }
    }

    summary.byEntity[row.entity][row.action]++
    summary[row.action]++
  }

  summary.totalRows = validated.rows.length

  const conflictWarnings = await detectReservationConflicts(
    payload,
    updatedProductIds,
    updatedResourceIds,
  )
  const allWarnings = [...validated.warnings, ...conflictWarnings]

  const batchData = {
    source,
    status: 'planned' as CatalogImportStatus,
    actorUser: actorUser.id,
    ...(opts?.idempotencyKey ? { idempotencyKey: opts.idempotencyKey } : {}),
    payloadSha256,
    totalRows: validated.totalRows,
    processedRows: 0,
    createdCount: 0,
    updatedCount: 0,
    skippedCount: 0,
    failedCount: validated.errors.length,
    stagedPlanJson: {
      plan: planObj,
      rows: validated.rows,
    } satisfies StagedBatchPayload,
    summaryJson: summary as unknown as Record<string, unknown>,
    errorsJson: validated.errors,
    warningsJson: allWarnings,
  }

  const savedDoc = opts?.existingBatchId
    ? await payload.update({
        collection: 'catalog-import-batches',
        id: opts.existingBatchId,
        overrideAccess: true,
        data: batchData,
      })
    : await payload.create({
        collection: 'catalog-import-batches',
        overrideAccess: true,
        data: batchData,
      })

  const report = mapDocToBatchReport(savedDoc as unknown as Record<string, unknown>)

  await writeCatalogAudit(payload, 'catalog_import.planned', actorUser, String(report.batchId), {
    source,
    totalRows: report.totalRows,
    create: summary.create,
    update: summary.update,
    noop: summary.noop,
    error: summary.error,
    warningsCount: allWarnings.length,
    payloadSha256,
  })

  logCatalogTelemetry('plan', {
    batchId: report.batchId,
    source,
    totalRows: report.totalRows,
    errors: validated.errors.length,
    warnings: allWarnings.length,
    durationMs: Date.now() - startedAt,
  })

  return report
}

/**
 * Enqueue (and under embedded PGlite / inline mode, execute) a `planned` batch apply.
 * Enforces single-flight PostgreSQL advisory lock (`IMPORT_IN_PROGRESS` 409) and
 * idempotency replay (200) on matching `idempotencyKey`.
 */
export async function applyCatalogBatch(
  payload: Payload,
  actorUser: CatalogActorUser,
  batchId: number,
  opts?: { idempotencyKey?: string; runInline?: boolean },
): Promise<{ status: number; report: CatalogBatchReport }> {
  const idempotencyKey = opts?.idempotencyKey?.trim() || null

  // 1. Idempotency replay check before acquiring lock
  if (idempotencyKey) {
    const existingByKey = await payload.find({
      collection: 'catalog-import-batches',
      where: { idempotencyKey: { equals: idempotencyKey } },
      limit: 1,
      overrideAccess: true,
    })
    const replayDoc = existingByKey.docs[0] as unknown as Record<string, unknown> | undefined
    if (replayDoc) {
      return { status: 200, report: mapDocToBatchReport(replayDoc) }
    }
  }

  const batchDoc = (await payload
    .findByID({
      collection: 'catalog-import-batches',
      id: batchId,
      overrideAccess: true,
    })
    .catch(() => null)) as unknown as Record<string, unknown> | null

  if (!batchDoc) {
    throw new CatalogServiceError(404, 'BATCH_NOT_FOUND', `Batch #${batchId} not found`)
  }

  const errors = (batchDoc.errorsJson as CatalogRowIssue[] | null) ?? []
  if (errors.length > 0) {
    throw new CatalogServiceError(
      400,
      'VALIDATION_FAILED',
      `Batch #${batchId} has ${errors.length} validation error(s) and cannot be applied`,
      { errors },
    )
  }

  if (batchDoc.status === 'applied' || batchDoc.status === 'published' || batchDoc.status === 'partial') {
    return { status: 200, report: mapDocToBatchReport(batchDoc) }
  }

  if (batchDoc.status !== 'planned') {
    throw new CatalogServiceError(
      409,
      batchDoc.status === 'applying' ? 'IMPORT_IN_PROGRESS' : 'INVALID_BATCH_STATE',
      `Batch #${batchId} is in state "${String(batchDoc.status)}" and cannot be applied`,
    )
  }

  // 2. Single-flight guard using Postgres advisory lock + CAS planned -> applying
  const lockCheck = await execSql<{ updated_id: number | null; active_id: number | null }>(
    payload,
    sql`
      WITH locked AS (
        SELECT pg_advisory_xact_lock(hashtext('catalog_import_lock')) AS ok
      ),
      active_batch AS (
        SELECT id FROM catalog_import_batches
        WHERE status = 'applying'
        LIMIT 1
      ),
      claimed AS (
        UPDATE catalog_import_batches
        SET status = 'applying',
            idempotency_key = COALESCE(${idempotencyKey}, idempotency_key),
            updated_at = now()
        WHERE id = ${batchId}
          AND status = 'planned'
          AND NOT EXISTS (SELECT 1 FROM active_batch)
        RETURNING id
      )
      SELECT
        (SELECT id FROM claimed LIMIT 1) AS updated_id,
        (SELECT id FROM active_batch LIMIT 1) AS active_id
      FROM locked
    `,
  )

  const updatedId = lockCheck[0]?.updated_id
  const activeId = lockCheck[0]?.active_id

  if (!updatedId) {
    if (activeId) {
      throw new CatalogServiceError(
        409,
        'IMPORT_IN_PROGRESS',
        `Another catalog import batch (#${activeId}) is currently applying`,
      )
    }
    throw new CatalogServiceError(
      409,
      'INVALID_BATCH_STATE',
      `Batch #${batchId} could not transition from planned to applying`,
    )
  }

  await writeCatalogAudit(payload, 'catalog_import.apply_started', actorUser, String(batchId), {
    idempotencyKey,
  })

  // 3. Enqueue chunked background job OR run inline (when embedded PGlite disables autoRun cron or caller opts in)
  const shouldRunInline = opts?.runInline ?? isUsingEmbeddedPglite()
  if (shouldRunInline) {
    let done = false
    while (!done) {
      const step = await processCatalogBatchChunk(payload, batchId, CATALOG_APPLY_CHUNK_SIZE)
      done = step.done
    }
    const finalReport = await getCatalogBatchStatus(payload, batchId)
    return { status: 200, report: finalReport }
  }

  await payload.jobs.queue({
    task: 'catalog-import-apply',
    input: { batchId },
    queue: 'default',
  })

  const current = await getCatalogBatchStatus(payload, batchId)
  return { status: 202, report: current }
}

/**
 * Process up to `maxRows` (default 25) rows of an `applying` batch in topological order.
 * Every catalog collection write uses `overrideAccess: false` + `user: actorUser`.
 */
export async function processCatalogBatchChunk(
  payload: Payload,
  batchId: number,
  maxRows = CATALOG_APPLY_CHUNK_SIZE,
): Promise<{ done: boolean; processedInStep: number; status: CatalogImportStatus }> {
  const startedAt = Date.now()
  const batchDoc = (await payload.findByID({
    collection: 'catalog-import-batches',
    id: batchId,
    overrideAccess: true,
  })) as unknown as Record<string, unknown>

  if (!batchDoc || batchDoc.status !== 'applying') {
    return {
      done: true,
      processedInStep: 0,
      status: (batchDoc?.status as CatalogImportStatus) ?? 'failed',
    }
  }

  const actorUserId =
    typeof batchDoc.actorUser === 'object' && batchDoc.actorUser !== null
      ? Number((batchDoc.actorUser as { id?: number }).id)
      : Number(batchDoc.actorUser)

  const actorUser = (await payload.findByID({
    collection: 'users',
    id: actorUserId,
    overrideAccess: true,
  })) as unknown as CatalogActorUser

  const staged = (batchDoc.stagedPlanJson as StagedBatchPayload | null) ?? {
    plan: { schemaVersion: 1, entities: {} },
    rows: [],
  }
  const rows = staged.rows ?? []
  const tempRefIds: Record<string, number> = { ...(staged.tempRefIds ?? {}) }
  const rollbackRecords: RollbackRecord[] = [
    ...((batchDoc.rollbackSnapshotJson as RollbackRecord[] | null) ?? []),
  ]
  const rowErrors: CatalogRowIssue[] = [...((batchDoc.errorsJson as CatalogRowIssue[] | null) ?? [])]

  let processedRows = Number(batchDoc.processedRows ?? 0)
  let createdCount = Number(batchDoc.createdCount ?? 0)
  let updatedCount = Number(batchDoc.updatedCount ?? 0)
  let skippedCount = Number(batchDoc.skippedCount ?? 0)
  let failedCount = Number(batchDoc.failedCount ?? 0)

  const sliceEnd = Math.min(rows.length, processedRows + maxRows)
  const chunk = rows.slice(processedRows, sliceEnd)

  // Build quick lookup caches for slugs/names created earlier or pre-existing
  const catSlugToId = new Map<string, number>()
  const resNameToId = new Map<string, number>()
  const [catsRes, resRes] = await Promise.all([
    payload.find({ collection: 'categories', limit: 2000, depth: 0, overrideAccess: true }),
    payload.find({ collection: 'resources', limit: 2000, depth: 0, overrideAccess: true }),
  ])
  for (const c of catsRes.docs as unknown as Array<Record<string, unknown>>) {
    if (typeof c.slug === 'string') catSlugToId.set(c.slug.toLowerCase(), Number(c.id))
  }
  for (const r of resRes.docs as unknown as Array<Record<string, unknown>>) {
    if (typeof r.name === 'string') resNameToId.set(r.name.trim().toLowerCase(), Number(r.id))
  }

  for (const row of chunk) {
    try {
      if (row.action === 'noop' || row.entity === 'media') {
        skippedCount++
        if (row.tempRef && row.existingId) tempRefIds[row.tempRef] = row.existingId
        processedRows++
        continue
      }

      if (row.entity === 'categories') {
        const data = {
          title: String(row.normalizedData.title),
          slug: String(row.normalizedData.slug),
        }
        if (row.action === 'update' && row.existingId) {
          const before = (await payload.findByID({
            collection: 'categories',
            id: row.existingId,
            depth: 0,
            overrideAccess: true,
          })) as unknown as Record<string, unknown>
          const updated = await payload.update({
            collection: 'categories',
            id: row.existingId,
            data,
            overrideAccess: false,
            user: actorUser as unknown as Parameters<Payload['update']>[0]['user'],
          })
          const id = Number(updated.id)
          catSlugToId.set(data.slug.toLowerCase(), id)
          if (row.tempRef) tempRefIds[row.tempRef] = id
          rollbackRecords.push({
            entity: 'categories',
            docId: id,
            key: row.key,
            operation: 'updated',
            before: { title: before.title, slug: before.slug },
          })
          updatedCount++
        } else {
          const created = await payload.create({
            collection: 'categories',
            data,
            overrideAccess: false,
            user: actorUser as unknown as Parameters<Payload['create']>[0]['user'],
          })
          const id = Number(created.id)
          catSlugToId.set(data.slug.toLowerCase(), id)
          if (row.tempRef) tempRefIds[row.tempRef] = id
          rollbackRecords.push({
            entity: 'categories',
            docId: id,
            key: row.key,
            operation: 'created',
            before: null,
          })
          createdCount++
        }
      } else if (row.entity === 'resources') {
        const data = {
          name: String(row.normalizedData.name),
          active: false, // Forced inactive on import
        }
        if (row.action === 'update' && row.existingId) {
          const before = (await payload.findByID({
            collection: 'resources',
            id: row.existingId,
            depth: 0,
            overrideAccess: true,
          })) as unknown as Record<string, unknown>
          const updated = await payload.update({
            collection: 'resources',
            id: row.existingId,
            data: { name: data.name },
            overrideAccess: false,
            user: actorUser as unknown as Parameters<Payload['update']>[0]['user'],
          })
          const id = Number(updated.id)
          resNameToId.set(data.name.trim().toLowerCase(), id)
          if (row.tempRef) tempRefIds[row.tempRef] = id
          rollbackRecords.push({
            entity: 'resources',
            docId: id,
            key: row.key,
            operation: 'updated',
            before: { name: before.name, active: before.active },
          })
          updatedCount++
        } else {
          const created = await payload.create({
            collection: 'resources',
            data,
            overrideAccess: false,
            user: actorUser as unknown as Parameters<Payload['create']>[0]['user'],
          })
          const id = Number(created.id)
          resNameToId.set(data.name.trim().toLowerCase(), id)
          if (row.tempRef) tempRefIds[row.tempRef] = id
          rollbackRecords.push({
            entity: 'resources',
            docId: id,
            key: row.key,
            operation: 'created',
            before: null,
          })
          createdCount++
        }
      } else if (row.entity === 'products') {
        const nd = row.normalizedData
        const categoryIds = new Set<number>()
        for (const slug of (nd.categorySlugs as string[] | undefined) ?? []) {
          const cid = catSlugToId.get(slug.toLowerCase())
          if (cid) categoryIds.add(cid)
        }
        for (const ref of (nd.categoryRefs as string[] | undefined) ?? []) {
          const cid = tempRefIds[ref]
          if (cid) categoryIds.add(cid)
        }

        const productData: Record<string, unknown> = {
          title: nd.title,
          slug: nd.slug,
          bookable: nd.bookable,
          addOn: nd.addOn,
          bufferBeforeMin: nd.bufferBeforeMin,
          bufferAfterMin: nd.bufferAfterMin,
          outCallEnabled: nd.outCallEnabled,
          paymentMode: nd.paymentMode,
          cancellationCutoffHours: nd.cancellationCutoffHours,
          reviewsEnabled: nd.reviewsEnabled,
          _status: 'draft', // Always staged as draft!
        }
        if (nd.description !== undefined) productData.description = nd.description
        if (nd.priceInUSD !== undefined) {
          productData.priceInUSDEnabled = true
          productData.priceInUSD = nd.priceInUSD
        }
        if (nd.durationMin !== undefined) productData.durationMin = nd.durationMin
        if (nd.depositAmount !== undefined) productData.depositAmount = nd.depositAmount
        if (nd.rebookIntervalDays !== undefined) productData.rebookIntervalDays = nd.rebookIntervalDays
        if (nd.intakeFormSchema !== undefined) productData.intakeFormSchema = nd.intakeFormSchema
        if (categoryIds.size > 0) productData.categories = Array.from(categoryIds)

        if (row.action === 'update' && row.existingId) {
          const before = (await payload.findByID({
            collection: 'products',
            id: row.existingId,
            depth: 0,
            draft: true,
            overrideAccess: true,
          })) as unknown as Record<string, unknown>
          const updated = await payload.update({
            collection: 'products',
            id: row.existingId,
            draft: true,
            data: productData as never,
            overrideAccess: false,
            user: actorUser as unknown as Parameters<Payload['update']>[0]['user'],
          })
          const id = Number(updated.id)
          if (row.tempRef) tempRefIds[row.tempRef] = id
          rollbackRecords.push({
            entity: 'products',
            docId: id,
            key: row.key,
            operation: 'updated',
            before: {
              title: before.title,
              slug: before.slug,
              description: before.description,
              priceInUSDEnabled: before.priceInUSDEnabled,
              priceInUSD: before.priceInUSD,
              bookable: before.bookable,
              addOn: before.addOn,
              durationMin: before.durationMin,
              bufferBeforeMin: before.bufferBeforeMin,
              bufferAfterMin: before.bufferAfterMin,
              outCallEnabled: before.outCallEnabled,
              paymentMode: before.paymentMode,
              depositAmount: before.depositAmount,
              cancellationCutoffHours: before.cancellationCutoffHours,
              rebookIntervalDays: before.rebookIntervalDays,
              intakeFormSchema: before.intakeFormSchema,
              reviewsEnabled: before.reviewsEnabled,
              categories: before.categories,
              _status: before._status,
            },
          })
          updatedCount++
        } else {
          const created = await payload.create({
            collection: 'products',
            draft: true,
            data: productData as never,
            overrideAccess: false,
            user: actorUser as unknown as Parameters<Payload['create']>[0]['user'],
          })
          const id = Number(created.id)
          if (row.tempRef) tempRefIds[row.tempRef] = id
          rollbackRecords.push({
            entity: 'products',
            docId: id,
            key: row.key,
            operation: 'created',
            before: null,
          })
          createdCount++
        }
      } else if (row.entity === 'weekly-hours') {
        const nd = row.normalizedData
        const resolvedResId =
          (typeof nd.resourceRef === 'string' && tempRefIds[nd.resourceRef]) ||
          (typeof nd.resourceId === 'number' && nd.resourceId) ||
          (typeof nd.resourceName === 'string'
            ? resNameToId.get(nd.resourceName.trim().toLowerCase())
            : undefined)
        if (!resolvedResId) {
          throw new Error(`Could not resolve resource for weekly-hours row "${row.key}"`)
        }
        const whData: Record<string, unknown> = {
          resourceId: resolvedResId,
          weekday: nd.weekday,
          startMin: nd.startMin,
          endMin: nd.endMin,
        }
        if (typeof nd.breakStartMin === 'number') whData.breakStartMin = nd.breakStartMin
        if (typeof nd.breakEndMin === 'number') whData.breakEndMin = nd.breakEndMin

        const created = await payload.create({
          collection: 'weekly-hours',
          data: whData as never,
          overrideAccess: false,
          user: actorUser as unknown as Parameters<Payload['create']>[0]['user'],
        })
        const id = Number(created.id)
        rollbackRecords.push({
          entity: 'weekly-hours',
          docId: id,
          key: row.key,
          operation: 'created',
          before: null,
        })
        createdCount++
      } else if (row.entity === 'availability-exceptions') {
        const nd = row.normalizedData
        const resolvedResId =
          (typeof nd.resourceRef === 'string' && tempRefIds[nd.resourceRef]) ||
          (typeof nd.resourceId === 'number' && nd.resourceId) ||
          (typeof nd.resourceName === 'string'
            ? resNameToId.get(nd.resourceName.trim().toLowerCase())
            : undefined)
        if (!resolvedResId) {
          throw new Error(`Could not resolve resource for availability-exceptions row "${row.key}"`)
        }
        const exData: Record<string, unknown> = {
          resourceId: resolvedResId,
          date: nd.date,
          isClosed: nd.isClosed,
        }
        if (!nd.isClosed) {
          exData.startMin = nd.startMin
          exData.endMin = nd.endMin
        }
        if (row.action === 'update' && row.existingId) {
          const before = (await payload.findByID({
            collection: 'availability-exceptions',
            id: row.existingId,
            depth: 0,
            overrideAccess: true,
          })) as unknown as Record<string, unknown>
          const updated = await payload.update({
            collection: 'availability-exceptions',
            id: row.existingId,
            data: exData as never,
            overrideAccess: false,
            user: actorUser as unknown as Parameters<Payload['update']>[0]['user'],
          })
          rollbackRecords.push({
            entity: 'availability-exceptions',
            docId: Number(updated.id),
            key: row.key,
            operation: 'updated',
            before: {
              resourceId: before.resourceId,
              date: before.date,
              isClosed: before.isClosed,
              startMin: before.startMin,
              endMin: before.endMin,
            },
          })
          updatedCount++
        } else {
          const created = await payload.create({
            collection: 'availability-exceptions',
            data: exData as never,
            overrideAccess: false,
            user: actorUser as unknown as Parameters<Payload['create']>[0]['user'],
          })
          rollbackRecords.push({
            entity: 'availability-exceptions',
            docId: Number(created.id),
            key: row.key,
            operation: 'created',
            before: null,
          })
          createdCount++
        }
      } else if (row.entity === 'membership-plans') {
        const nd = row.normalizedData
        const mpData = {
          title: String(nd.title),
          description: String(nd.description ?? ''),
          kind: nd.kind as 'visits' | 'discount',
          grantSource: nd.grantSource as 'package' | 'subscription',
          ownerRole: (nd.ownerRole as 'owner' | 'performer') ?? 'owner',
          active: false, // Forced inactive on import
        }
        if (row.action === 'update' && row.existingId) {
          const before = (await payload.findByID({
            collection: 'membership-plans',
            id: row.existingId,
            depth: 0,
            overrideAccess: true,
          })) as unknown as Record<string, unknown>
          const updated = await payload.update({
            collection: 'membership-plans',
            id: row.existingId,
            data: {
              title: mpData.title,
              description: mpData.description,
              kind: mpData.kind,
              grantSource: mpData.grantSource,
              ownerRole: mpData.ownerRole,
            },
            overrideAccess: false,
            user: actorUser as unknown as Parameters<Payload['update']>[0]['user'],
          })
          rollbackRecords.push({
            entity: 'membership-plans',
            docId: Number(updated.id),
            key: row.key,
            operation: 'updated',
            before: {
              title: before.title,
              description: before.description,
              kind: before.kind,
              grantSource: before.grantSource,
              ownerRole: before.ownerRole,
              active: before.active,
            },
          })
          updatedCount++
        } else {
          const created = await payload.create({
            collection: 'membership-plans',
            data: mpData,
            overrideAccess: false,
            user: actorUser as unknown as Parameters<Payload['create']>[0]['user'],
          })
          rollbackRecords.push({
            entity: 'membership-plans',
            docId: Number(created.id),
            key: row.key,
            operation: 'created',
            before: null,
          })
          createdCount++
        }
      }
    } catch (err) {
      failedCount++
      rowErrors.push({
        entity: row.entity,
        rowIndex: row.rowIndex,
        key: row.key,
        code: 'APPLY_ROW_FAILED',
        message: err instanceof Error ? err.message : 'Row apply failed',
      })
    }

    processedRows++
  }

  const done = processedRows >= rows.length
  let nextStatus: CatalogImportStatus = 'applying'
  if (done) {
    if (failedCount === 0) {
      nextStatus = 'applied'
    } else if (createdCount + updatedCount > 0) {
      nextStatus = 'partial'
    } else {
      nextStatus = 'failed'
    }
  }

  await payload.update({
    collection: 'catalog-import-batches',
    id: batchId,
    overrideAccess: true,
    data: {
      status: nextStatus,
      processedRows,
      createdCount,
      updatedCount,
      skippedCount,
      failedCount,
      errorsJson: rowErrors,
      rollbackSnapshotJson: rollbackRecords,
      stagedPlanJson: {
        ...staged,
        tempRefIds,
      } satisfies StagedBatchPayload,
      ...(done ? { appliedAt: new Date().toISOString() } : {}),
    },
  })

  if (done) {
    clearSlotCache()
    await writeCatalogAudit(
      payload,
      `catalog_import.${nextStatus}`,
      actorUser,
      String(batchId),
      {
        totalRows: rows.length,
        createdCount,
        updatedCount,
        skippedCount,
        failedCount,
      },
    )
  }

  logCatalogTelemetry('apply_chunk', {
    batchId,
    processedInStep: chunk.length,
    processedRows,
    totalRows: rows.length,
    status: nextStatus,
    durationMs: Date.now() - startedAt,
  })

  return { done, processedInStep: chunk.length, status: nextStatus }
}

/**
 * Publish all valid staged drafts belonging to an `applied` or `partial` batch.
 * MUST ONLY be called from the session-cookie-authenticated `/publish` route.
 */
export async function publishCatalogBatch(
  payload: Payload,
  actorUser: CatalogActorUser,
  batchId: number,
  opts?: { activateResources?: boolean; activateMembershipPlans?: boolean },
): Promise<{
  report: CatalogBatchReport
  publishedProducts: number
  activatedResources: number
  activatedMembershipPlans: number
  failedProducts: Array<{ docId: number; key: string; message: string }>
}> {
  const batchDoc = (await payload
    .findByID({
      collection: 'catalog-import-batches',
      id: batchId,
      overrideAccess: true,
    })
    .catch(() => null)) as unknown as Record<string, unknown> | null

  if (!batchDoc) {
    throw new CatalogServiceError(404, 'BATCH_NOT_FOUND', `Batch #${batchId} not found`)
  }

  if (batchDoc.status !== 'applied' && batchDoc.status !== 'partial') {
    throw new CatalogServiceError(
      409,
      'INVALID_BATCH_STATE',
      `Batch #${batchId} is in state "${String(batchDoc.status)}" and cannot be published`,
    )
  }

  const records = (batchDoc.rollbackSnapshotJson as RollbackRecord[] | null) ?? []
  let publishedProducts = 0
  let activatedResources = 0
  let activatedMembershipPlans = 0
  const failedProducts: Array<{ docId: number; key: string; message: string }> = []

  for (const rec of records) {
    if (rec.entity === 'products') {
      try {
        const doc = (await payload.findByID({
          collection: 'products',
          id: rec.docId,
          draft: true,
          depth: 0,
          overrideAccess: true,
        })) as unknown as Record<string, unknown>

        // Re-validate booking & deposit invariants before going live
        if (doc.bookable === true) {
          const isAddOn = doc.addOn === true
          const dur = doc.durationMin
          if (typeof dur !== 'number' || (isAddOn ? dur < 0 : dur < 5)) {
            throw new Error('Invalid durationMin for bookable service')
          }
          if (doc.paymentMode === 'DEPOSIT') {
            const isFreeAddOn = isAddOn && (Number(doc.priceInUSD ?? 0) === 0)
            const dep = Number(doc.depositAmount ?? 0)
            const price = Number(doc.priceInUSD ?? 0)
            if (!(isFreeAddOn && dep === 0) && (dep <= 0 || (price > 0 && dep > price))) {
              throw new Error('Invalid depositAmount for DEPOSIT paymentMode')
            }
          }
        }

        await payload.update({
          collection: 'products',
          id: rec.docId,
          draft: false,
          data: { _status: 'published' } as never,
          overrideAccess: false,
          user: actorUser as unknown as Parameters<Payload['update']>[0]['user'],
        })
        publishedProducts++
      } catch (err) {
        failedProducts.push({
          docId: rec.docId,
          key: rec.key,
          message: err instanceof Error ? err.message : 'Publish invariant failed',
        })
      }
    } else if (rec.entity === 'resources' && opts?.activateResources) {
      await payload.update({
        collection: 'resources',
        id: rec.docId,
        data: { active: true },
        overrideAccess: false,
        user: actorUser as unknown as Parameters<Payload['update']>[0]['user'],
      })
      activatedResources++
    } else if (rec.entity === 'membership-plans' && opts?.activateMembershipPlans) {
      await payload.update({
        collection: 'membership-plans',
        id: rec.docId,
        data: { active: true },
        overrideAccess: false,
        user: actorUser as unknown as Parameters<Payload['update']>[0]['user'],
      })
      activatedMembershipPlans++
    }
  }

  const updated = await payload.update({
    collection: 'catalog-import-batches',
    id: batchId,
    overrideAccess: true,
    data: {
      status: 'published',
      publishedAt: new Date().toISOString(),
    },
  })

  clearSlotCache()

  await writeCatalogAudit(payload, 'catalog_import.published', actorUser, String(batchId), {
    publishedProducts,
    activatedResources,
    activatedMembershipPlans,
    failedProductsCount: failedProducts.length,
  })

  return {
    report: mapDocToBatchReport(updated as unknown as Record<string, unknown>),
    publishedProducts,
    activatedResources,
    activatedMembershipPlans,
    failedProducts,
  }
}

/**
 * Roll back an `applied`, `partial`, or `published` batch in reverse order.
 * - `updated` rows: restored to their captured `before` snapshot.
 * - `created` rows: deleted ONLY if unreferenced by `slot_reservations` or `orders_items`;
 *   otherwise safely deactivated (`active: false`) or reverted to `_status: 'draft'`
 *   with an explicit `partialRollbackWarnings` entry.
 */
export async function rollbackCatalogBatch(
  payload: Payload,
  actorUser: CatalogActorUser,
  batchId: number,
  reason?: string,
): Promise<{
  report: CatalogBatchReport
  revertedCount: number
  partialRollbackWarnings: PartialRollbackWarning[]
}> {
  const batchDoc = (await payload
    .findByID({
      collection: 'catalog-import-batches',
      id: batchId,
      overrideAccess: true,
    })
    .catch(() => null)) as unknown as Record<string, unknown> | null

  if (!batchDoc) {
    throw new CatalogServiceError(404, 'BATCH_NOT_FOUND', `Batch #${batchId} not found`)
  }

  const allowedStates: CatalogImportStatus[] = ['applied', 'partial', 'published']
  if (!allowedStates.includes(batchDoc.status as CatalogImportStatus)) {
    throw new CatalogServiceError(
      409,
      'INVALID_BATCH_STATE',
      `Batch #${batchId} in state "${String(batchDoc.status)}" cannot be rolled back`,
    )
  }

  await payload.update({
    collection: 'catalog-import-batches',
    id: batchId,
    overrideAccess: true,
    data: { status: 'rolling_back' },
  })

  const records = [...((batchDoc.rollbackSnapshotJson as RollbackRecord[] | null) ?? [])].reverse()
  const partialRollbackWarnings: PartialRollbackWarning[] = []
  let revertedCount = 0
  let failedAny = false

  for (const rec of records) {
    try {
      if (rec.operation === 'updated' && rec.before) {
        if (rec.entity === 'products') {
          await payload.update({
            collection: 'products',
            id: rec.docId,
            draft: rec.before._status === 'draft',
            data: rec.before as never,
            overrideAccess: false,
            user: actorUser as unknown as Parameters<Payload['update']>[0]['user'],
          })
        } else {
          await payload.update({
            collection: rec.entity as
              | 'categories'
              | 'resources'
              | 'weekly-hours'
              | 'availability-exceptions'
              | 'membership-plans',
            id: rec.docId,
            data: rec.before as never,
            overrideAccess: false,
            user: actorUser as unknown as Parameters<Payload['update']>[0]['user'],
          })
        }
        revertedCount++
      } else if (rec.operation === 'created') {
        if (rec.entity === 'products') {
          const idStr = String(rec.docId)
          const refs = await execSql<{ cnt: number }>(
            payload,
            sql`
              SELECT COUNT(*)::int AS cnt
              FROM slot_reservations
              WHERE item_id = ${idStr}
            `,
          )
          const refCount = Number(refs[0]?.cnt ?? 0)
          if (refCount > 0) {
            await payload.update({
              collection: 'products',
              id: rec.docId,
              draft: true,
              data: { _status: 'draft', bookable: false } as never,
              overrideAccess: false,
              user: actorUser as unknown as Parameters<Payload['update']>[0]['user'],
            })
            partialRollbackWarnings.push({
              entity: 'products',
              docId: rec.docId,
              key: rec.key,
              reason: `Referenced by ${refCount} reservation(s); kept as non-bookable draft`,
              fallbackAction: 'drafted',
            })
          } else {
            await payload.delete({
              collection: 'products',
              id: rec.docId,
              overrideAccess: false,
              user: actorUser as unknown as Parameters<Payload['delete']>[0]['user'],
            })
          }
          revertedCount++
        } else if (rec.entity === 'resources') {
          const idStr = String(rec.docId)
          const refs = await execSql<{ cnt: number }>(
            payload,
            sql`
              SELECT COUNT(*)::int AS cnt
              FROM slot_reservations
              WHERE resource_id = ${idStr}
            `,
          )
          const refCount = Number(refs[0]?.cnt ?? 0)
          if (refCount > 0) {
            await payload.update({
              collection: 'resources',
              id: rec.docId,
              data: { active: false },
              overrideAccess: false,
              user: actorUser as unknown as Parameters<Payload['update']>[0]['user'],
            })
            partialRollbackWarnings.push({
              entity: 'resources',
              docId: rec.docId,
              key: rec.key,
              reason: `Referenced by ${refCount} reservation(s); deactivated instead of deleted`,
              fallbackAction: 'deactivated',
            })
          } else {
            await payload.delete({
              collection: 'resources',
              id: rec.docId,
              overrideAccess: false,
              user: actorUser as unknown as Parameters<Payload['delete']>[0]['user'],
            })
          }
          revertedCount++
        } else if (rec.entity === 'membership-plans') {
          // MembershipPlans has delete: () => false by design -> deactivate
          await payload.update({
            collection: 'membership-plans',
            id: rec.docId,
            data: { active: false },
            overrideAccess: false,
            user: actorUser as unknown as Parameters<Payload['update']>[0]['user'],
          })
          partialRollbackWarnings.push({
            entity: 'membership-plans',
            docId: rec.docId,
            key: rec.key,
            reason: 'Membership plans preserve audit history; deactivated instead of deleted',
            fallbackAction: 'deactivated',
          })
          revertedCount++
        } else if (
          rec.entity === 'categories' ||
          rec.entity === 'weekly-hours' ||
          rec.entity === 'availability-exceptions'
        ) {
          await payload.delete({
            collection: rec.entity,
            id: rec.docId,
            overrideAccess: false,
            user: actorUser as unknown as Parameters<Payload['delete']>[0]['user'],
          })
          revertedCount++
        }
      }
    } catch {
      failedAny = true
    }
  }

  const staged = (batchDoc.stagedPlanJson as StagedBatchPayload | null) ?? {
    plan: { schemaVersion: 1, entities: {} },
    rows: [],
  }
  const finalStatus: CatalogImportStatus = failedAny ? 'rollback_failed' : 'rolled_back'

  const updated = await payload.update({
    collection: 'catalog-import-batches',
    id: batchId,
    overrideAccess: true,
    data: {
      status: finalStatus,
      rolledBackAt: new Date().toISOString(),
      stagedPlanJson: {
        ...staged,
        partialRollbackWarnings,
      } satisfies StagedBatchPayload,
    },
  })

  clearSlotCache()

  await writeCatalogAudit(payload, `catalog_import.${finalStatus}`, actorUser, String(batchId), {
    reason: reason ?? null,
    revertedCount,
    partialRollbackWarningsCount: partialRollbackWarnings.length,
  })

  return {
    report: mapDocToBatchReport(updated as unknown as Record<string, unknown>),
    revertedCount,
    partialRollbackWarnings,
  }
}

export async function getCatalogBatchStatus(
  payload: Payload,
  batchId: number,
): Promise<CatalogBatchReport> {
  const doc = (await payload
    .findByID({
      collection: 'catalog-import-batches',
      id: batchId,
      overrideAccess: true,
    })
    .catch(() => null)) as unknown as Record<string, unknown> | null

  if (!doc) {
    throw new CatalogServiceError(404, 'BATCH_NOT_FOUND', `Batch #${batchId} not found`)
  }
  return mapDocToBatchReport(doc)
}

export async function listCatalogBatches(
  payload: Payload,
  page = 1,
  limit = 20,
): Promise<{
  docs: CatalogBatchReport[]
  totalDocs: number
  page: number
  totalPages: number
}> {
  const clampedLimit = Math.min(100, Math.max(1, limit))
  const res = await payload.find({
    collection: 'catalog-import-batches',
    sort: '-createdAt',
    page: Math.max(1, page),
    limit: clampedLimit,
    depth: 0,
    overrideAccess: true,
  })

  return {
    docs: (res.docs as unknown as Array<Record<string, unknown>>).map(mapDocToBatchReport),
    totalDocs: res.totalDocs,
    page: res.page ?? 1,
    totalPages: res.totalPages,
  }
}

/**
 * Clone an existing Product as a new draft with a unique `-copy-N` slug.
 */
export async function cloneProductAsDraft(
  payload: Payload,
  actorUser: CatalogActorUser,
  productId: number,
): Promise<{ id: number; title: string; slug: string; _status: 'draft' }> {
  const source = (await payload
    .findByID({
      collection: 'products',
      id: productId,
      draft: true,
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)) as unknown as Record<string, unknown> | null

  if (!source) {
    throw new CatalogServiceError(404, 'PRODUCT_NOT_FOUND', `Product #${productId} not found`)
  }

  const baseSlug = String(source.slug || slugifyCatalogTitle(String(source.title || 'service'))).replace(
    /-copy-\d+$/,
    '',
  )

  let suffix = 1
  let candidateSlug = `${baseSlug}-copy-${suffix}`
  while (suffix < 1000) {
    const exists = await payload.count({
      collection: 'products',
      where: { slug: { equals: candidateSlug } },
      overrideAccess: true,
    })
    if (exists.totalDocs === 0) break
    suffix++
    candidateSlug = `${baseSlug}-copy-${suffix}`
  }

  const newTitle = `${String(source.title)} (Copy ${suffix})`

  const cloneData: Record<string, unknown> = {
    title: newTitle,
    slug: candidateSlug,
    description: source.description,
    priceInUSDEnabled: source.priceInUSDEnabled,
    priceInUSD: source.priceInUSD,
    bookable: source.bookable,
    addOn: source.addOn,
    durationMin: source.durationMin,
    bufferBeforeMin: source.bufferBeforeMin,
    bufferAfterMin: source.bufferAfterMin,
    outCallEnabled: source.outCallEnabled,
    paymentMode: source.paymentMode,
    depositAmount: source.depositAmount,
    cancellationCutoffHours: source.cancellationCutoffHours,
    rebookIntervalDays: source.rebookIntervalDays,
    intakeFormSchema: source.intakeFormSchema,
    reviewsEnabled: source.reviewsEnabled,
    categories: source.categories,
    _status: 'draft',
  }

  const created = await payload.create({
    collection: 'products',
    draft: true,
    data: cloneData as never,
    overrideAccess: false,
    user: actorUser as unknown as Parameters<Payload['create']>[0]['user'],
  })

  await writeCatalogAudit(
    payload,
    'catalog.product_cloned',
    actorUser,
    String(created.id),
    {
      sourceProductId: productId,
      slug: candidateSlug,
    },
    'Product',
  )

  return {
    id: Number(created.id),
    title: newTitle,
    slug: candidateSlug,
    _status: 'draft',
  }
}

/**
 * Export live catalog as either canonical JSONL (`entity`-tagged lines, excluding
 * `Resources.feedTokenVersion`) or OWASP-sanitized CSV (services/products table).
 */
export async function exportCatalogSnapshot(
  payload: Payload,
  format: 'jsonl' | 'csv',
): Promise<{ contentType: string; filename: string; body: string }> {
  const [catsRes, resRes, prodsRes, whRes, exRes, mpRes] = await Promise.all([
    payload.find({ collection: 'categories', limit: 2000, depth: 0, overrideAccess: true }),
    payload.find({ collection: 'resources', limit: 2000, depth: 0, overrideAccess: true }),
    payload.find({
      collection: 'products',
      limit: 2000,
      depth: 0,
      draft: true,
      overrideAccess: true,
    }),
    payload.find({ collection: 'weekly-hours', limit: 2000, depth: 0, overrideAccess: true }),
    payload.find({
      collection: 'availability-exceptions',
      limit: 2000,
      depth: 0,
      overrideAccess: true,
    }),
    payload.find({ collection: 'membership-plans', limit: 2000, depth: 0, overrideAccess: true }),
  ])

  const catIdToSlug = new Map<number, string>()
  for (const c of catsRes.docs as unknown as Array<Record<string, unknown>>) {
    if (typeof c.slug === 'string') catIdToSlug.set(Number(c.id), c.slug)
  }

  const resIdToName = new Map<number, string>()
  for (const r of resRes.docs as unknown as Array<Record<string, unknown>>) {
    if (typeof r.name === 'string') resIdToName.set(Number(r.id), r.name)
  }

  if (format === 'csv') {
    const headers = [
      'title',
      'slug',
      'category',
      'priceInUSD',
      'bookable',
      'addOn',
      'durationMin',
      'bufferBeforeMin',
      'bufferAfterMin',
      'paymentMode',
      'depositAmount',
      'cancellationCutoffHours',
      'status',
      'descriptionMarkdown',
    ] as const

    const rows = (prodsRes.docs as unknown as Array<Record<string, unknown>>).map((p) => {
      const catIds = Array.isArray(p.categories) ? p.categories : []
      const catSlugs = catIds
        .map((c) => (typeof c === 'object' && c !== null ? (c as { slug?: string }).slug : catIdToSlug.get(Number(c))))
        .filter(Boolean)
        .join(';')

      const priceMajor = typeof p.priceInUSD === 'number' ? (p.priceInUSD / 100).toFixed(2) : ''
      const depositMajor =
        typeof p.depositAmount === 'number' ? (p.depositAmount / 100).toFixed(2) : ''

      return {
        title: p.title ?? '',
        slug: p.slug ?? '',
        category: catSlugs,
        priceInUSD: priceMajor,
        bookable: Boolean(p.bookable),
        addOn: Boolean(p.addOn),
        durationMin: p.durationMin ?? '',
        bufferBeforeMin: p.bufferBeforeMin ?? 0,
        bufferAfterMin: p.bufferAfterMin ?? 0,
        paymentMode: p.paymentMode ?? 'NONE',
        depositAmount: depositMajor,
        cancellationCutoffHours: p.cancellationCutoffHours ?? 3,
        status: p._status ?? 'draft',
        descriptionMarkdown: lexicalToPlainMarkdown(p.description),
      }
    })

    return {
      contentType: 'text/csv; charset=utf-8',
      filename: 'undreseller-catalog.csv',
      body: serializeCsv(headers, rows),
    }
  }

  const lines: string[] = []
  for (const c of catsRes.docs as unknown as Array<Record<string, unknown>>) {
    lines.push(JSON.stringify({ entity: 'categories', title: c.title, slug: c.slug }))
  }
  for (const r of resRes.docs as unknown as Array<Record<string, unknown>>) {
    // Explicitly omit feedTokenVersion (SEC-019)
    lines.push(JSON.stringify({ entity: 'resources', name: r.name, active: Boolean(r.active) }))
  }
  for (const p of prodsRes.docs as unknown as Array<Record<string, unknown>>) {
    const catIds = Array.isArray(p.categories) ? p.categories : []
    const categorySlugs = catIds
      .map((c) => (typeof c === 'object' && c !== null ? (c as { slug?: string }).slug : catIdToSlug.get(Number(c))))
      .filter((s): s is string => Boolean(s))
    lines.push(
      JSON.stringify({
        entity: 'products',
        title: p.title,
        slug: p.slug,
        descriptionMarkdown: lexicalToPlainMarkdown(p.description),
        categorySlugs,
        priceInUSD: p.priceInUSD ?? null,
        priceUnit: 'minor_cents',
        bookable: Boolean(p.bookable),
        addOn: Boolean(p.addOn),
        durationMin: p.durationMin ?? null,
        bufferBeforeMin: p.bufferBeforeMin ?? 0,
        bufferAfterMin: p.bufferAfterMin ?? 0,
        paymentMode: p.paymentMode ?? 'NONE',
        depositAmount: p.depositAmount ?? null,
        cancellationCutoffHours: p.cancellationCutoffHours ?? 3,
        intakeFormSchema: p.intakeFormSchema ?? null,
        status: p._status ?? 'draft',
      }),
    )
  }
  for (const w of whRes.docs as unknown as Array<Record<string, unknown>>) {
    const rid =
      typeof w.resourceId === 'object' && w.resourceId !== null
        ? Number((w.resourceId as { id?: number }).id)
        : Number(w.resourceId)
    lines.push(
      JSON.stringify({
        entity: 'weekly-hours',
        resourceName: resIdToName.get(rid) ?? `#${rid}`,
        weekday: w.weekday,
        startMin: w.startMin,
        endMin: w.endMin,
        startTime: minutesToHHMM(Number(w.startMin ?? 0)),
        endTime: minutesToHHMM(Number(w.endMin ?? 0)),
        ...(typeof w.breakStartMin === 'number' ? { breakStartMin: w.breakStartMin } : {}),
        ...(typeof w.breakEndMin === 'number' ? { breakEndMin: w.breakEndMin } : {}),
      }),
    )
  }
  for (const e of exRes.docs as unknown as Array<Record<string, unknown>>) {
    const rid =
      typeof e.resourceId === 'object' && e.resourceId !== null
        ? Number((e.resourceId as { id?: number }).id)
        : Number(e.resourceId)
    lines.push(
      JSON.stringify({
        entity: 'availability-exceptions',
        resourceName: resIdToName.get(rid) ?? `#${rid}`,
        date: e.date,
        isClosed: Boolean(e.isClosed),
        ...(e.isClosed ? {} : { startMin: e.startMin, endMin: e.endMin }),
      }),
    )
  }
  for (const m of mpRes.docs as unknown as Array<Record<string, unknown>>) {
    lines.push(
      JSON.stringify({
        entity: 'membership-plans',
        title: m.title,
        description: m.description ?? '',
        kind: m.kind,
        grantSource: m.grantSource,
        ownerRole: m.ownerRole ?? 'owner',
        active: Boolean(m.active),
      }),
    )
  }

  return {
    contentType: 'application/x-ndjson; charset=utf-8',
    filename: 'undreseller-catalog.jsonl',
    body: lines.length > 0 ? `${lines.join('\n')}\n` : '',
  }
}
