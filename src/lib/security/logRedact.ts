/**
 * Log & telemetry scrubbing utility (spec 018 FR-018-15 / NFR-018-07):
 * Ensures no raw IP addresses, emails, gift-card/referral codes, or auth/API
 * secrets are emitted into structured logs or telemetry payloads.
 */

const SENSITIVE_KEY_RE =
  /(email|phone|ip|clientip|token|secret|password|authorization|cookie|initdata|giftcardcode|referralcode|code|privatekey|cert)/i

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const IPV4_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g
const IPV6_RE = /\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{1,4}\b/gi
const BEARER_RE = /\b(Bearer|ApplePass)\s+[A-Za-z0-9._~+/=-]+/gi
const STRIPE_SECRET_RE = /\b(sk|whsec|rk)_(live|test)_[A-Za-z0-9]+\b/g
const HEX_128_CODE_RE = /\b(?:GC-|REF-)?[0-9A-F]{24,32}\b/g

export function redactString(input: string): string {
  return input
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(STRIPE_SECRET_RE, '[REDACTED_SECRET]')
    .replace(BEARER_RE, '$1 [REDACTED_TOKEN]')
    .replace(IPV4_RE, '[REDACTED_IP]')
    .replace(IPV6_RE, '[REDACTED_IP]')
    .replace(HEX_128_CODE_RE, '[REDACTED_CODE]')
}

export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[TRUNCATED]'
  if (value === null || value === undefined) return value
  if (typeof value === 'string') return redactString(value)
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1))
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      // Allow known safe hash fields (e.g. ipHash, emailHash, policyHash)
      if (/hash$/i.test(key)) {
        out[key] = typeof val === 'string' ? val.slice(0, 12) + '…' : val
      } else if (SENSITIVE_KEY_RE.test(key)) {
        out[key] = '[REDACTED]'
      } else {
        out[key] = redactValue(val, depth + 1)
      }
    }
    return out
  }
  return '[REDACTED]'
}

export function redactLogPayload(payload: Record<string, unknown>): Record<string, unknown> {
  return redactValue(payload, 0) as Record<string, unknown>
}
