import type { Payload } from 'payload'
import { NextResponse } from 'next/server'

import { hasMinimumRole } from '@/access/roles'
import { checkRateLimit } from '@/lib/security/rateLimiter'

export interface CatalogActorUser {
  id: number
  email?: string | null
  roles?: string[] | null
}

export type CatalogAuthResult =
  | { ok: true; user: CatalogActorUser; authMethod: 'session' | 'api_key' }
  | { ok: false; response: NextResponse }

const RATE_LIMIT_MUTATING = { max: 10, windowMs: 60_000 }
const RATE_LIMIT_READ = { max: 30, windowMs: 60_000 }

/**
 * Normalize `Authorization: Bearer <key>` into Payload's `users API-Key <key>` format
 * so both standard Bearer tokens and native Payload API-Key headers work seamlessly.
 */
function buildPayloadAuthHeaders(req: Request): { headers: Headers; usedApiKey: boolean } {
  const headers = new Headers(req.headers)
  const rawAuth = req.headers.get('authorization')?.trim() ?? ''
  let usedApiKey = false

  if (/^Bearer\s+/i.test(rawAuth)) {
    const token = rawAuth.replace(/^Bearer\s+/i, '').trim()
    // JWTs have 3 dot-separated base64url segments; Payload API keys are UUIDs/hex
    if (token && token.split('.').length !== 3) {
      headers.set('authorization', `users API-Key ${token}`)
      usedApiKey = true
    }
  } else if (/^users\s+API-Key\s+/i.test(rawAuth)) {
    usedApiKey = true
  }

  return { headers, usedApiKey }
}

/**
 * Authorize an OWNER via either browser session cookie (`payload-token`) OR
 * an OWNER-scoped Payload API key (`Authorization: Bearer <key>` or `users API-Key <key>`).
 */
export async function authorizeCatalogOwner(
  req: Request,
  payload: Payload,
): Promise<CatalogAuthResult> {
  const { headers, usedApiKey } = buildPayloadAuthHeaders(req)

  let user: CatalogActorUser | null = null
  try {
    const result = await payload.auth({ headers })
    user = (result?.user as CatalogActorUser | null) ?? null
  } catch {
    user = null
  }

  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'UNAUTHORIZED', message: 'Authentication required' },
        { status: 401 },
      ),
    }
  }

  if (!hasMinimumRole(user.roles, 'OWNER')) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'FORBIDDEN', message: 'OWNER role is required for catalog operations' },
        { status: 403 },
      ),
    }
  }

  return {
    ok: true,
    user,
    authMethod: usedApiKey ? 'api_key' : 'session',
  }
}

/**
 * Authorize an OWNER strictly via browser session cookie (`payload-token`).
 * Explicitly strips the `Authorization` header so API keys can NEVER publish
 * staged drafts to the live storefront (spec 019 SEC-019-02).
 */
export async function authorizeCatalogSessionOwner(
  req: Request,
  payload: Payload,
): Promise<CatalogAuthResult> {
  const rawCookie = req.headers.get('cookie') ?? ''
  const hasSessionCookie = /(?:^|;\s*)payload-token=[^;]+/.test(rawCookie)

  if (!hasSessionCookie) {
    // Distinguish unauthenticated vs API-key attempt
    const hasAuthHeader = Boolean(req.headers.get('authorization')?.trim())
    if (hasAuthHeader) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            error: 'SESSION_REQUIRED_FOR_PUBLISH',
            message:
              'Publishing catalog drafts requires a human OWNER browser session cookie; API keys cannot publish.',
          },
          { status: 403 },
        ),
      }
    }
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'UNAUTHORIZED', message: 'OWNER browser session required' },
        { status: 401 },
      ),
    }
  }

  const cookieOnlyHeaders = new Headers()
  cookieOnlyHeaders.set('cookie', rawCookie)

  let user: CatalogActorUser | null = null
  try {
    const result = await payload.auth({ headers: cookieOnlyHeaders })
    user = (result?.user as CatalogActorUser | null) ?? null
  } catch {
    user = null
  }

  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'SESSION_REQUIRED_FOR_PUBLISH', message: 'Valid OWNER browser session cookie required' },
        { status: 403 },
      ),
    }
  }

  if (!hasMinimumRole(user.roles, 'OWNER')) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'FORBIDDEN', message: 'OWNER role is required to publish catalog batches' },
        { status: 403 },
      ),
    }
  }

  return { ok: true, user, authMethod: 'session' }
}

/**
 * Per-actor rate limiter for catalog admin endpoints:
 * - Mutating endpoints (`plan`, `apply`, `publish`, `rollback`, `clone`): 10 req / 60s
 * - Read endpoints (`schema`, `readiness`, `export`, `template`, `batches`): 30 req / 60s
 */
export function checkCatalogRateLimit(
  userId: number,
  bucket: 'mutating' | 'read',
): NextResponse | null {
  const cfg = bucket === 'mutating' ? RATE_LIMIT_MUTATING : RATE_LIMIT_READ
  const res = checkRateLimit(`catalog:${bucket}:${userId}`, cfg.max, cfg.windowMs)
  if (!res.allowed) {
    return NextResponse.json(
      {
        error: 'RATE_LIMITED',
        message: 'Too many catalog requests. Please retry after the cooldown.',
        retryAfterSec: res.retryAfterSec,
      },
      {
        status: 429,
        headers: { 'Retry-After': String(res.retryAfterSec) },
      },
    )
  }
  return null
}
