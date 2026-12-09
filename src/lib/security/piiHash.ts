import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

const DEV_FALLBACK_SALT = 'undreseller-dev-pii-salt-do-not-use-in-prod'

function getPiiHashSalt(): string {
  const configured = process.env.PII_HASH_SALT?.trim()
  if (configured && configured.length >= 16) return configured
  if (process.env.NODE_ENV === 'production') {
    throw new Error('PII_HASH_SALT environment variable must be configured (>= 16 chars) in production')
  }
  return DEV_FALLBACK_SALT
}

/** Normalize an email (trim + lowercase) before salted SHA-256 hashing. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

/** Normalize an IP address (trim + strip IPv4-mapped IPv6 prefix). */
export function normalizeIp(ip: string): string {
  return ip.trim().toLowerCase().replace(/^::ffff:/, '')
}

/** Salted SHA-256 hex digest (64 chars) with domain separation. */
export function saltedSha256(domain: string, rawValue: string, saltOverride?: string): string {
  const salt = saltOverride ?? getPiiHashSalt()
  return createHash('sha256').update(`${salt}:${domain}:${rawValue}`).digest('hex')
}

export function hashEmail(email: string, saltOverride?: string): string {
  return saltedSha256('email', normalizeEmail(email), saltOverride)
}

export function hashIp(ip: string, saltOverride?: string): string {
  return saltedSha256('ip', normalizeIp(ip), saltOverride)
}

/** Hash a 128-bit gift card code (trimmed, uppercase, stripped separators). */
export function hashGiftCardCode(code: string, saltOverride?: string): string {
  const normalized = code.trim().toUpperCase().replace(/[\s-]+/g, '')
  return saltedSha256('giftcard', normalized, saltOverride)
}

/** Generate a salted authToken hash (`<saltHex>:<sha256Hex>`) for wallet passes. */
export function hashSaltedToken(token: string): string {
  const salt = randomBytes(16).toString('hex')
  const digest = createHash('sha256').update(`${salt}:${token}`).digest('hex')
  return `${salt}:${digest}`
}

/** Constant-time verification against a `<saltHex>:<sha256Hex>` value. */
export function verifySaltedToken(token: string, stored: string | null | undefined): boolean {
  if (!token || !stored) return false
  const idx = stored.indexOf(':')
  if (idx <= 0) return false
  const salt = stored.slice(0, idx)
  const expectedHex = stored.slice(idx + 1)
  if (!/^[0-9a-f]{64}$/i.test(expectedHex)) return false
  const actualHex = createHash('sha256').update(`${salt}:${token}`).digest('hex')
  return timingSafeEqual(Buffer.from(actualHex, 'hex'), Buffer.from(expectedHex, 'hex'))
}

/** Generate a 128-bit cryptographically random opaque code (32 hex chars, or formatted). */
export function generateOpaque128BitCode(prefix = ''): string {
  const raw = randomBytes(16).toString('hex').toUpperCase()
  return prefix ? `${prefix}${raw.slice(0, Math.max(16, 32 - prefix.length))}` : raw
}

/** Constant-time equality for equal-length hex/UTF-8 strings. */
export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}
