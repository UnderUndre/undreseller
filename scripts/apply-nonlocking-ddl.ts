import { sql } from '@payloadcms/db-postgres'

/**
 * apply-nonlocking-ddl (spec 017 FR-1701, T009 — Constitution X): completes the
 * Expand phase for the 5 new `payload_locked_documents_rels` columns AFTER
 * `payload migrate` — the migration adds metadata-only columns + NOT VALID FKs;
 * this script (run OUTSIDE any transaction) creates the 5 indexes
 * CONCURRENTLY and VALIDATEs the FKs, with bounded lock/statement timeouts,
 * invalid-index cleanup before retry, and a readiness gate.
 *
 * REQUIRED BY: deploy/readiness entrypoint (T070) and the schema-parity
 * fixtures (T013). `payload migrate` alone is NOT a completed Expand phase.
 *
 * Idempotent + resumable: re-run after a lock timeout or partial failure is safe.
 * Exit codes: 0 = all objects present/valid; nonzero = readiness BLOCKED.
 */

const REL_COLUMNS: Array<{ collection: string; column: string }> = [
  { collection: 'membership_plans', column: 'membership_plans_id' },
  { collection: 'plan_versions', column: 'plan_versions_id' },
  { collection: 'memberships', column: 'memberships_id' },
  { collection: 'credit_ledger', column: 'credit_ledger_id' },
  { collection: 'consent_records', column: 'consent_records_id' },
]

const FK_NAMES = REL_COLUMNS.map(
  ({ collection }) => `payload_locked_documents_rels_${collection}_fk`,
)
const INDEX_NAMES = REL_COLUMNS.map(
  ({ collection }) => `payload_locked_documents_rels_${collection}_id_idx`,
)

type Database = {
  drizzle: unknown
  execute: (args: {
    drizzle: unknown
    sql: ReturnType<typeof sql>
  }) => Promise<{ rows?: Array<Record<string, unknown>> }>
}

async function main(): Promise<void> {
  ;(process.env as { NODE_ENV?: string }).NODE_ENV = 'development'
  process.env.PAYLOAD_MIGRATING = 'true'
  process.env.DISABLE_PAYLOAD_HMR = 'true'
  process.env.PAYLOAD_DISABLE_DEPENDENCY_CHECKER = 'true'
  const { getPayload } = await import('payload')
  const config = await (await import('@payload-config')).default
  const payload = await getPayload({
    config: {
      ...config,
      typescript: { ...config.typescript, autoGenerate: false },
    },
  })
  const db = payload.db as unknown as Database

  const run = async (query: ReturnType<typeof sql>): Promise<Array<Record<string, unknown>>> => {
    const res = await db.execute({ drizzle: db.drizzle, sql: query })
    return res.rows ?? []
  }

  // Bounded statement scope for every DDL statement in this run.
  await db.execute({ drizzle: db.drizzle, sql: sql`SET lock_timeout = '5s'; SET statement_timeout = '60s';` })

  const blocked: string[] = []
  const checkOnly = process.argv.includes('--check-only')

  if (!checkOnly) {
    for (const { collection, column } of REL_COLUMNS) {
      const name = `payload_locked_documents_rels_${collection}_id_idx`
      // Cleanup: an invalid index (left by a killed CONCURRENTLY build) must be
      // dropped before a retry — a CREATE ... CONCURRENTLY on the same name fails
      // with `relation ... already exists` while being unusable.
      const invalid = await run(sql`
        SELECT 1 FROM pg_index
        WHERE indexrelid = to_regclass(${name}) AND NOT indisvalid`)
      if (invalid.length > 0) {
        payload.logger.warn({ message: `apply-nonlocking-ddl: dropping invalid index ${name} before retry` })
        await db.execute({ drizzle: db.drizzle, sql: sql`DROP INDEX CONCURRENTLY IF EXISTS ${sql.raw(`"${name}"`)}` })
      }
      const exists = await run(sql`
        SELECT 1 FROM pg_indexes WHERE indexname = ${name}`)
      if (exists.length === 0) {
        // Each CONCURRENTLY statement runs standalone (autocommit) — allowed
        // only outside a transaction block.
        await db.execute({
          drizzle: db.drizzle,
          sql: sql`CREATE INDEX CONCURRENTLY IF NOT EXISTS ${sql.raw(`"${name}"`)} ON "payload_locked_documents_rels" USING btree (${sql.raw(`"${column}"`)})`,
        })
      }
    }

    for (const name of FK_NAMES) {
      // Validate the NOT VALID constraint added by the migration.
      const notValid = await run(sql`
        SELECT 1 FROM pg_constraint c
        WHERE c.conname = ${name} AND c.conrelid = 'payload_locked_documents_rels'::regclass AND NOT c.convalidated`)
      if (notValid.length > 0) {
        await db.execute({
          drizzle: db.drizzle,
          sql: sql`ALTER TABLE "payload_locked_documents_rels" VALIDATE CONSTRAINT ${sql.raw(`"${name}"`)}`,
        })
      }
    }
  }

  // Readiness gate: every object must exist, be valid, and be validated.
  for (const name of INDEX_NAMES) {
    const ok = await run(sql`
      SELECT 1 FROM pg_index
      WHERE indexrelid = to_regclass(${name}) AND indisvalid AND indisready`)
    if (ok.length === 0) blocked.push(`index ${name} missing/invalid/not-ready`)
  }
  for (const name of FK_NAMES) {
    const ok = await run(sql`
      SELECT 1 FROM pg_constraint c
      WHERE c.conname = ${name} AND c.conrelid = 'payload_locked_documents_rels'::regclass AND c.convalidated`)
    if (ok.length === 0) blocked.push(`constraint ${name} missing/not-validated`)
  }

  if (blocked.length > 0) {
    payload.logger.error({ message: 'apply-nonlocking-ddl: readiness BLOCKED', blocked })
    process.exit(1)
  }
  payload.logger.info({ message: 'apply-nonlocking-ddl: Expand phase complete (indexes valid, FKs validated)' })
  process.exit(0)
}

void main().catch((err) => {
  console.error('apply-nonlocking-ddl failed:', err)
  process.exit(1)
})
