import createMiddleware from 'next-intl/middleware'
import { NextResponse, type NextRequest } from 'next/server'

import { locales, defaultLocale } from './i18n/request'

const intlMiddleware = createMiddleware({
  locales,
  defaultLocale,
  localePrefix: 'always',
})

const TMA_MAX_AGE_SEC = 24 * 60 * 60

function parseAllowedEmbedOrigins(): string[] {
  const raw = process.env.EMBED_ALLOWED_ORIGINS || ''
  if (!raw.trim()) return []
  const valid: string[] = []
  for (const part of raw.split(',')) {
    const trimmed = part.trim()
    if (!trimmed || trimmed.includes('*')) continue
    try {
      const u = new URL(trimmed)
      if (u.protocol === 'https:' && u.origin === trimmed) {
        valid.push(trimmed)
      }
    } catch {
      // Skip invalid entries
    }
    if (valid.length >= 20) break
  }
  return valid
}

/** Edge-compatible Web Crypto verifier for Telegram WebApp initData (spec 018 FR-018-09). */
async function verifyTelegramInitDataEdge(initDataRaw: string, botToken: string): Promise<boolean> {
  if (!botToken || !initDataRaw.includes('=')) return false
  const params = new URLSearchParams(initDataRaw)
  const receivedHash = params.get('hash')
  if (!receivedHash || !/^[0-9a-f]{64}$/i.test(receivedHash)) return false

  const authDate = Number(params.get('auth_date'))
  const nowSec = Math.floor(Date.now() / 1000)
  if (!Number.isFinite(authDate) || nowSec - authDate > TMA_MAX_AGE_SEC || authDate - nowSec > 300) {
    return false
  }

  const pairs: string[] = []
  params.forEach((value, key) => {
    if (key !== 'hash') pairs.push(`${key}=${value}`)
  })
  pairs.sort((a, b) => a.localeCompare(b))
  const dataCheckString = pairs.join('\n')

  const enc = new TextEncoder()
  const webAppKey = await crypto.subtle.importKey(
    'raw',
    enc.encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const secretBytes = await crypto.subtle.sign('HMAC', webAppKey, enc.encode(botToken))
  const checkKey = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sigBuf = await crypto.subtle.sign('HMAC', checkKey, enc.encode(dataCheckString))
  const expectedHex = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

  if (expectedHex.length !== receivedHash.length) return false
  let diff = 0
  const lowReceived = receivedHash.toLowerCase()
  for (let i = 0; i < expectedHex.length; i++) {
    diff |= expectedHex.charCodeAt(i) ^ lowReceived.charCodeAt(i)
  }
  return diff === 0
}

function isBookingPath(pathname: string): boolean {
  return /^\/(?:ru|en)\/book(?:\/|$)/.test(pathname) || /^\/book(?:\/|$)/.test(pathname)
}

/**
 * Locale detection + Spec 018 runtime security headers (CSP frame-ancestors
 * for /book/* embed allow-list + optional Telegram Mini App initData HMAC guard).
 */
export default async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl
  const onBook = isBookingPath(pathname)

  // Telegram Mini App initData verification when explicitly presented on /book/*
  if (onBook && process.env.TMA_ENABLED === 'true') {
    const initData =
      request.headers.get('x-telegram-init-data') || request.nextUrl.searchParams.get('tgInitData')
    if (initData) {
      const botToken = process.env.TELEGRAM_CLIENT_BOT_TOKEN || ''
      const ok = await verifyTelegramInitDataEdge(initData, botToken)
      if (!ok) {
        return NextResponse.json({ error: 'INVALID_TELEGRAM_INIT_DATA' }, { status: 401 })
      }
    }
  }

  const response = intlMiddleware(request)

  const strictFrames =
    process.env.NODE_ENV === 'production' || process.env.STRICT_FRAME_HEADERS === 'true'
  const allowedOrigins = parseAllowedEmbedOrigins()

  if (onBook && allowedOrigins.length > 0) {
    // Allow embedding strictly on configured https:// origins; omit X-Frame-Options
    response.headers.delete('X-Frame-Options')
    response.headers.set(
      'Content-Security-Policy',
      `frame-ancestors 'self' ${allowedOrigins.join(' ')}`,
    )
  } else if (strictFrames) {
    response.headers.set('X-Frame-Options', 'SAMEORIGIN')
    response.headers.set('Content-Security-Policy', "frame-ancestors 'self'")
  }

  return response
}

export const config = {
  matcher: ['/((?!api|_next|_vercel|admin|.*\\..*).*)'],
}
