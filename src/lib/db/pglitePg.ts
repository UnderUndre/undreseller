import { EventEmitter } from 'events'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import pg from 'pg'

const DRIZZLE_PASSTHROUGH_OIDS = [1184, 1114, 1082, 1186, 1231, 1115, 1185, 1187, 1182] as const
const drizzleParsers: Record<number, (val: string) => string> = Object.fromEntries(
  DRIZZLE_PASSTHROUGH_OIDS.map((oid) => [oid, (val: string) => val]),
)

interface PgQueryConfig {
  text: string
  values?: unknown[]
  rowMode?: 'array' | 'object'
  types?: { getTypeParser?: (typeId: number, format?: string) => unknown }
}

interface PgQueryResult {
  rows: unknown[]
  rowCount: number
  fields: Array<{ name: string; dataTypeID: number }>
  command: string
}

declare global {
  var __undresellerPglitePromise: Promise<PGlite> | undefined
  var __undresellerPgliteTxQueue: Promise<void> | undefined
  var __undresellerPgliteFallbackActive: boolean | undefined
}

/**
 * Returns true if the app is currently using the embedded PGlite database
 * (either selected upfront or activated via runtime fallback).
 */
export function isUsingEmbeddedPglite(): boolean {
  return shouldUseEmbeddedPglite() || Boolean(globalThis.__undresellerPgliteFallbackActive)
}

/**
 * Determines whether the app should use the embedded PGlite PostgreSQL engine
 * instead of connecting to an external Postgres server over TCP.
 */
export function shouldUseEmbeddedPglite(): boolean {
  if (process.env.USE_PGLITE === 'true') return true
  if (process.env.USE_PGLITE === 'false') return false
  if (process.env.EXTERNAL_POSTGRES === 'true') return false
  if (process.env.SQL_HOST) return false

  const url = process.env.DATABASE_URL?.trim()
  if (!url) return true

  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === 'postgres'
  } catch {
    // Malformed or placeholder DATABASE_URL (pg falls back to 127.0.0.1:5432)
    return true
  }
}

const CONNECTION_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ENOENT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ECONNRESET',
])

function isConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { code?: unknown; message?: unknown; errors?: unknown[] }
  if (typeof e.code === 'string' && CONNECTION_ERROR_CODES.has(e.code)) {
    return true
  }
  if (Array.isArray(e.errors) && e.errors.some((inner) => isConnectionError(inner))) {
    return true
  }
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : ''
  return (
    msg.includes('econnrefused') ||
    msg.includes('enotfound') ||
    msg.includes('eai_again') ||
    msg.includes('etimedout') ||
    msg.includes('ehostunreach') ||
    msg.includes('timeout expired') ||
    msg.includes('connection terminated') ||
    msg.includes('could not connect')
  )
}

async function createPgliteInstance(): Promise<PGlite> {
  const isBuildPhase = process.env.NEXT_PHASE === 'phase-production-build'
  const dataDir = isBuildPhase ? 'memory://' : path.join(os.tmpdir(), 'undreseller-pglite-data')

  if (dataDir !== 'memory://') {
    try {
      fs.rmSync(path.join(dataDir, 'postmaster.pid'), { force: true })
    } catch {
      // Non-fatal
    }
  }

  let db: PGlite
  try {
    db = new PGlite(dataDir, { extensions: { btree_gist } })
    await db.waitReady
  } catch (err) {
    console.warn('[db] Falling back to in-memory PGlite:', err instanceof Error ? err.message : err)
    db = new PGlite('memory://', { extensions: { btree_gist } })
    await db.waitReady
  }

  try {
    await db.exec('CREATE EXTENSION IF NOT EXISTS btree_gist;')
  } catch {
    // Non-fatal if extension is unavailable in memory mode
  }

  return db
}

function getSharedPglite(): Promise<PGlite> {
  if (!globalThis.__undresellerPglitePromise) {
    globalThis.__undresellerPglitePromise = createPgliteInstance()
  }
  return globalThis.__undresellerPglitePromise
}

function acquireTxLock(): Promise<() => void> {
  const prev = globalThis.__undresellerPgliteTxQueue ?? Promise.resolve()
  let release!: () => void
  const next = new Promise<void>((resolve) => {
    release = resolve
  })
  globalThis.__undresellerPgliteTxQueue = prev.then(() => next)
  return prev.then(() => release)
}

async function executeOnPglite(
  db: PGlite,
  queryOrConfig: string | PgQueryConfig,
  values?: unknown[],
): Promise<PgQueryResult> {
  const isObj = typeof queryOrConfig === 'object' && queryOrConfig !== null
  const text = isObj ? queryOrConfig.text : queryOrConfig
  const rawParams = Array.isArray(values)
    ? values
    : isObj && Array.isArray(queryOrConfig.values)
      ? queryOrConfig.values
      : undefined
  const params = rawParams?.map((v) => (v === undefined ? null : v))
  const rowMode: 'array' | 'object' = isObj && queryOrConfig.rowMode === 'array' ? 'array' : 'object'
  const parsers = isObj && queryOrConfig.types?.getTypeParser ? drizzleParsers : undefined

  try {
    const res = await db.query(text, params, { rowMode, parsers })
    return {
      rows: res.rows,
      rowCount: res.affectedRows ?? res.rows.length,
      fields: res.fields ?? [],
      command: '',
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    // Multi-statement DDL/migrations (no params) must use exec() in PGlite
    if ((!params || params.length === 0) && msg.includes('multiple commands')) {
      const results = await db.exec(text, { rowMode, parsers })
      const last = results[results.length - 1]
      return {
        rows: last?.rows ?? [],
        rowCount: last?.affectedRows ?? last?.rows?.length ?? 0,
        fields: last?.fields ?? [],
        command: '',
      }
    }
    throw err
  }
}

const BEGIN_RE = /^\s*BEGIN\b/i
const END_TX_RE = /^\s*(COMMIT|ROLLBACK)\b/i
const SAVEPOINT_ROLLBACK_RE = /^\s*ROLLBACK\s+TO\b/i

class PGliteClient extends EventEmitter {
  private releaseTxLock: (() => void) | null = null

  async connect(): Promise<void> {
    await getSharedPglite()
  }

  async query(
    queryOrConfig: string | PgQueryConfig,
    valuesOrCb?: unknown[] | ((err: Error | null, res?: PgQueryResult) => void),
    maybeCb?: (err: Error | null, res?: PgQueryResult) => void,
  ): Promise<PgQueryResult> {
    const cb = typeof valuesOrCb === 'function' ? valuesOrCb : maybeCb
    const values = Array.isArray(valuesOrCb) ? valuesOrCb : undefined

    const run = async (): Promise<PgQueryResult> => {
      const db = await getSharedPglite()
      const text = typeof queryOrConfig === 'string' ? queryOrConfig : queryOrConfig.text

      if (BEGIN_RE.test(text) && !this.releaseTxLock) {
        this.releaseTxLock = await acquireTxLock()
        try {
          return await executeOnPglite(db, queryOrConfig, values)
        } catch (err) {
          this.releaseTxLock()
          this.releaseTxLock = null
          throw err
        }
      }

      if (END_TX_RE.test(text) && !SAVEPOINT_ROLLBACK_RE.test(text) && this.releaseTxLock) {
        const unlock = this.releaseTxLock
        this.releaseTxLock = null
        try {
          return await executeOnPglite(db, queryOrConfig, values)
        } finally {
          unlock()
        }
      }

      return await executeOnPglite(db, queryOrConfig, values)
    }

    if (cb) {
      run()
        .then((res) => cb(null, res))
        .catch((err) => cb(err instanceof Error ? err : new Error(String(err))))
      return { rows: [], rowCount: 0, fields: [], command: '' }
    }

    return run()
  }

  release(): void {
    if (this.releaseTxLock) {
      const unlock = this.releaseTxLock
      this.releaseTxLock = null
      getSharedPglite()
        .then((db) => db.query('ROLLBACK'))
        .catch(() => {})
        .finally(() => unlock())
    }
  }

  async end(): Promise<void> {
    this.release()
  }
}

class PGlitePool extends EventEmitter {
  totalCount = 1
  idleCount = 1
  waitingCount = 0

  constructor(_options?: unknown) {
    super()
  }

  async connect(): Promise<PGliteClient> {
    const client = new PGliteClient()
    await client.connect()
    return client
  }

  async query(
    queryOrConfig: string | PgQueryConfig,
    valuesOrCb?: unknown[] | ((err: Error | null, res?: PgQueryResult) => void),
    maybeCb?: (err: Error | null, res?: PgQueryResult) => void,
  ): Promise<PgQueryResult> {
    const client = new PGliteClient()
    return client.query(queryOrConfig, valuesOrCb, maybeCb)
  }

  async end(): Promise<void> {
    // Keep shared PGlite instance alive across Next.js hot reloads
  }
}

class ResilientPool extends EventEmitter {
  private realPool: pg.Pool | null = null
  private fallbackPool: PGlitePool | null = null
  private verifiedReal = false

  constructor(options?: pg.PoolConfig) {
    super()
    if (globalThis.__undresellerPgliteFallbackActive) {
      this.fallbackPool = new PGlitePool()
    } else {
      const poolOpts: pg.PoolConfig = {
        connectionTimeoutMillis: 2500,
        ...(options ?? {}),
      }
      this.realPool = new pg.Pool(poolOpts)
      this.realPool.on('error', (err) => {
        if (this.fallbackPool) return
        this.emit('error', err)
      })
    }
  }

  get totalCount(): number {
    return this.fallbackPool ? this.fallbackPool.totalCount : (this.realPool?.totalCount ?? 0)
  }

  get idleCount(): number {
    return this.fallbackPool ? this.fallbackPool.idleCount : (this.realPool?.idleCount ?? 0)
  }

  get waitingCount(): number {
    return this.fallbackPool ? this.fallbackPool.waitingCount : (this.realPool?.waitingCount ?? 0)
  }

  private activateFallback(err: unknown): PGlitePool {
    if (!this.fallbackPool) {
      const msg = err instanceof Error ? err.message : String(err)
      console.warn(
        `[db] External Postgres unreachable (${msg}); falling back to embedded PGlite.`,
      )
      globalThis.__undresellerPgliteFallbackActive = true
      const stale = this.realPool
      this.realPool = null
      if (stale) {
        stale.end().catch(() => {})
      }
      this.fallbackPool = new PGlitePool()
    }
    return this.fallbackPool
  }

  async connect(): Promise<pg.PoolClient | PGliteClient> {
    if (this.fallbackPool || globalThis.__undresellerPgliteFallbackActive) {
      if (!this.fallbackPool) this.fallbackPool = new PGlitePool()
      return this.fallbackPool.connect()
    }

    try {
      const client = await this.realPool!.connect()
      this.verifiedReal = true
      return client
    } catch (err) {
      if (!this.verifiedReal && isConnectionError(err)) {
        const fb = this.activateFallback(err)
        return fb.connect()
      }
      throw err
    }
  }

  async query(
    queryOrConfig: string | PgQueryConfig,
    valuesOrCb?: unknown[] | ((err: Error | null, res?: PgQueryResult) => void),
    maybeCb?: (err: Error | null, res?: PgQueryResult) => void,
  ): Promise<PgQueryResult> {
    if (this.fallbackPool || globalThis.__undresellerPgliteFallbackActive) {
      if (!this.fallbackPool) this.fallbackPool = new PGlitePool()
      return this.fallbackPool.query(queryOrConfig, valuesOrCb, maybeCb)
    }

    try {
      const res = await (this.realPool as unknown as {
        query: (
          q: string | PgQueryConfig,
          v?: unknown[] | ((err: Error | null, res?: PgQueryResult) => void),
          cb?: (err: Error | null, res?: PgQueryResult) => void,
        ) => Promise<PgQueryResult>
      }).query(queryOrConfig, valuesOrCb, maybeCb)
      this.verifiedReal = true
      return res
    } catch (err) {
      if (!this.verifiedReal && isConnectionError(err)) {
        const fb = this.activateFallback(err)
        return fb.query(queryOrConfig, valuesOrCb, maybeCb)
      }
      throw err
    }
  }

  async end(): Promise<void> {
    if (this.realPool) {
      const pool = this.realPool
      this.realPool = null
      await pool.end().catch(() => {})
    }
    if (this.fallbackPool) {
      await this.fallbackPool.end()
    }
  }
}

export function getResilientPg(): typeof pg {
  if (shouldUseEmbeddedPglite()) {
    return {
      ...pg,
      Pool: PGlitePool as unknown as typeof pg.Pool,
      Client: PGliteClient as unknown as typeof pg.Client,
    } as typeof pg
  }

  if (process.env.VITEST === 'true' || process.env.REQUIRE_EXTERNAL_POSTGRES === 'true') {
    return pg
  }

  return {
    ...pg,
    Pool: ResilientPool as unknown as typeof pg.Pool,
  } as typeof pg
}
