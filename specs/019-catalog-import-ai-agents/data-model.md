# Data Model & Migration Manifest: 019 — Catalog Bulk Import (Wave 1)

- **Feature**: `019-catalog-import-ai-agents`
- **Date**: 2026-12-12
- **Database**: PostgreSQL 16 (`@payloadcms/db-postgres`, `serial`/`integer` PK/FK canon)
- **Migration File**: `src/migrations/20261212_000001_019_catalog_import_expand.ts`

---

## 1. Entities & Data Classification

| Entity / Table | Kind | Data Classification | Access Boundary | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `catalog_import_batches` (`CatalogImportBatches`) | **New Collection** | Internal (Operational Metadata; 0 Customer PII) | `read: adminOnly`; `create/update/delete: () => false` (written solely by `catalogImportService`) | Staging, diff summary, error report, rollback snapshots, and 10-state FSM |
| `users` (`Users`) | **Modified (Additive)** | Auth / Restricted PII | Existing `Users` ACL + `adminOnlyFieldAccess` on API key fields | Adds Payload `useAPIKey: true` columns (`enable_a_p_i_key`, `api_key`, `api_key_index`) restricted to `OWNER` |
| `audit_events` (`AuditEvents`) | **Existing (No DDL)** | Immutable Audit (0 PII) | Append-only via Local API (`overrideAccess: true`) inside domain service | New actions: `catalog.import.applied`, `catalog.import.failed`, `catalog.import.rolled_back`, `catalog.batch.published`, `catalog.product.cloned` |
| `products`, `categories`, `media`, `resources`, `weekly_hours`, `availability_exceptions`, `membership_plans` | **Existing (No DDL in Wave 1)** | Public / Internal Catalog | Mutated exclusively via `catalogImportService` with `overrideAccess: false` + `user: actorUser` | `products` forced `_status: 'draft'`; new `resources` forced `active: false`; `membership_plans` forced `active: false`; `resources.feed_token_version` stripped/forbidden |
| `slot_reservations`, `orders` | **Existing (Read-Only Aggregate Check)** | Restricted Customer/Financial | Strictly read-only aggregate count/date queries in `plan()` and FK reference checks in `rollback()`; **0 mutations, 0 PII returned** | Enforces `EXISTING_RESERVATIONS_CONFLICT` warnings and referential-safe rollback |

---

## 2. `CatalogImportBatches` Field Schema (`slug: 'catalog-import-batches'`)

| Payload Field | PG Column | PG Type (Push-Parity) | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `id` | `serial` | `PRIMARY KEY` | Standard Payload PG integer PK |
| `idempotencyKey` | `idempotency_key` | `varchar` | `NOT NULL UNIQUE` | Deduplication key (`UNIQUE` index prevents duplicate apply) |
| `sourceType` | `source_type` | `enum_catalog_import_batches_source_type` | `NOT NULL` (`admin_ui`, `cli`, `preset`, `bulk_edit`, `mcp`, `telegram`) | Originating channel for audit/metrics |
| `mode` | `mode` | `enum_catalog_import_batches_mode` | `NOT NULL DEFAULT 'upsert'` (`upsert`, `create_only`) | Duplicate slug handling policy |
| `status` | `status` | `enum_catalog_import_batches_status` | `NOT NULL DEFAULT 'staging'` (10-state enum below) | Batch lifecycle state machine |
| `actorId` | `actor_id` | `varchar` | `NOT NULL` | `OWNER` user ID (mirrors `AuditEvents.actorId` text pattern — avoids `_rels` overhead) |
| `totalRows` | `total_rows` | `numeric` | `NOT NULL DEFAULT 0` | Total items in validated plan (`1..2000`) |
| `processedRows` | `processed_rows` | `numeric` | `NOT NULL DEFAULT 0` | Progress counter updated per 25-row chunk |
| `planSummaryJson` | `plan_summary_json` | `jsonb` | nullable | `{ counts: { [collection]: { create, update, skip, error } }, warnings: [...] }` |
| `stagedPlanJson` | `staged_plan_json` | `jsonb` | nullable | Validated `CatalogImportPlan` payload (`<= 5 MB`); nulled after 90-day `gdprPurge` retention sweep |
| `validationErrorsJson` | `validation_errors_json` | `jsonb` | nullable | `Array<{ rowIndex, collection, tempRef?, field, code, message }>` |
| `rollbackSnapshotJson` | `rollback_snapshot_json` | `jsonb` | nullable | `Array<{ collection, action: 'created'|'updated', id, before?: Record<string, unknown> }>` |
| `startedAt` | `started_at` | `timestamp(3) with time zone` | nullable | Timestamp when `apply` started |
| `completedAt` | `completed_at` | `timestamp(3) with time zone` | nullable | Timestamp when `apply` finished |
| `publishedAt` | `published_at` | `timestamp(3) with time zone` | nullable | Timestamp when browser-session `publishBatch` succeeded |
| `rolledBackAt` | `rolled_back_at` | `timestamp(3) with time zone` | nullable | Timestamp when `rollback` succeeded |
| `createdAt` | `created_at` | `timestamp(3) with time zone` | `NOT NULL DEFAULT now()` | Payload timestamp |
| `updatedAt` | `updated_at` | `timestamp(3) with time zone` | `NOT NULL DEFAULT now()` | Payload timestamp |

**Indexes**:
- `UNIQUE` index on `(idempotency_key)`
- B-tree index on `(status, created_at)` (fast single-flight active-batch check & admin history list)
- B-tree index on `(updated_at)` (fast 90-day `staged_plan_json` retention sweep)

---

## 3. State Machine & Transactional Boundaries (`CatalogImportBatches.status`)

```text
staging ──(finalize + valid)──► planned ──(apply CAS + advisory lock)──► applying
   │                                                                        │
   └──(validation error)──► validation_failed                               ├──(all chunks ok)──► applied
                                                                            ├──(some chunks ok)─► partially_applied
                                                                            └──(0 chunks ok)────► failed

applied ──(browser session publishBatch CAS + lock)──► publishing ──► applied (publishedAt set)
applied | partially_applied ──(rollback CAS + lock)──► rolling_back ──► rolled_back (rolledBackAt set)
```

- **Transactional Boundary (ACID vs BASE)**:
  - `plan()` (single-shot or chunked staging): For non-final chunks (`X-Chunk-Final: false`), atomically creates/appends rows to `catalog_import_batches` in status `staging` under `idempotency_key` (enforcing cumulative `<= 2,000` rows & `<= 5 MB`, returning `202` with zero live mutations). On `X-Chunk-Final: true` (or single-shot), runs read-only live checks + single atomic `INSERT`/`UPDATE` transitioning to `planned` or `validation_failed` (ACID).
  - `apply()` admission: Single `drizzle.transaction` acquiring `pg_advisory_xact_lock(hashtext('catalog_import_lock'))`, checking `COUNT(*) WHERE status IN ('applying', 'publishing', 'rolling_back') = 0` (else `409 IMPORT_IN_PROGRESS`), atomically CAS-updating `planned -> applying`, and enqueuing `catalog-import-apply` job.
  - Chunk execution (`catalog-import-apply` job): Processes `<= 25` rows per tick sequentially in topological order; before each row write, appends pre-mutation snapshot to `rollbackSnapshotJson`; updates `processedRows` after each chunk; calls `clearSlotCache()` and appends `AuditEvents` on completion (BASE across chunks, ACID per snapshot/progress update).
  - `publishBatch()` & `rollback()`: Same single-flight advisory lock + CAS transition (`publishing` / `rolling_back`), processes in chunks of `<= 25`, calls `clearSlotCache()`, appends `AuditEvents`, transitions to terminal state (`applied` with `publishedAt` / `rolled_back` with `rolledBackAt`).

---

## 4. 4-Phase Expand/Contract Schema Evolution

### Phase 1 — Expand (Wave 1 Migration: `20261212_000001_019_catalog_import_expand.ts`)
Additive-only, `IF NOT EXISTS`, zero table locks on existing rows, executes in `<= 5 s` on PostgreSQL 16 (budget `<= 30 s`):
1. Create enums (with `EXCEPTION WHEN duplicate_object THEN NULL`):
   - `enum_catalog_import_batches_source_type` (`'admin_ui'`, `'cli'`, `'preset'`, `'bulk_edit'`, `'mcp'`, `'telegram'`)
   - `enum_catalog_import_batches_mode` (`'upsert'`, `'create_only'`)
   - `enum_catalog_import_batches_status` (`'staging'`, `'planned'`, `'validation_failed'`, `'applying'`, `'applied'`, `'partially_applied'`, `'publishing'`, `'rolling_back'`, `'failed'`, `'rolled_back'`)
2. `CREATE TABLE IF NOT EXISTS catalog_import_batches (...)` + unique index `catalog_import_batches_idempotency_key_idx`, status index `idx_cib_status_created_at`, updated_at index `idx_cib_updated_at`.
3. Add Payload `useAPIKey` columns to `users` (exact column names verified in `T002` parity spike):
   - `ALTER TABLE users ADD COLUMN IF NOT EXISTS enable_a_p_i_key boolean;`
   - `ALTER TABLE users ADD COLUMN IF NOT EXISTS api_key varchar;`
   - `ALTER TABLE users ADD COLUMN IF NOT EXISTS api_key_index varchar;`
   - `SET LOCAL lock_timeout = '5s'; CREATE INDEX IF NOT EXISTS users_api_key_index_idx ON users (api_key_index);` *(Payload migration runner executes `up()` inside a PostgreSQL transaction where `CREATE INDEX CONCURRENTLY` is disallowed by Postgres; `SET LOCAL lock_timeout = '5s'` bounds any lock wait on `users`, and `users` on single-instance white-label VPS holds `< 10k` rows so index creation completes in `< 50 ms`; if deployed on a high-volume table, run `CREATE INDEX CONCURRENTLY IF NOT EXISTS users_api_key_index_idx ON users (api_key_index);` outside a transaction first).*
4. Register `catalog_import_batches_id` nullable FK column in `payload_locked_documents_rels` (`ADD COLUMN IF NOT EXISTS catalog_import_batches_id integer REFERENCES catalog_import_batches(id) ON DELETE CASCADE;` + index) to match Payload 3.93 `push` parity!
5. **`down()` Guard (017 Canon)**: Before dropping `catalog_import_batches` or new `users` columns, assert `catalog_import_batches` has 0 rows (or fail loudly with `REFUSE_NONEMPTY_DOWN_MIGRATION` unless explicitly on scratch/test DB).

### Phase 2 — Dual-Write (N/A for Existing Data)
New staging table starts empty; existing catalog collections (`products`, `categories`, `resources`, `weekly_hours`, `availability_exceptions`, `membership_plans`) require zero DDL changes in Wave 1.

### Phase 3 — Backfill / Retention Read-Switch
- Zero synthetic backfill needed (existing users have `enable_a_p_i_key = NULL/false`).
- Extend nightly `src/jobs/gdprPurge.ts` to null out `catalog_import_batches.staged_plan_json` where `status IN ('applied', 'partially_applied', 'failed', 'validation_failed', 'rolled_back') AND updated_at < now() - interval '90 days'` (retaining `plan_summary_json` and `audit_events`).

### Phase 4 — Contract (None Required in Wave 1)
No legacy columns are deprecated or dropped in Wave 1. Wave 2 (`FeatureSettings.mcpEnabled` / `mcpAllowedOrigins` and optional `*_locales` tables) will ship in separate Expand-only migrations when Wave 2 opens.
