import { parse as parseCsvSync } from 'csv-parse/sync'

const FORMULA_PREFIX_RE = /^[\s]*[=+\-@\t\r]/

/**
 * Neutralize spreadsheet formula injection (OWASP CSV Injection defense).
 * Any cell beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` (even after leading
 * spaces) is prefixed with a single quote `'`.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  const str = String(value)
  if (!str) return ''
  if (FORMULA_PREFIX_RE.test(str)) {
    return `'${str}`
  }
  return str
}

/** RFC 4180 CSV field encoder with OWASP formula neutralization. */
export function encodeCsvField(value: unknown): string {
  const safe = sanitizeCsvCell(value)
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`
  }
  return safe
}

/** Serialize rows into an RFC 4180 CSV string with formula neutralization. */
export function serializeCsv(headers: readonly string[], rows: ReadonlyArray<Record<string, unknown>>): string {
  const lines: string[] = [headers.map((h) => encodeCsvField(h)).join(',')]
  for (const row of rows) {
    lines.push(headers.map((h) => encodeCsvField(row[h])).join(','))
  }
  return `${lines.join('\r\n')}\r\n`
}

/** Parse UTF-8 CSV (with optional BOM) into record rows using `csv-parse`. */
export function parseCsvRecords(csvText: string): Array<Record<string, string>> {
  const cleaned = csvText.replace(/^\uFEFF/, '')
  if (!cleaned.trim()) return []
  const records = parseCsvSync(cleaned, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  }) as Array<Record<string, string>>
  return records
}
