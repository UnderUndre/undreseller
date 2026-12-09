import crypto from 'node:crypto'

export interface TelegramInitDataResult {
  ok: boolean
  reason?: 'MISSING_TOKEN' | 'INVALID_FORMAT' | 'MISSING_HASH' | 'AUTH_EXPIRED' | 'BAD_SIGNATURE'
  userId?: number
  username?: string
  authDate?: number
}

export const TMA_MAX_AGE_SEC = 24 * 60 * 60

/**
 * Official Telegram WebApp `initData` HMAC-SHA-256 verifier (spec 018 FR-018-09).
 * secret_key = HMAC-SHA-256("WebAppData", botToken)
 * check_hash = HMAC-SHA-256(secret_key, sorted data_check_string)
 * Rejects stale `auth_date` older than 24 hours.
 */
export function verifyTelegramInitData(
  initDataRaw: string,
  botToken: string,
  nowSec = Math.floor(Date.now() / 1000),
): TelegramInitDataResult {
  if (!botToken) {
    return { ok: false, reason: 'MISSING_TOKEN' }
  }
  if (!initDataRaw || !initDataRaw.includes('=')) {
    return { ok: false, reason: 'INVALID_FORMAT' }
  }

  const params = new URLSearchParams(initDataRaw)
  const receivedHash = params.get('hash')
  if (!receivedHash || !/^[0-9a-f]{64}$/i.test(receivedHash)) {
    return { ok: false, reason: 'MISSING_HASH' }
  }

  const authDateRaw = params.get('auth_date')
  const authDate = authDateRaw ? Number(authDateRaw) : NaN
  if (!Number.isFinite(authDate) || nowSec - authDate > TMA_MAX_AGE_SEC || authDate - nowSec > 300) {
    return { ok: false, reason: 'AUTH_EXPIRED' }
  }

  const pairs: string[] = []
  params.forEach((value, key) => {
    if (key !== 'hash') {
      pairs.push(`${key}=${value}`)
    }
  })
  pairs.sort((a, b) => a.localeCompare(b))
  const dataCheckString = pairs.join('\n')

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest()
  const expectedHex = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex')

  const a = Buffer.from(receivedHash.toLowerCase(), 'hex')
  const b = Buffer.from(expectedHex.toLowerCase(), 'hex')
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: 'BAD_SIGNATURE' }
  }

  let userId: number | undefined
  let username: string | undefined
  const userJson = params.get('user')
  if (userJson) {
    try {
      const parsed = JSON.parse(userJson) as { id?: number; username?: string }
      if (typeof parsed.id === 'number') userId = parsed.id
      if (typeof parsed.username === 'string') username = parsed.username
    } catch {
      // Ignore malformed optional user blob
    }
  }

  return { ok: true, userId, username, authDate }
}

/** Helper to sign test/internal Telegram WebApp initData payloads. */
export function signTelegramInitData(
  fields: Record<string, string>,
  botToken: string,
): string {
  const entries = Object.entries(fields)
    .filter(([k]) => k !== 'hash')
    .sort(([a], [b]) => a.localeCompare(b))
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join('\n')
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest()
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex')

  const params = new URLSearchParams()
  for (const [k, v] of entries) params.set(k, v)
  params.set('hash', hash)
  return params.toString()
}
