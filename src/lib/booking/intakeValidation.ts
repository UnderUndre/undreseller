/**
 * Intake form schema & response validation (spec 018 FR-018-12, T026).
 * - OWNER-only authoring on Products.intakeFormSchema
 * - Max 20 fields per service/product
 * - Whitelisted field types only (no file upload, no raw HTML)
 */

export const INTAKE_ALLOWED_FIELD_TYPES = [
  'text',
  'textarea',
  'select',
  'checkbox',
  'number',
  'date',
] as const

export type IntakeFieldType = (typeof INTAKE_ALLOWED_FIELD_TYPES)[number]

export interface IntakeFieldDef {
  id: string
  label: string
  type: IntakeFieldType
  required?: boolean
  options?: string[]
  maxLength?: number
}

export const INTAKE_MAX_FIELDS = 20
const ALLOWED_SET = new Set<string>(INTAKE_ALLOWED_FIELD_TYPES)

export function validateIntakeFormSchema(value: unknown): true | string {
  if (value === null || value === undefined) return true
  if (!Array.isArray(value)) return 'intakeFormSchema must be an array of field definitions'
  if (value.length > INTAKE_MAX_FIELDS) {
    return `intakeFormSchema cannot exceed ${INTAKE_MAX_FIELDS} fields`
  }

  const seenIds = new Set<string>()
  for (let i = 0; i < value.length; i++) {
    const item = value[i]
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return `Field #${i + 1} must be an object`
    }
    const f = item as Record<string, unknown>
    if (typeof f.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(f.id)) {
      return `Field #${i + 1} must have a valid id (alphanumeric/underscore/dash, max 64 chars)`
    }
    if (seenIds.has(f.id)) {
      return `Duplicate field id "${f.id}"`
    }
    seenIds.add(f.id)

    if (typeof f.label !== 'string' || f.label.trim().length === 0 || f.label.length > 200) {
      return `Field "${f.id}" must have a label (1..200 chars)`
    }
    if (typeof f.type !== 'string' || !ALLOWED_SET.has(f.type)) {
      return `Field "${f.id}" has disallowed type "${String(f.type)}". Allowed: ${INTAKE_ALLOWED_FIELD_TYPES.join(', ')}`
    }
    if (f.type === 'select') {
      if (
        !Array.isArray(f.options) ||
        f.options.length === 0 ||
        f.options.length > 50 ||
        !f.options.every((o) => typeof o === 'string' && o.trim().length > 0 && o.length <= 120)
      ) {
        return `Select field "${f.id}" must specify 1..50 non-empty string options`
      }
    }
  }
  return true
}

export function sanitizeIntakeResponses(
  schema: unknown,
  rawResponses: unknown,
): { ok: true; data: Record<string, string | number | boolean> | null } | { ok: false; error: string } {
  if (!Array.isArray(schema) || schema.length === 0) {
    return { ok: true, data: null }
  }
  const fields = schema as IntakeFieldDef[]
  const input =
    rawResponses && typeof rawResponses === 'object' && !Array.isArray(rawResponses)
      ? (rawResponses as Record<string, unknown>)
      : {}

  const out: Record<string, string | number | boolean> = {}
  for (const field of fields) {
    const val = input[field.id]
    const empty = val === undefined || val === null || val === ''
    if (empty) {
      if (field.required) {
        return { ok: false, error: `Missing required intake field: ${field.id}` }
      }
      continue
    }

    switch (field.type) {
      case 'text':
      case 'textarea': {
        if (typeof val !== 'string') return { ok: false, error: `Invalid value for ${field.id}` }
        const maxLen = Math.min(field.maxLength ?? (field.type === 'textarea' ? 1000 : 250), 2000)
        out[field.id] = val.trim().slice(0, maxLen)
        break
      }
      case 'select': {
        if (typeof val !== 'string' || !field.options?.includes(val)) {
          return { ok: false, error: `Invalid option for ${field.id}` }
        }
        out[field.id] = val
        break
      }
      case 'checkbox': {
        if (typeof val !== 'boolean') return { ok: false, error: `Expected boolean for ${field.id}` }
        out[field.id] = val
        break
      }
      case 'number': {
        const num = typeof val === 'number' ? val : Number(val)
        if (!Number.isFinite(num)) return { ok: false, error: `Expected number for ${field.id}` }
        out[field.id] = num
        break
      }
      case 'date': {
        if (typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) {
          return { ok: false, error: `Expected YYYY-MM-DD date for ${field.id}` }
        }
        out[field.id] = val
        break
      }
    }
  }
  return { ok: true, data: Object.keys(out).length > 0 ? out : null }
}
