import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  createScratchDb,
  dropScratchDb,
  psqlExec,
  queryScratch,
  runApplyNonLockingOn,
  runExpandReadinessOn,
  runMigrateDownOn,
  runMigrationsOn,
  runPushSchemaOn,
} from '../helpers/scratchDb'

/**
 * Schema parity + guarded down fixtures (spec 017 US1, T013/T014; FR-1701..1704,
 * FR-1708, FR-1714, FR-1719; qoder F7/F8/F10). REAL migrations on REAL scratch
 * databases — no mocks (Constitution XII Level 1 evidence).
 *
 * Comparison scope: the 8 migration-owned tables + the 4 touched tables + both
 * job enums. Historical push-only deltas (GiST index etc.) belong to the
 * gist-race suite, not this fixture (documented scope choice, zcode 2026-11-30).
 *
 * Runs spawn REAL CLIs (`payload migrate`, push-schema, apply-nonlocking-ddl,
 * migrate:down) against REAL scratch databases — each `it` may take minutes;
 * generous per-test timeouts are set explicitly.
 */

const SCRATCH_MIGRATE = `undreseller_scratch_migrate_${process.pid}`
const SCRATCH_PUSH = `undreseller_scratch_push_${process.pid}`
const SCRATCH_DOWN = `undreseller_scratch_down_${process.pid}`

const THE_8_TABLES = [
  'membership_plans',
  'plan_versions',
  'plan_versions_rels',
  'memberships',
  'credit_ledger',
  'consent_records',
  'telegram_staff_confirmations',
  'package_refund_markers',
]

const PARITY_TABLES = [
  'membership_plans',
  'plan_versions',
  'memberships',
  'credit_ledger',
  'consent_records',
  'slot_reservations',
  'orders',
  'telegram_outbox',
  'payload_locked_documents_rels',
]

const REL_COLLECTIONS = ['membership_plans', 'plan_versions', 'memberships', 'credit_ledger', 'consent_records']

// Migration-only objects (push cannot express them): T013 allowlist.
const MIGRATE_ONLY_INDEXES = [
  'memberships_client_version_sub_uidx',
  'credit_ledger_client_source_type_uidx',
  'credit_ledger_client_expires_idx',
]
const MIGRATE_ONLY_COLUMNS = ['telegram_outbox lease_token|']

beforeAll(async () => {
  await createScratchDb(SCRATCH_MIGRATE)
  await createScratchDb(SCRATCH_PUSH)
})

afterAll(async () => {
  await dropScratchDb(SCRATCH_MIGRATE)
  await dropScratchDb(SCRATCH_PUSH)
  await dropScratchDb(SCRATCH_DOWN)
})

describe('US1 fixture (a): fresh migrate on empty ledger', () => {
  it(
    'payload migrate creates all 8 tables + key contracts on an empty scratch DB',
    { timeout: 420_000 },
    () => {
      const res = runMigrationsOn(SCRATCH_MIGRATE)
      expect(res.status, `migrate failed: ${res.stderr.slice(-1200)}`).toBe(0)
      for (const t of THE_8_TABLES) {
        const rows = queryScratch(
          SCRATCH_MIGRATE,
          `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name='${t}'`,
        )
        expect(rows.length, `table ${t} missing after migrate`).toBe(1)
      }
    },
  )

  it(
    'key columns exist: grant_ref_id, settlement_json, lease_token, refund_attempt_id, slot binding',
    { timeout: 120_000 },
    () => {
      expect(columnExists(SCRATCH_MIGRATE, 'credit_ledger', 'grant_ref_id')).toBe(true)
      expect(columnExists(SCRATCH_MIGRATE, 'slot_reservations', 'settlement_json')).toBe(true)
      expect(columnExists(SCRATCH_MIGRATE, 'telegram_outbox', 'lease_token')).toBe(true)
      expect(columnExists(SCRATCH_MIGRATE, 'orders', 'refund_attempt_id')).toBe(true)
      expect(
        queryScratch(
          SCRATCH_MIGRATE,
          `SELECT character_maximum_length AS length FROM information_schema.columns
           WHERE table_schema='public' AND table_name='orders' AND column_name='refund_attempt_id'`,
        )[0]?.length,
      ).toBe(36)
      expect(columnExists(SCRATCH_MIGRATE, 'telegram_staff_confirmations', 'slot_fingerprint')).toBe(true)
      expect(columnExists(SCRATCH_MIGRATE, 'telegram_staff_confirmations', 'schedule_version')).toBe(true)
    },
  )

  it(
    'marker/barrier/plan-version uniques exist; payment_events_full_refund_pi_uidx must NOT',
    { timeout: 120_000 },
    () => {
      expect(indexExists(SCRATCH_MIGRATE, 'package_refund_markers_provider_ref_uidx')).toBe(true)
      expect(indexExists(SCRATCH_MIGRATE, 'telegram_staff_confirmations_barrier_uidx')).toBe(true)
      expect(indexExists(SCRATCH_MIGRATE, 'plan_versions_plan_version_uidx')).toBe(true)
      expect(indexExists(SCRATCH_MIGRATE, 'payment_events_full_refund_pi_uidx')).toBe(false)
    },
  )

  it(
    'both job enums carry order-refund + expiry-sweep; pre-expiry-notify absent until T027',
    { timeout: 120_000 },
    () => {
      const labels = jobEnumLabels(SCRATCH_MIGRATE)
      expect(labels.task).toContain('order-refund')
      expect(labels.log).toContain('order-refund')
      expect(labels.task).toContain('expiry-sweep')
      expect(labels.task).not.toContain('pre-expiry-notify')
      expect(labels.log).not.toContain('pre-expiry-notify')
    },
  )

  it(
    'apply-nonlocking-ddl completes Expand: 5 concurrent indexes valid + 5 FKs validated',
    { timeout: 240_000 },
    () => {
      const res = runApplyNonLockingOn(SCRATCH_MIGRATE)
      expect(res.status, `apply-nonlocking-ddl failed: ${res.stderr.slice(-1200)}`).toBe(0)
      for (const collection of REL_COLLECTIONS) {
        expect(indexExists(SCRATCH_MIGRATE, `payload_locked_documents_rels_${collection}_id_idx`)).toBe(true)
        const fkValid = queryScratch(
          SCRATCH_MIGRATE,
          `SELECT 1 AS ok FROM pg_constraint c WHERE c.conname='payload_locked_documents_rels_${collection}_fk' AND c.convalidated`,
        )
        expect(fkValid.length).toBe(1)
      }
    },
  )

  it(
    'readiness blocks an invalid concurrent index and an unvalidated FK, then recovers',
    { timeout: 240_000 },
    () => {
      const indexName = 'payload_locked_documents_rels_membership_plans_id_idx'
      const fkName = 'payload_locked_documents_rels_membership_plans_fk'
      const corrupted = psqlExec(
        SCRATCH_MIGRATE,
        `UPDATE pg_index SET indisvalid = false, indisready = false WHERE indexrelid = to_regclass('${indexName}');`,
      )
      expect(corrupted.ok, corrupted.stderr).toBe(true)
      const invalidIndex = runExpandReadinessOn(SCRATCH_MIGRATE)
      expect(invalidIndex.status).not.toBe(0)
      expect(invalidIndex.stderr + invalidIndex.stdout).toContain(indexName)

      const repairedIndex = psqlExec(
        SCRATCH_MIGRATE,
        `UPDATE pg_index SET indisvalid = true, indisready = true WHERE indexrelid = to_regclass('${indexName}');`,
      )
      expect(repairedIndex.ok, repairedIndex.stderr).toBe(true)
      expect(runExpandReadinessOn(SCRATCH_MIGRATE).status).toBe(0)

      const notValid = psqlExec(
        SCRATCH_MIGRATE,
        `ALTER TABLE payload_locked_documents_rels DROP CONSTRAINT ${fkName};
         ALTER TABLE payload_locked_documents_rels
           ADD CONSTRAINT ${fkName} FOREIGN KEY (membership_plans_id)
           REFERENCES public.membership_plans (id) ON DELETE CASCADE NOT VALID;
         SET session_replication_role = replica;
         INSERT INTO payload_locked_documents_rels (parent_id, path, membership_plans_id)
         VALUES (1, 'readiness-negative', 999999);`,
      )
      expect(notValid.ok, notValid.stderr).toBe(true)
      const invalidFk = runExpandReadinessOn(SCRATCH_MIGRATE)
      expect(invalidFk.status).not.toBe(0)
      expect(invalidFk.stderr + invalidFk.stdout).toContain(fkName)

      const cleaned = psqlExec(
        SCRATCH_MIGRATE,
        `DELETE FROM payload_locked_documents_rels WHERE path = 'readiness-negative';`,
      )
      expect(cleaned.ok, cleaned.stderr).toBe(true)
      const recovered = runApplyNonLockingOn(SCRATCH_MIGRATE)
      expect(recovered.status, recovered.stderr.slice(-1200)).toBe(0)
    },
  )
})

describe('US1 fixture (b): push-vs-migrate parity', () => {
  it(
    'push schema syncs a second scratch DB',
    { timeout: 420_000 },
    () => {
      const res = runPushSchemaOn(SCRATCH_PUSH)
      expect(res.status, `push failed: ${res.stderr.slice(-1200)}`).toBe(0)
    },
  )

  it(
    'columns/types/nullability/defaults match on all parity tables',
    { timeout: 240_000 },
    () => {
      for (const t of PARITY_TABLES) {
        const diff = columnDiff(SCRATCH_MIGRATE, SCRATCH_PUSH, t)
        expect(
          diff.filter((entry) => !MIGRATE_ONLY_COLUMNS.some((allowed) => entry.includes(allowed))),
          `column parity drift on ${t}`,
        ).toEqual([])
      }
    },
  )

  it(
    'indexes + constraints match on the 5 membership tables (allowlist-aware)',
    { timeout: 240_000 },
    () => {
      for (const t of ['membership_plans', 'plan_versions', 'memberships', 'credit_ledger', 'consent_records']) {
        const idxDiff = indexDiff(SCRATCH_MIGRATE, SCRATCH_PUSH, t)
        expect(
          idxDiff.filter((d) => !MIGRATE_ONLY_INDEXES.some((m) => d.includes(m))),
          `index drift on ${t}`,
        ).toEqual([])
        const conDiff = constraintDiff(SCRATCH_MIGRATE, SCRATCH_PUSH, t)
        expect(conDiff, `constraint drift on ${t}`).toEqual([])
      }
    },
  )

  it(
    'locked-docs rel FKs are VALID + indexed on BOTH sides after Expand completion',
    { timeout: 120_000 },
    () => {
      for (const collection of REL_COLLECTIONS) {
        for (const db of [SCRATCH_MIGRATE, SCRATCH_PUSH]) {
          const fkValid = queryScratch(
            db,
            `SELECT 1 AS ok FROM pg_constraint c WHERE c.conname='payload_locked_documents_rels_${collection}_fk' AND c.convalidated`,
          )
          expect(fkValid.length, `${collection} FK not validated on ${db}`).toBe(1)
          expect(
            indexExists(db, `payload_locked_documents_rels_${collection}_id_idx`),
            `${collection} idx missing on ${db}`,
          ).toBe(true)
        }
      }
    },
  )

  it(
    'job enum label SETS are identical (migrate vs push)',
    { timeout: 120_000 },
    () => {
      const m = jobEnumLabels(SCRATCH_MIGRATE)
      const p = jobEnumLabels(SCRATCH_PUSH)
      expect([...m.task].sort()).toEqual([...p.task].sort())
      expect([...m.log].sort()).toEqual([...p.log].sort())
    },
  )

  it(
    'negative: a foreign non-order-refund enum label breaks parity (comparator catches it)',
    { timeout: 120_000 },
    () => {
      psqlExec(SCRATCH_MIGRATE, `ALTER TYPE enum_payload_jobs_task_slug ADD VALUE IF NOT EXISTS 'zcode-parity-negative';`)
      const m = jobEnumLabels(SCRATCH_MIGRATE)
      const p = jobEnumLabels(SCRATCH_PUSH)
      const drift = [...m.task].sort().filter((x) => !p.task.includes(x))
      expect(drift).toEqual(['zcode-parity-negative'])
    },
  )
})

describe('US1 fixture (c): aligned-ledger migration rerun', () => {
  it(
    'rerun migrate on the aligned ledger changes nothing',
    { timeout: 420_000 },
    () => {
      const seeded = psqlExec(
        SCRATCH_MIGRATE,
        `INSERT INTO package_refund_markers (provider, provider_ref) VALUES ('STRIPE', 'pi_rerun_guard');`,
      )
      expect(seeded.ok, seeded.stderr).toBe(true)
      const schemaBefore = schemaSnapshot(SCRATCH_MIGRATE)
      const dataBefore = tableDataSnapshot(SCRATCH_MIGRATE, 'package_refund_markers')
      const res = runMigrationsOn(SCRATCH_MIGRATE)
      expect(res.status, res.stderr.slice(-1200)).toBe(0)
      expect(schemaSnapshot(SCRATCH_MIGRATE), 'migration rerun changed the aligned schema').toBe(schemaBefore)
      expect(tableDataSnapshot(SCRATCH_MIGRATE, 'package_refund_markers'), 'migration rerun changed data').toEqual(
        dataBefore,
      )
      psqlExec(SCRATCH_MIGRATE, `DELETE FROM package_refund_markers WHERE provider_ref = 'pi_rerun_guard';`)
    },
  )
})

describe('T014: guarded down() negative matrix', () => {
  beforeAll(() => {
    const res = runMigrationsOn(SCRATCH_MIGRATE)
    expect(res.status, `T014 migrate failed: ${res.stderr.slice(-1200)}`).toBe(0)
  }, 420_000)

  it(
    'down() refuses for every migration-owned table, column and durable job reference',
    { timeout: 600_000 },
    () => {
      const cases = [
        {
          name: 'membership_plans row',
          table: 'membership_plans',
          seed: `INSERT INTO membership_plans (kind, grant_source, title) VALUES ('visits', 'package', 'guard');`,
          cleanup: `DELETE FROM membership_plans WHERE title = 'guard';`,
        },
        {
          name: 'plan_versions row',
          table: 'plan_versions',
          seed: `INSERT INTO plan_versions (plan_id, version, price_minor, rules) VALUES (1, 1, 100, '{}'::jsonb);`,
          cleanup: `DELETE FROM plan_versions WHERE plan_id = 1 AND version = 1;`,
        },
        {
          name: 'plan_versions_rels row',
          table: 'plan_versions_rels',
          seed: `INSERT INTO plan_versions_rels (parent_id, path) VALUES (1, 'guard');`,
          cleanup: `DELETE FROM plan_versions_rels WHERE path = 'guard';`,
        },
        {
          name: 'memberships row',
          table: 'memberships',
          seed: `INSERT INTO memberships (client_id, plan_version_id, grant_source, kind) VALUES (1, 1, 'package', 'visits');`,
          cleanup: `DELETE FROM memberships WHERE client_id = 1 AND plan_version_id = 1;`,
        },
        {
          name: 'credit_ledger row',
          table: 'credit_ledger',
          seed: `INSERT INTO credit_ledger (client_id, type, amount, source_ref, reason) VALUES (1, 'grant', 1, 'guard', 'guard');`,
          cleanup: `DELETE FROM credit_ledger WHERE source_ref = 'guard';`,
        },
        {
          name: 'consent_records row',
          table: 'consent_records',
          seed: `INSERT INTO consent_records (client_id, plan_version_id, terms_version, channel) VALUES (1, 1, 'guard', 'web');`,
          cleanup: `DELETE FROM consent_records WHERE terms_version = 'guard';`,
        },
        {
          name: 'telegram_staff_confirmations row with slot/version binding',
          table: 'telegram_staff_confirmations',
          seed: `INSERT INTO telegram_staff_confirmations
            (staff_chat_ref, staff_actor_ref, action, reservation_id, first_update_id, slot_fingerprint, schedule_version)
            VALUES ('chat', 'actor', 'reject', 1, 'update', 'fp', 1);`,
          cleanup: `DELETE FROM telegram_staff_confirmations WHERE staff_chat_ref = 'chat' AND staff_actor_ref = 'actor';`,
        },
        {
          name: 'package_refund_markers row',
          table: 'package_refund_markers',
          seed: `INSERT INTO package_refund_markers (provider, provider_ref) VALUES ('STRIPE', 'pi_guard_test');`,
          cleanup: `DELETE FROM package_refund_markers WHERE provider_ref = 'pi_guard_test';`,
        },
        {
          name: 'orders.refund_attempt_id',
          table: 'orders',
          seed: `INSERT INTO orders (refund_attempt_id) VALUES ('00000000-0000-0000-0000-000000000001');`,
          cleanup: `DELETE FROM orders WHERE refund_attempt_id = '00000000-0000-0000-0000-000000000001';`,
        },
        {
          name: 'slot_reservations.settlement_json',
          table: 'slot_reservations',
          seed: `INSERT INTO slot_reservations
            (resource_id, start_time, end_time, total_duration_min, status, schedule_version,
             buffer_before_min, buffer_after_min, customer_name, customer_phone, settlement_json, created_at, updated_at)
            VALUES ('guard-resource', '2030-01-01T10:00:00Z', '2030-01-01T11:00:00Z', 60, 'BOOKED', 1,
                    0, 0, 'Guard', '+70000000000', '{}'::jsonb, now(), now());`,
          cleanup: `DELETE FROM slot_reservations WHERE resource_id = 'guard-resource';`,
        },
        {
          name: 'telegram_outbox.lease_token',
          table: 'telegram_outbox',
          seed: `INSERT INTO telegram_outbox
            (bot, action_type, to_chat_id, text, priority, status, attempts, lease_token, created_at, updated_at)
            VALUES ('staff', 'sendMessage', '100200300', 'guard', 50, 'queued', 0,
                    '00000000-0000-0000-0000-000000000002', now(), now());`,
          cleanup: `DELETE FROM telegram_outbox WHERE text = 'guard';`,
        },
        ...['membership_plans', 'plan_versions', 'memberships', 'credit_ledger', 'consent_records'].map((collection) => ({
          name: `payload_locked_documents_rels.${collection}_id`,
          table: 'payload_locked_documents_rels',
          seed: `INSERT INTO payload_locked_documents_rels (parent_id, path, ${collection}_id) VALUES (1, 'guard-${collection}', 1);`,
          cleanup: `DELETE FROM payload_locked_documents_rels WHERE path = 'guard-${collection}';`,
        })),
        {
          name: 'payload_jobs order-refund reference',
          table: 'payload_jobs',
          seed: `INSERT INTO payload_jobs (task_slug) VALUES ('order-refund');`,
          cleanup: `DELETE FROM payload_jobs WHERE task_slug = 'order-refund';`,
        },
        {
          name: 'payload_jobs_log order-refund reference',
          table: 'payload_jobs_log',
          seed: `INSERT INTO payload_jobs_log
            (_order, _parent_id, id, executed_at, completed_at, task_slug, task_i_d, state)
            VALUES (0, 1, 'guard', now(), now(), 'order-refund', 'guard', 'succeeded');`,
          cleanup: `DELETE FROM payload_jobs_log WHERE id = 'guard';`,
        },
      ]

      for (const testCase of cases) {
        const seeded = psqlExec(
          SCRATCH_MIGRATE,
          `SET session_replication_role = replica; ${testCase.seed}`,
        )
        expect(seeded.ok, `${testCase.name} seed failed: ${seeded.stderr}`).toBe(true)
        const schemaBefore = schemaSnapshot(SCRATCH_MIGRATE)
        const dataBefore = tableDataSnapshot(SCRATCH_MIGRATE, testCase.table)
        let refused = false
        try {
          const res = runMigrateDownOn(SCRATCH_MIGRATE)
          expect(res.status, `${testCase.name}: guarded down() MUST refuse`).not.toBe(0)
          expect(res.stderr + res.stdout, `${testCase.name}: missing guard diagnostic`).toContain(
            '017 down() refused',
          )
          expect(schemaSnapshot(SCRATCH_MIGRATE), `${testCase.name}: schema changed`).toBe(schemaBefore)
          expect(tableDataSnapshot(SCRATCH_MIGRATE, testCase.table), `${testCase.name}: data changed`).toEqual(
            dataBefore,
          )
          refused = true
        } finally {
          if (refused) {
            const cleaned = psqlExec(SCRATCH_MIGRATE, testCase.cleanup)
            expect(cleaned.ok, `${testCase.name} cleanup failed: ${cleaned.stderr}`).toBe(true)
          }
        }
      }
    },
  )

  it(
    'down() on the EMPTY scratch removes exactly the migration-owned objects',
    { timeout: 600_000 },
    async () => {
      await createScratchDb(SCRATCH_DOWN)
      const up = runMigrationsOn(SCRATCH_DOWN)
      expect(up.status).toBe(0)
      const down = runMigrateDownOn(SCRATCH_DOWN)
      expect(down.status, `guarded down failed: ${down.stderr.slice(-1200)}`).toBe(0)
      for (const t of THE_8_TABLES) {
        const rows = queryScratch(
          SCRATCH_DOWN,
          `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name='${t}'`,
        )
        expect(rows.length, `table ${t} must be dropped by down()`).toBe(0)
      }
      expect(columnExists(SCRATCH_DOWN, 'slot_reservations', 'settlement_json')).toBe(false)
      expect(columnExists(SCRATCH_DOWN, 'telegram_outbox', 'lease_token')).toBe(false)
      expect(columnExists(SCRATCH_DOWN, 'orders', 'refund_attempt_id')).toBe(false)
    },
  )
})

// ---- helpers ---------------------------------------------------------------

function schemaSnapshot(db: string): string {
  const columns = queryScratch(
    db,
    `SELECT table_name, column_name, data_type, is_nullable, column_default
     FROM information_schema.columns
     WHERE table_schema = 'public'
     ORDER BY table_name, column_name`,
  )
  const indexes = queryScratch(
    db,
    `SELECT tablename, indexname, indexdef FROM pg_indexes
     WHERE schemaname = 'public'
     ORDER BY tablename, indexname`,
  )
  const constraints = queryScratch(
    db,
    `SELECT c.conrelid::regclass::text AS table_name, c.conname, pg_get_constraintdef(c.oid) AS definition
     FROM pg_constraint c
     WHERE c.connamespace = 'public'::regnamespace
     ORDER BY table_name, conname`,
  )
  return JSON.stringify({ columns, indexes, constraints })
}

function tableDataSnapshot(db: string, table: string): Record<string, unknown> {
  const rows = queryScratch(
    db,
    `SELECT count(*) AS n, md5(coalesce(string_agg(row_to_json(r)::text, '|'), '')) AS hash
     FROM "${table}" AS r`,
  )
  return rows[0] ?? {}
}

function columnExists(db: string, table: string, column: string): boolean {
  return (
    queryScratch(
      db,
      `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='${table}' AND column_name='${column}'`,
    ).length === 1
  )
}

function indexExists(db: string, name: string): boolean {
  return (
    queryScratch(db, `SELECT indexname FROM pg_indexes WHERE schemaname='public' AND indexname='${name}'`).length === 1
  )
}

function jobEnumLabels(db: string): { task: string[]; log: string[] } {
  const rows = queryScratch(
    db,
    `SELECT t.typname AS typ, e.enumlabel AS lbl FROM pg_enum e
     JOIN pg_type t ON t.oid = e.enumtypid
     WHERE t.typname IN ('enum_payload_jobs_task_slug','enum_payload_jobs_log_task_slug')
     ORDER BY t.typname, e.enumsortorder`,
  )
  const out = { task: [] as string[], log: [] as string[] }
  for (const r of rows) {
    if (r.typ === 'enum_payload_jobs_task_slug') out.task.push(String(r.lbl))
    else out.log.push(String(r.lbl))
  }
  return out
}

function columnDiff(a: string, b: string, table: string): string[] {
  const q = `SELECT column_name, data_type, udt_name, is_nullable, column_default,
                    numeric_precision, numeric_scale, datetime_precision
             FROM information_schema.columns
             WHERE table_schema='public' AND table_name='${table}'
             ORDER BY column_name`
  const key = (r: Record<string, unknown>) =>
    [
      r.column_name,
      r.data_type,
      r.udt_name,
      r.is_nullable,
      r.column_default ?? '-',
      r.numeric_precision ?? '-',
      r.numeric_scale ?? '-',
      r.datetime_precision ?? '-',
    ].join('|')
  const aCols = queryScratch(a, q).map(key)
  const bCols = queryScratch(b, q).map(key)
  return [
    ...aCols.filter((x) => !bCols.includes(x)).map((x) => `migrate-only: ${table} ${x}`),
    ...bCols.filter((x) => !aCols.includes(x)).map((x) => `push-only: ${table} ${x}`),
  ]
}

function indexDiff(a: string, b: string, table: string): string[] {
  const q = `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='${table}' ORDER BY indexname`
  // Payload generates `plan_version_idx`; the migration owns the required
  // `plan_versions_plan_version_uidx` name. Compare index semantics, not labels.
  const norm = (r: Record<string, unknown>) => {
    const definition = String(r.indexdef)
      .replace(/\s+/g, ' ')
      .replace(/^CREATE (UNIQUE )?INDEX \S+ ON /, 'CREATE $1INDEX ON ')
    const name = String(r.indexname)
    return MIGRATE_ONLY_INDEXES.includes(name) ? `${name}: ${definition}` : definition
  }
  const aIdx = queryScratch(a, q).map(norm)
  const bIdx = queryScratch(b, q).map(norm)
  return [
    ...aIdx.filter((x) => !bIdx.includes(x)).map((x) => `migrate-only: ${x}`),
    ...bIdx.filter((x) => !aIdx.includes(x)).map((x) => `push-only: ${x}`),
  ]
}

function constraintDiff(a: string, b: string, table: string): string[] {
  const q = `SELECT conname, pg_get_constraintdef(c.oid) AS def FROM pg_constraint c WHERE c.conrelid = '${table}'::regclass ORDER BY conname`
  const norm = (r: Record<string, unknown>) => `${r.conname}: ${String(r.def).replace(/\s+/g, ' ')}`
  const aCon = queryScratch(a, q).map(norm)
  const bCon = queryScratch(b, q).map(norm)
  return [
    ...aCon.filter((x) => !bCon.includes(x)).map((x) => `migrate-only: ${x}`),
    ...bCon.filter((x) => !aCon.includes(x)).map((x) => `push-only: ${x}`),
  ]
}

