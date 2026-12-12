import { validateIntakeFormSchema } from '@/lib/booking/intakeValidation'

import { markdownToLexical } from './markdownToLexical'
import { parsePriceToUsdCents } from './priceParser'
import { catalogImportPlanSchema } from './schemas'
import { isValidCatalogSlug, slugifyCatalogTitle } from './slugify'
import { validateTempRefGraph } from './tempRefGraph'
import {
  CATALOG_ENTITY_ORDER,
  MAX_CATALOG_IMPORT_ROWS,
  type CanonicalPaymentMode,
  type CatalogEntityType,
  type CatalogImportPlan,
  type CatalogPlanSummary,
  type CatalogRowIssue,
  type CatalogRowWarning,
  type EntityDiffCounts,
  type NormalizedPlanRow,
} from './types'

export interface ValidatedPlanResult {
  valid: boolean
  totalRows: number
  rows: NormalizedPlanRow[]
  errors: CatalogRowIssue[]
  warnings: CatalogRowWarning[]
  summary: CatalogPlanSummary
}

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$|^24:00$/
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function parseTimeToMinutes(value: string): number | null {
  const trimmed = value.trim()
  if (trimmed === '24:00') return 1440
  const m = HHMM_RE.exec(trimmed)
  if (!m) return null
  return Number.parseInt(m[1], 10) * 60 + Number.parseInt(m[2], 10)
}

export function minutesToHHMM(min: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(min)))
  const hh = Math.floor(clamped / 60)
  const mm = clamped % 60
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

export function normalizePaymentMode(raw: unknown): CanonicalPaymentMode | null {
  if (raw === null || raw === undefined || raw === '') return 'NONE'
  if (typeof raw !== 'string') return null
  const upper = raw.trim().toUpperCase()
  if (upper === 'NONE' || upper === 'ON_SITE') return 'NONE'
  if (upper === 'FULL_PREPAYMENT' || upper === 'FULL') return 'FULL_PREPAYMENT'
  if (upper === 'DEPOSIT') return 'DEPOSIT'
  return null
}

export function createEmptySummary(): CatalogPlanSummary {
  const byEntity = {} as Record<CatalogEntityType, EntityDiffCounts>
  for (const entity of CATALOG_ENTITY_ORDER) {
    byEntity[entity] = { create: 0, update: 0, noop: 0, error: 0 }
  }
  return { totalRows: 0, create: 0, update: 0, noop: 0, error: 0, byEntity }
}

/**
 * Pure, database-free validation & normalization of a `CatalogImportPlan` v1.
 * Enforces all Wave 1 business invariants, security blocks, and size caps.
 */
export function validateCatalogImportPlan(rawInput: unknown): ValidatedPlanResult {
  const errors: CatalogRowIssue[] = []
  const warnings: CatalogRowWarning[] = []
  const rows: NormalizedPlanRow[] = []
  const summary = createEmptySummary()

  const parsed = catalogImportPlanSchema.safeParse(rawInput)
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push({
        entity: 'products',
        rowIndex: 0,
        key: issue.path.join('.') || 'plan',
        field: issue.path.join('.'),
        code: 'SCHEMA_VALIDATION_ERROR',
        message: issue.message,
      })
    }
    return { valid: false, totalRows: 0, rows, errors, warnings, summary }
  }

  const plan: CatalogImportPlan = parsed.data
  const defaultPriceUnit = plan.priceUnit ?? 'minor_cents'
  const entities = plan.entities

  let totalRows = 0
  for (const entity of CATALOG_ENTITY_ORDER) {
    totalRows += entities[entity]?.length ?? 0
  }

  if (totalRows === 0) {
    errors.push({
      entity: 'products',
      rowIndex: 0,
      key: 'plan',
      code: 'EMPTY_IMPORT_PLAN',
      message: 'Import plan contains zero rows (N=0)',
    })
    return { valid: false, totalRows: 0, rows, errors, warnings, summary }
  }

  if (totalRows > MAX_CATALOG_IMPORT_ROWS) {
    errors.push({
      entity: 'products',
      rowIndex: 0,
      key: 'plan',
      code: 'BATCH_LIMIT_EXCEEDED',
      message: `Import plan has ${totalRows} rows, exceeding limit of ${MAX_CATALOG_IMPORT_ROWS}`,
    })
    return { valid: false, totalRows, rows, errors, warnings, summary }
  }

  // Validate tempRef DAG
  const graph = validateTempRefGraph(entities)
  errors.push(...graph.errors)

  // Track duplicate keys inside the same plan
  const seenCategorySlugs = new Set<string>()
  const seenResourceNames = new Set<string>()
  const seenProductSlugs = new Set<string>()
  const seenMembershipTitles = new Set<string>()

  // 1. Categories
  ;(entities.categories ?? []).forEach((cat, rowIndex) => {
    const title = cat.title.trim()
    const slug = (cat.slug?.trim() || slugifyCatalogTitle(title)).toLowerCase()
    const key = slug || title || `category#${rowIndex}`
    let hasErr = false

    if (!title) {
      errors.push({
        entity: 'categories',
        rowIndex,
        key,
        field: 'title',
        code: 'MISSING_REQUIRED_FIELD',
        message: 'Category title is required',
      })
      hasErr = true
    }
    if (!slug || !isValidCatalogSlug(slug)) {
      errors.push({
        entity: 'categories',
        rowIndex,
        key,
        field: 'slug',
        code: 'INVALID_SLUG',
        message: `Invalid category slug "${slug}"`,
      })
      hasErr = true
    } else if (seenCategorySlugs.has(slug)) {
      errors.push({
        entity: 'categories',
        rowIndex,
        key,
        field: 'slug',
        code: 'DUPLICATE_KEY_IN_PLAN',
        message: `Duplicate category slug "${slug}" in plan`,
      })
      hasErr = true
    } else {
      seenCategorySlugs.add(slug)
    }

    rows.push({
      entity: 'categories',
      rowIndex,
      key,
      tempRef: cat.tempRef,
      action: hasErr ? 'error' : 'create',
      normalizedData: { title, slug },
    })
  })

  // 2. Media (metadata references only in Wave 1; binary upload deferred)
  ;(entities.media ?? []).forEach((m, rowIndex) => {
    const filename = m.filename.trim()
    const key = filename || `media#${rowIndex}`
    let alt = (m.alt ?? '').trim()
    if (!alt) {
      alt = filename.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Catalog image'
      warnings.push({
        entity: 'media',
        rowIndex,
        key,
        code: 'MEDIA_ALT_FALLBACK',
        message: `Missing media alt text; defaulted to "${alt}"`,
      })
    }
    rows.push({
      entity: 'media',
      rowIndex,
      key,
      tempRef: m.tempRef,
      action: 'noop',
      existingId: m.existingId,
      normalizedData: { filename, alt, existingId: m.existingId },
    })
  })

  // 3. Resources
  ;(entities.resources ?? []).forEach((res, rowIndex) => {
    const name = res.name.trim()
    const key = name || `resource#${rowIndex}`
    let hasErr = false

    if (res.feedTokenVersion !== undefined) {
      errors.push({
        entity: 'resources',
        rowIndex,
        key,
        field: 'feedTokenVersion',
        code: 'FORBIDDEN_FIELD_FEED_TOKEN_VERSION',
        message: 'Field feedTokenVersion is forbidden in catalog imports',
      })
      hasErr = true
    }

    if (!name) {
      errors.push({
        entity: 'resources',
        rowIndex,
        key,
        field: 'name',
        code: 'MISSING_REQUIRED_FIELD',
        message: 'Resource name is required',
      })
      hasErr = true
    } else {
      const lowered = name.toLowerCase()
      if (seenResourceNames.has(lowered)) {
        errors.push({
          entity: 'resources',
          rowIndex,
          key,
          field: 'name',
          code: 'DUPLICATE_KEY_IN_PLAN',
          message: `Duplicate resource name "${name}" in plan`,
        })
        hasErr = true
      } else {
        seenResourceNames.add(lowered)
      }
    }

    if (res.active === true) {
      warnings.push({
        entity: 'resources',
        rowIndex,
        key,
        code: 'RESOURCE_FORCED_INACTIVE',
        message: 'Imported resources start inactive (active: false) until published by OWNER session',
      })
    }

    rows.push({
      entity: 'resources',
      rowIndex,
      key,
      tempRef: res.tempRef,
      action: hasErr ? 'error' : 'create',
      normalizedData: {
        name,
        active: false, // Forced inactive on import per safety invariant
      },
    })
  })

  // 4. Products
  ;(entities.products ?? []).forEach((prod, rowIndex) => {
    const title = prod.title.trim()
    const slug = (prod.slug?.trim() || slugifyCatalogTitle(title)).toLowerCase()
    const key = slug || title || `product#${rowIndex}`
    let hasErr = false

    if (!title) {
      errors.push({
        entity: 'products',
        rowIndex,
        key,
        field: 'title',
        code: 'MISSING_REQUIRED_FIELD',
        message: 'Product title is required',
      })
      hasErr = true
    }

    if (!slug || !isValidCatalogSlug(slug)) {
      errors.push({
        entity: 'products',
        rowIndex,
        key,
        field: 'slug',
        code: 'INVALID_SLUG',
        message: `Invalid product slug "${slug}"`,
      })
      hasErr = true
    } else if (seenProductSlugs.has(slug)) {
      errors.push({
        entity: 'products',
        rowIndex,
        key,
        field: 'slug',
        code: 'DUPLICATE_KEY_IN_PLAN',
        message: `Duplicate product slug "${slug}" in plan`,
      })
      hasErr = true
    } else {
      seenProductSlugs.add(slug)
    }

    const rowUnit = prod.priceUnit ?? defaultPriceUnit
    let priceInUSD: number | undefined
    if (prod.priceInUSD !== undefined && prod.priceInUSD !== null && prod.priceInUSD !== '') {
      const p = parsePriceToUsdCents(prod.priceInUSD, rowUnit)
      if (!p.ok) {
        errors.push({
          entity: 'products',
          rowIndex,
          key,
          field: 'priceInUSD',
          code: p.code,
          message: p.message,
        })
        hasErr = true
      } else {
        priceInUSD = p.cents
      }
    }

    const bookable = prod.bookable ?? false
    const addOn = bookable ? (prod.addOn ?? false) : false

    // Duration checks (spec 014 free add-on exception: durationMin >= 0 for addOn, >= 5 for primary bookable)
    let durationMin: number | undefined
    if (bookable) {
      if (typeof prod.durationMin !== 'number' || !Number.isInteger(prod.durationMin)) {
        errors.push({
          entity: 'products',
          rowIndex,
          key,
          field: 'durationMin',
          code: 'INVALID_DURATION',
          message: 'durationMin must be an integer when bookable=true',
        })
        hasErr = true
      } else if (addOn && (prod.durationMin < 0 || prod.durationMin > 1440)) {
        errors.push({
          entity: 'products',
          rowIndex,
          key,
          field: 'durationMin',
          code: 'INVALID_DURATION',
          message: 'durationMin for add-on services must be between 0 and 1440 minutes',
        })
        hasErr = true
      } else if (!addOn && (prod.durationMin < 5 || prod.durationMin > 1440)) {
        errors.push({
          entity: 'products',
          rowIndex,
          key,
          field: 'durationMin',
          code: 'INVALID_DURATION',
          message: 'durationMin for primary bookable services must be between 5 and 1440 minutes',
        })
        hasErr = true
      } else {
        durationMin = prod.durationMin
      }
    }

    const bufferBeforeMin = prod.bufferBeforeMin ?? 0
    const bufferAfterMin = prod.bufferAfterMin ?? 0
    if (
      !Number.isInteger(bufferBeforeMin) ||
      bufferBeforeMin < 0 ||
      bufferBeforeMin > 240 ||
      !Number.isInteger(bufferAfterMin) ||
      bufferAfterMin < 0 ||
      bufferAfterMin > 240
    ) {
      errors.push({
        entity: 'products',
        rowIndex,
        key,
        field: 'bufferBeforeMin',
        code: 'INVALID_BUFFER',
        message: 'Buffers must be integers between 0 and 240 minutes',
      })
      hasErr = true
    }

    let cancellationCutoffHours = prod.cancellationCutoffHours ?? undefined
    if (cancellationCutoffHours === undefined && prod.cutoffMin !== undefined && prod.cutoffMin !== null) {
      cancellationCutoffHours = Math.round(prod.cutoffMin / 60)
    }
    if (cancellationCutoffHours === undefined) cancellationCutoffHours = 3
    if (
      !Number.isInteger(cancellationCutoffHours) ||
      cancellationCutoffHours < 0 ||
      cancellationCutoffHours > 168
    ) {
      errors.push({
        entity: 'products',
        rowIndex,
        key,
        field: 'cancellationCutoffHours',
        code: 'INVALID_CUTOFF',
        message: 'cancellationCutoffHours must be an integer between 0 and 168',
      })
      hasErr = true
    }

    const paymentMode = normalizePaymentMode(prod.paymentMode)
    if (!paymentMode) {
      errors.push({
        entity: 'products',
        rowIndex,
        key,
        field: 'paymentMode',
        code: 'INVALID_PAYMENT_MODE',
        message: `Unsupported paymentMode "${String(prod.paymentMode)}"`,
      })
      hasErr = true
    }

    let depositAmount: number | undefined
    if (paymentMode === 'DEPOSIT') {
      const isFreeAddOn = addOn && (priceInUSD ?? 0) === 0
      if (prod.depositAmount === undefined || prod.depositAmount === null || prod.depositAmount === '') {
        if (isFreeAddOn) {
          depositAmount = 0
        } else {
          errors.push({
            entity: 'products',
            rowIndex,
            key,
            field: 'depositAmount',
            code: 'INVALID_DEPOSIT',
            message: 'depositAmount is required when paymentMode=DEPOSIT',
          })
          hasErr = true
        }
      } else {
        const depParsed = parsePriceToUsdCents(prod.depositAmount, rowUnit)
        if (!depParsed.ok) {
          errors.push({
            entity: 'products',
            rowIndex,
            key,
            field: 'depositAmount',
            code: depParsed.code === 'UNSUPPORTED_CURRENCY' ? 'UNSUPPORTED_CURRENCY' : 'INVALID_DEPOSIT',
            message: depParsed.message,
          })
          hasErr = true
        } else {
          depositAmount = depParsed.cents
          if (isFreeAddOn && depositAmount === 0) {
            // Spec 014 free add-on exception allowed
          } else if (depositAmount <= 0) {
            errors.push({
              entity: 'products',
              rowIndex,
              key,
              field: 'depositAmount',
              code: 'INVALID_DEPOSIT',
              message: 'depositAmount must be > 0 when paymentMode=DEPOSIT',
            })
            hasErr = true
          } else if (priceInUSD !== undefined && priceInUSD > 0 && depositAmount > priceInUSD) {
            errors.push({
              entity: 'products',
              rowIndex,
              key,
              field: 'depositAmount',
              code: 'INVALID_DEPOSIT',
              message: 'depositAmount cannot exceed priceInUSD',
            })
            hasErr = true
          }
        }
      }
    }

    if (prod.intakeFormSchema !== undefined && prod.intakeFormSchema !== null) {
      const intakeCheck = validateIntakeFormSchema(prod.intakeFormSchema)
      if (intakeCheck !== true) {
        errors.push({
          entity: 'products',
          rowIndex,
          key,
          field: 'intakeFormSchema',
          code: 'INVALID_INTAKE_FIELDS',
          message: intakeCheck,
        })
        hasErr = true
      }
    }

    if (prod.status === 'published') {
      warnings.push({
        entity: 'products',
        rowIndex,
        key,
        code: 'PUBLISHED_FORCED_TO_DRAFT',
        message: 'Imported products are always staged as draft until published via OWNER browser session',
      })
    }

    const description =
      prod.descriptionMarkdown !== undefined ? markdownToLexical(prod.descriptionMarkdown) : undefined

    rows.push({
      entity: 'products',
      rowIndex,
      key,
      tempRef: prod.tempRef,
      action: hasErr ? 'error' : 'create',
      normalizedData: {
        title,
        slug,
        ...(description ? { description } : {}),
        ...(priceInUSD !== undefined ? { priceInUSDEnabled: true, priceInUSD } : {}),
        bookable,
        addOn,
        ...(durationMin !== undefined ? { durationMin } : {}),
        bufferBeforeMin,
        bufferAfterMin,
        outCallEnabled: prod.outCallEnabled ?? false,
        paymentMode: paymentMode ?? 'NONE',
        ...(depositAmount !== undefined ? { depositAmount } : {}),
        cancellationCutoffHours,
        ...(prod.rebookIntervalDays !== undefined && prod.rebookIntervalDays !== null
          ? { rebookIntervalDays: prod.rebookIntervalDays }
          : {}),
        ...(prod.intakeFormSchema !== undefined ? { intakeFormSchema: prod.intakeFormSchema } : {}),
        reviewsEnabled: prod.reviewsEnabled ?? false,
        categorySlugs: (prod.categorySlugs ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean),
        categoryRefs: prod.categoryRefs ?? [],
        _status: 'draft', // Always forced to draft on import
      },
    })
  })

  // 5. WeeklyHours
  ;(entities['weekly-hours'] ?? []).forEach((wh, rowIndex) => {
    const resourceLocator = wh.resourceRef || wh.resourceName || (wh.resourceId ? `#${wh.resourceId}` : '')
    const key = `${resourceLocator || 'unknown'}:d${wh.weekday ?? wh.dayOfWeek ?? '?'}`
    let hasErr = false

    if (!wh.resourceRef && !wh.resourceName && !wh.resourceId) {
      errors.push({
        entity: 'weekly-hours',
        rowIndex,
        key,
        field: 'resourceRef',
        code: 'MISSING_REQUIRED_FIELD',
        message: 'WeeklyHours requires resourceRef, resourceName, or resourceId',
      })
      hasErr = true
    }

    // Resolve ISO weekday 1..7 (convert legacy 0=Sun..6=Sat if dayOfWeek provided)
    let weekday = wh.weekday
    if (weekday === undefined && wh.dayOfWeek !== undefined) {
      if (wh.dayOfWeek < 0 || wh.dayOfWeek > 6) {
        errors.push({
          entity: 'weekly-hours',
          rowIndex,
          key,
          field: 'dayOfWeek',
          code: 'INVALID_DAY_OF_WEEK',
          message: 'dayOfWeek must be 0 (Sun) .. 6 (Sat)',
        })
        hasErr = true
      } else {
        weekday = wh.dayOfWeek === 0 ? 7 : wh.dayOfWeek
      }
    }
    if (weekday === undefined || !Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
      if (!hasErr) {
        errors.push({
          entity: 'weekly-hours',
          rowIndex,
          key,
          field: 'weekday',
          code: 'INVALID_DAY_OF_WEEK',
          message: 'weekday must be ISO 1 (Mon) .. 7 (Sun)',
        })
        hasErr = true
      }
    }

    const startMin =
      typeof wh.startMin === 'number'
        ? wh.startMin
        : wh.startTime
          ? parseTimeToMinutes(wh.startTime)
          : null
    const endMin =
      typeof wh.endMin === 'number'
        ? wh.endMin
        : wh.endTime
          ? parseTimeToMinutes(wh.endTime)
          : null

    if (
      startMin === null ||
      endMin === null ||
      startMin < 0 ||
      endMin > 1440 ||
      endMin <= startMin
    ) {
      errors.push({
        entity: 'weekly-hours',
        rowIndex,
        key,
        field: 'endTime',
        code: 'INVALID_TIME_RANGE',
        message: 'WeeklyHours requires valid start < end within 00:00..24:00',
      })
      hasErr = true
    }

    const breakStartMin =
      typeof wh.breakStartMin === 'number'
        ? wh.breakStartMin
        : wh.breakStartTime
          ? parseTimeToMinutes(wh.breakStartTime)
          : undefined
    const breakEndMin =
      typeof wh.breakEndMin === 'number'
        ? wh.breakEndMin
        : wh.breakEndTime
          ? parseTimeToMinutes(wh.breakEndTime)
          : undefined

    if (
      (breakStartMin !== undefined && breakEndMin === undefined) ||
      (breakStartMin === undefined && breakEndMin !== undefined) ||
      (breakStartMin !== undefined &&
        breakEndMin !== undefined &&
        (breakStartMin === null ||
          breakEndMin === null ||
          breakEndMin <= breakStartMin ||
          (startMin !== null && breakStartMin < startMin) ||
          (endMin !== null && breakEndMin > endMin)))
    ) {
      errors.push({
        entity: 'weekly-hours',
        rowIndex,
        key,
        field: 'breakEndMin',
        code: 'INVALID_TIME_RANGE',
        message: 'Break window must have breakStart < breakEnd inside working hours',
      })
      hasErr = true
    }

    rows.push({
      entity: 'weekly-hours',
      rowIndex,
      key: `${resourceLocator}:w${weekday ?? 0}:${startMin ?? 0}-${endMin ?? 0}`,
      tempRef: wh.tempRef,
      action: hasErr ? 'error' : 'create',
      normalizedData: {
        resourceRef: wh.resourceRef,
        resourceName: wh.resourceName,
        resourceId: wh.resourceId,
        weekday,
        startMin,
        endMin,
        ...(typeof breakStartMin === 'number' ? { breakStartMin } : {}),
        ...(typeof breakEndMin === 'number' ? { breakEndMin } : {}),
      },
    })
  })

  // 6. AvailabilityExceptions
  ;(entities['availability-exceptions'] ?? []).forEach((ex, rowIndex) => {
    const resourceLocator = ex.resourceRef || ex.resourceName || (ex.resourceId ? `#${ex.resourceId}` : '')
    const key = `${resourceLocator || 'unknown'}:${ex.date}`
    let hasErr = false

    if (!ex.resourceRef && !ex.resourceName && !ex.resourceId) {
      errors.push({
        entity: 'availability-exceptions',
        rowIndex,
        key,
        field: 'resourceRef',
        code: 'MISSING_REQUIRED_FIELD',
        message: 'AvailabilityException requires resourceRef, resourceName, or resourceId',
      })
      hasErr = true
    }

    if (!ISO_DATE_RE.test(ex.date)) {
      errors.push({
        entity: 'availability-exceptions',
        rowIndex,
        key,
        field: 'date',
        code: 'INVALID_DATE',
        message: `Date "${ex.date}" must be YYYY-MM-DD`,
      })
      hasErr = true
    }

    const isClosed =
      ex.isClosed !== undefined
        ? ex.isClosed
        : ex.kind !== undefined
          ? ex.kind === 'CLOSED'
          : true

    let startMin: number | undefined
    let endMin: number | undefined
    if (!isClosed) {
      const s =
        typeof ex.startMin === 'number'
          ? ex.startMin
          : ex.startTime
            ? parseTimeToMinutes(ex.startTime)
            : null
      const e =
        typeof ex.endMin === 'number'
          ? ex.endMin
          : ex.endTime
            ? parseTimeToMinutes(ex.endTime)
            : null
      if (s === null || e === null || s < 0 || e > 1440 || e <= s) {
        errors.push({
          entity: 'availability-exceptions',
          rowIndex,
          key,
          field: 'endTime',
          code: 'INVALID_TIME_RANGE',
          message: 'Partial-day availability override requires valid start < end',
        })
        hasErr = true
      } else {
        startMin = s
        endMin = e
      }
    }

    rows.push({
      entity: 'availability-exceptions',
      rowIndex,
      key,
      tempRef: ex.tempRef,
      action: hasErr ? 'error' : 'create',
      normalizedData: {
        resourceRef: ex.resourceRef,
        resourceName: ex.resourceName,
        resourceId: ex.resourceId,
        date: ex.date,
        isClosed,
        ...(startMin !== undefined ? { startMin } : {}),
        ...(endMin !== undefined ? { endMin } : {}),
      },
    })
  })

  // 7. MembershipPlans
  ;(entities['membership-plans'] ?? []).forEach((mp, rowIndex) => {
    const title = mp.title.trim()
    const key = title || `membership-plan#${rowIndex}`
    let hasErr = false

    if (!title) {
      errors.push({
        entity: 'membership-plans',
        rowIndex,
        key,
        field: 'title',
        code: 'MISSING_REQUIRED_FIELD',
        message: 'Membership plan title is required',
      })
      hasErr = true
    } else if (seenMembershipTitles.has(title.toLowerCase())) {
      errors.push({
        entity: 'membership-plans',
        rowIndex,
        key,
        field: 'title',
        code: 'DUPLICATE_KEY_IN_PLAN',
        message: `Duplicate membership plan title "${title}" in plan`,
      })
      hasErr = true
    } else {
      seenMembershipTitles.add(title.toLowerCase())
    }

    // Hard veto from spec 016 FR-1602: discount + package is disallowed
    if (mp.kind === 'discount' && mp.grantSource === 'package') {
      errors.push({
        entity: 'membership-plans',
        rowIndex,
        key,
        field: 'grantSource',
        code: 'DISCOUNT_PACKAGE_INVALID',
        message: 'DISCOUNT_PACKAGE_INVALID: discount plans must use grantSource="subscription"',
      })
      hasErr = true
    }

    if (mp.active === true) {
      warnings.push({
        entity: 'membership-plans',
        rowIndex,
        key,
        code: 'MEMBERSHIP_FORCED_INACTIVE',
        message: 'Imported membership plans start inactive (active: false) until activated by OWNER',
      })
    }

    rows.push({
      entity: 'membership-plans',
      rowIndex,
      key,
      tempRef: mp.tempRef,
      action: hasErr ? 'error' : 'create',
      normalizedData: {
        title,
        description: mp.description ?? '',
        kind: mp.kind,
        grantSource: mp.grantSource,
        ownerRole: mp.ownerRole ?? 'owner',
        active: false, // Forced inactive on import
      },
    })
  })

  // Compute preliminary summary
  summary.totalRows = rows.length
  for (const r of rows) {
    summary.byEntity[r.entity][r.action]++
    summary[r.action]++
  }

  return {
    valid: errors.length === 0,
    totalRows: rows.length,
    rows,
    errors,
    warnings,
    summary,
  }
}
