import type { PriceUnitMode } from './types'

export type PriceParseResult =
  | { ok: true; cents: number }
  | { ok: false; code: 'UNSUPPORTED_CURRENCY' | 'INVALID_PRICE'; message: string }

const UNSUPPORTED_CURRENCY_RE =
  /(?:₽|€|£|¥|₴|₸|₺|₹|\b(?:RUB|RUR|EUR|GBP|AED|JPY|CNY|UAH|KZT|TRY|CAD|AUD|CHF|AMD|GEL|PLN|INR)\b)/i

/**
 * Parse and normalize a catalog price into integer USD cents.
 *
 * - `minor_cents` (default for canonical JSONL / Square raw cents):
 *   integer inputs are kept as cents; string inputs with `$` or decimal point
 *   are parsed as major USD unless strictly integer digits.
 * - `major_usd` (default for human CSV / XLSX / Fresha / YCLIENTS):
 *   parses `"$45.00"`, `"45,50"`, `"45 USD"`, `"1 200.50"`, `45` -> `4500`.
 * - Non-USD currencies (`RUB`, `EUR`, `AED`, `GBP`, `₽`, `€`, `£`, etc.)
 *   fail closed with `UNSUPPORTED_CURRENCY`.
 */
export function parsePriceToUsdCents(
  raw: number | string | null | undefined,
  unit: PriceUnitMode = 'minor_cents',
): PriceParseResult {
  if (raw === null || raw === undefined) {
    return { ok: false, code: 'INVALID_PRICE', message: 'Price is missing' }
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) {
      return { ok: false, code: 'INVALID_PRICE', message: 'Price must be a non-negative number' }
    }
    if (unit === 'minor_cents') {
      if (!Number.isInteger(raw)) {
        return {
          ok: false,
          code: 'INVALID_PRICE',
          message: 'minor_cents price must be an integer number of cents',
        }
      }
      return { ok: true, cents: raw }
    }
    return { ok: true, cents: Math.round(raw * 100) }
  }

  if (typeof raw !== 'string') {
    return { ok: false, code: 'INVALID_PRICE', message: 'Unsupported price type' }
  }

  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, code: 'INVALID_PRICE', message: 'Price string is empty' }
  }

  if (UNSUPPORTED_CURRENCY_RE.test(trimmed)) {
    return {
      ok: false,
      code: 'UNSUPPORTED_CURRENCY',
      message: `Unsupported currency in "${trimmed}". Only USD is accepted.`,
    }
  }

  // Strip allowed USD markers ($ or USD) and spaces/NBSP
  const stripped = trimmed
    .replace(/\bUSD\b/gi, '')
    .replace(/\$/g, '')
    .replace(/[\s\u00A0\u202F]+/g, '')

  if (!stripped) {
    return { ok: false, code: 'INVALID_PRICE', message: `Invalid price "${trimmed}"` }
  }

  // Reject any remaining non-numeric symbols (unknown currency codes like "CHF" or junk)
  if (/[^0-9.,+-]/.test(stripped)) {
    // Check if trailing/leading letters look like an unknown 3-letter currency
    if (/[A-Za-z]{2,}/.test(stripped)) {
      return {
        ok: false,
        code: 'UNSUPPORTED_CURRENCY',
        message: `Unsupported currency marker in "${trimmed}". Only USD is accepted.`,
      }
    }
    return { ok: false, code: 'INVALID_PRICE', message: `Invalid price syntax "${trimmed}"` }
  }

  if (stripped.startsWith('-')) {
    return { ok: false, code: 'INVALID_PRICE', message: 'Price cannot be negative' }
  }

  // Handle thousand separators vs decimal comma:
  // "1,200.50" -> "1200.50"; "45,50" -> "45.50"; "1.200,50" -> "1200.50"
  let normalized = stripped.replace(/^\+/, '')
  const hasComma = normalized.includes(',')
  const hasDot = normalized.includes('.')

  if (hasComma && hasDot) {
    const lastComma = normalized.lastIndexOf(',')
    const lastDot = normalized.lastIndexOf('.')
    if (lastComma > lastDot) {
      // European "1.200,50"
      normalized = normalized.replace(/\./g, '').replace(',', '.')
    } else {
      // US "1,200.50"
      normalized = normalized.replace(/,/g, '')
    }
  } else if (hasComma) {
    const parts = normalized.split(',')
    if (parts.length === 2 && parts[1].length <= 2) {
      normalized = `${parts[0]}.${parts[1]}`
    } else if (parts.length > 1 && parts.slice(1).every((p) => p.length === 3)) {
      normalized = parts.join('')
    } else {
      return { ok: false, code: 'INVALID_PRICE', message: `Ambiguous comma format in "${trimmed}"` }
    }
  }

  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) {
    return {
      ok: false,
      code: 'INVALID_PRICE',
      message: `Price "${trimmed}" must have at most 2 decimal places`,
    }
  }

  const hasExplicitMajorSyntax = /\$|\bUSD\b|[.,]/i.test(trimmed)
  if (unit === 'minor_cents' && !hasExplicitMajorSyntax) {
    const cents = Number.parseInt(normalized, 10)
    if (!Number.isSafeInteger(cents) || cents < 0) {
      return { ok: false, code: 'INVALID_PRICE', message: `Price out of range: "${trimmed}"` }
    }
    return { ok: true, cents }
  }

  const numeric = Number(normalized)
  if (!Number.isFinite(numeric) || numeric < 0) {
    return { ok: false, code: 'INVALID_PRICE', message: `Invalid numeric price "${trimmed}"` }
  }
  const cents = Math.round(numeric * 100)
  if (!Number.isSafeInteger(cents)) {
    return { ok: false, code: 'INVALID_PRICE', message: `Price overflow: "${trimmed}"` }
  }
  return { ok: true, cents }
}

/** Format integer USD cents as "$45.00" */
export function formatUsdCents(cents: number | null | undefined): string {
  if (typeof cents !== 'number' || !Number.isFinite(cents)) return '$0.00'
  return `$${(cents / 100).toFixed(2)}`
}
