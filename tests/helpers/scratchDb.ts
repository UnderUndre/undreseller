import { spawnSync } from 'node:child_process'
import path from 'node:path'

/**
 * Scratch-DB harness (spec 017 FR-1701, T009): isolated `undreseller_scratch_*`
 * databases for the migrate-vs-push parity and guarded-down fixtures.
 *
 * Create/drop uses Payload's admin pool. Snapshot queries use `psql` inside the
 * local compose container; the MIGRATE/PUSH/APPLY/DOWN runners execute on the
 * host with an overridden DATABASE_URL.
 */

const DOCKER_CONTAINER = 'undreseller_db'

export const SCRATCH_PREFIX = 'undreseller_scratch_'

let adminUrlCache: string | null = null
let adminPoolCache: { query: (text: string) => Promise<unknown> } | null = null

async function adminPool(): Promise<{ query: (text: string) => Promise<unknown> }> {
  if (!adminPoolCache) {
    const { getPayload } = await import('payload')
    const config = await (await import('@payload-config')).default
    const payload = await getPayload({ config })
    adminPoolCache = (payload.db as unknown as {
      pool: { query: (text: string) => Promise<unknown> }
    }).pool
  }
  return adminPoolCache
}

function assertScratchName(name: string): void {
  if (!/^undreseller_scratch_[a-z0-9_]+$/i.test(name)) {
    throw new Error(`scratchDb: unsafe scratch database name: ${name}`)
  }
}

export function adminDatabaseUrl(): string {
  if (!adminUrlCache) {
    const url = process.env.DATABASE_URL ?? process.env.DATABASE_URI ?? ''
    if (!url) throw new Error('scratchDb: DATABASE_URL missing (load test.env first)')
    adminUrlCache = url
  }
  return adminUrlCache
}

export function scratchUrl(name: string): string {
  const url = adminDatabaseUrl()
  const idx = url.lastIndexOf('/')
  return `${url.slice(0, idx + 1)}${name}`
}

interface PsqlResult {
  ok: boolean
  stdout: string
  stderr: string
}

function psql(db: string, sqlText: string, expectRows: boolean): PsqlResult {
  const user = decodeURIComponent(new URL(adminDatabaseUrl()).username)
  const args = ['exec', '-i', DOCKER_CONTAINER, 'psql', '-U', user, '-d', db, '-v', 'ON_ERROR_STOP=1']
  if (expectRows) args.push('-A', '-t')
  const res = spawnSync('docker', args, {
    input: `${sqlText}\n`,
    encoding: 'utf-8',
    timeout: 120_000,
  })
  return { ok: res.status === 0, stdout: res.stdout ?? '', stderr: res.stderr ?? '' }
}

/** psql over JSON rows: `SELECT row_to_json(t) FROM (<query>) t` — one JSON object per line. */
export function queryScratch(db: string, innerSelect: string): Array<Record<string, unknown>> {
  const res = psql(db, `SELECT row_to_json(t) AS row_json FROM (${innerSelect}) t`, true)
  if (!res.ok) throw new Error(`scratchDb query failed on ${db}: ${res.stderr.slice(-500)}`)
  return res.stdout
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{'))
    .map((l) => JSON.parse(l) as Record<string, unknown>)
}

/** DDL/DML without result parsing (idempotent scripts, seeds, drops). */
export function psqlExec(db: string, sqlText: string): PsqlResult {
  return psql(db, sqlText, false)
}

export async function createScratchDb(name: string): Promise<void> {
  assertScratchName(name)
  const pool = await adminPool()
  await pool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
  await pool.query(`CREATE DATABASE "${name}"`)
}

export async function dropScratchDb(name: string): Promise<void> {
  assertScratchName(name)
  const pool = await adminPool()
  await pool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
}

// ---- spawned CLIs on the host ---------------------------------------------

export interface CliResult {
  status: number
  stdout: string
  stderr: string
}

function spawnCli(command: string, scratchName: string, timeoutMs = 420_000): CliResult {
  const repoRoot = path.resolve(__dirname, '..', '..')
  const res = spawnSync(command, {
    cwd: repoRoot,
    encoding: 'utf-8',
    shell: true,
    timeout: timeoutMs,
    env: {
      ...process.env,
      DATABASE_URL: scratchUrl(scratchName),
      // The CLI boots the full Payload config: never let a real gateway key
      // leak into fixture runs (E2E seam fails closed instead).
      E2E_GATEWAY: 'fake',
      // Scratch databases live on the real docker PG — a localhost
      // DATABASE_URL must not route spawned CLIs to the embedded PGlite shim.
      USE_PGLITE: 'false',
    },
  })
  return { status: res.status ?? -1, stdout: res.stdout ?? '', stderr: res.stderr ?? '' }
}

export function runMigrationsOn(scratchName: string): CliResult {
  // In-process adapter migrate (payload.db.migrate) — the CLI `payload migrate`
  // hangs >420s on the SECOND in-session spawn (orphaned bundler service,
  // zcode 2026-11-30); getPayload boots in ~5s like push-schema.
  return spawnCli('pnpm exec tsx scripts/migrate-up.ts', scratchName)
}

export function runPushSchemaOn(scratchName: string): CliResult {
  return spawnCli('pnpm exec tsx scripts/push-schema.ts', scratchName)
}

export function runApplyNonLockingOn(scratchName: string): CliResult {
  return spawnCli('pnpm exec tsx scripts/apply-nonlocking-ddl.ts', scratchName)
}

export function runExpandReadinessOn(scratchName: string): CliResult {
  return spawnCli('pnpm exec tsx scripts/apply-nonlocking-ddl.ts --check-only', scratchName)
}

export function runMigrateDownOn(scratchName: string): CliResult {
  return spawnCli('pnpm exec tsx scripts/migrate-down-017.ts', scratchName)
}
