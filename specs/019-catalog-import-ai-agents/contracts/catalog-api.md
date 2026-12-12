# Interface Contracts: 019 — Catalog Bulk Import, CLI & Wave 2 MCP

- **Feature**: `019-catalog-import-ai-agents`
- **Date**: 2026-12-12
- **Schema Version**: `1`

---

## 1. Wave 1 Admin Catalog REST API (`/api/admin/catalog/*`)

All endpoints enforce fail-closed authentication (`OWNER` role via `hasMinimumRole(user.roles, 'OWNER')`), structured JSON error shapes `{ error: string, message: string, details?: unknown }`, and fixed-window rate limiting (`src/lib/security/rateLimiter.ts`, fail-closed on null-IP, `429` + `Retry-After`).

| Method & Path | Auth Mode | Rate Limit | Request Contract | Response Contract | Error Codes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /api/admin/catalog/schema` | Session OR `OWNER` API Key | `30 / 60s` | None | `200 { schemaVersion: 1, limits: { maxRows: 2000, maxBytes: 5242880, chunkSize: 25 }, enums, existingCategories, existingResources }` | `401`, `403`, `429` |
| `GET /api/admin/catalog/readiness` | Session OR `OWNER` API Key | `30 / 60s` | None | `200 { ready: boolean, checks: { timeZone, publishedBookableProduct, activeResourceWithHours, validDepositBounds }, bookUrl: string }` | `401`, `403`, `429` |
| `GET /api/admin/catalog/export` | Session OR `OWNER` API Key | `30 / 60s` | Query: `format=jsonl\|csv` (default `jsonl`) | `200` stream (`application/x-ndjson` or `text/csv; charset=utf-8` with OWASP formula neutralization) | `400 INVALID_FORMAT`, `401`, `403`, `429` |
| `GET /api/admin/catalog/template.xlsx` | Session OR `OWNER` API Key | `30 / 60s` | None | `200` binary `.xlsx` (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`) with frozen headers & enum dropdowns | `401`, `403`, `429` |
| `POST /api/admin/catalog/plan` | Session OR `OWNER` API Key | `10 / 60s` | `application/json` (`CatalogImportPlan`), `application/x-ndjson` (JSONL), or `text/csv` (`<= 5 MB`, `1..2000` rows cumulative); headers: `X-Idempotency-Key`, `X-Source-Type`, `X-Import-Mode`, `X-Price-Scale` (`major_usd\|minor_cents`), optional chunked-staging headers `X-Chunk-Index` (`0..k`) & `X-Chunk-Final` (`false\|true`, default `true`) | Non-final chunk (`X-Chunk-Final: false`): `202 { batchId, idempotencyKey, status: 'staging', stagedRows }`; final/single-shot: `200 { batchId, idempotencyKey, status: 'planned'\|'validation_failed', totalRows, summary, warnings, errors }` | `400 EMPTY_IMPORT_PLAN \| INVALID_SCHEMA \| INVALID_CHUNK_SEQUENCE`, `401`, `403`, `413 BATCH_LIMIT_EXCEEDED`, `429` |
| `GET /api/admin/catalog/batches` | Session OR `OWNER` API Key | `30 / 60s` | Query: `page` (default `1`), `limit` (default `20`, max `50`), optional `status` | `200 { docs: Array<{ batchId, status, sourceType, mode, totalRows, processedRows, createdAt, completedAt, publishedAt, rolledBackAt }>, totalDocs, page, totalPages }` | `401`, `403`, `429` |
| `POST /api/admin/catalog/batches/[id]/apply` | Session OR `OWNER` API Key | `10 / 60s` | JSON `{ idempotencyKey: string }` (must match batch key) | `202 { batchId, status: 'applying', idempotentReplay: false }` or `200 { batchId, status, idempotentReplay: true }` | `401`, `403`, `404 BATCH_NOT_FOUND`, `409 IMPORT_IN_PROGRESS`, `422 INVALID_BATCH_STATE`, `429` |
| `GET /api/admin/catalog/batches/[id]` | Session OR `OWNER` API Key | `30 / 60s` | None | `200 { batchId, status, sourceType, mode, totalRows, processedRows, summary, warnings, errors, reviewUrl, canPublish, canRollback, startedAt, completedAt, publishedAt, rolledBackAt }` | `401`, `403`, `404`, `429` |
| `POST /api/admin/catalog/batches/[id]/publish` | **Browser `OWNER` Session Cookie ONLY** | `10 / 60s` | JSON `{ activateNewResources?: boolean }` | `200 { batchId, publishedProducts: number, activatedResources: number, skippedInvalid: Array<{ id, reason }> }` | `401`, `403 SESSION_REQUIRED_FOR_PUBLISH`, `404`, `409 IMPORT_IN_PROGRESS`, `422 INVALID_BATCH_STATE`, `429` |
| `POST /api/admin/catalog/batches/[id]/rollback` | Session OR `OWNER` API Key | `10 / 60s` | JSON `{}` | `200 { batchId, status: 'rolled_back', restoredCount, deletedCount, partialRollbackWarnings: Array<{ collection, id, reason }> }` | `401`, `403`, `404`, `409 IMPORT_IN_PROGRESS`, `422 INVALID_BATCH_STATE`, `429` |
| `POST /api/admin/catalog/products/[id]/clone` | Session OR `OWNER` API Key | `10 / 60s` | JSON `{}` | `201 { id, slug, title, _status: 'draft', editUrl }` | `401`, `403`, `404 PRODUCT_NOT_FOUND`, `429` |

### Canonical Row-Level Error & Warning Codes
- **Errors (block `apply`)**: `INVALID_SCHEMA`, `MISSING_REQUIRED_FIELD`, `UNSUPPORTED_CURRENCY`, `INVALID_PRICE`, `DURATION_TOO_SHORT`, `DEPOSIT_INVALID`, `DEPOSIT_EXCEEDS_PRICE`, `CUTOFF_OUT_OF_RANGE`, `INVALID_INTAKE_SCHEMA`, `DUPLICATE_SLUG`, `FORBIDDEN_FIELD_FEED_TOKEN_VERSION`, `INVALID_WEEKDAY`, `INVALID_TIME_RANGE`, `BREAK_OUTSIDE_HOURS`, `INVALID_ISO_DATE`, `DISCOUNT_PACKAGE_INVALID`, `UNRESOLVED_TEMP_REF`, `CYCLIC_TEMP_REF`.
- **Warnings (non-blocking, surfaced in review card)**: `EXISTING_RESERVATIONS_CONFLICT` (`{ resourceId, count, dates: string[] }`), `NEW_RESOURCE_INACTIVE_BY_DEFAULT`, `DEFAULT_ALT_APPLIED`, `SLUG_TRANSLITERATED`.

---

## 2. Wave 1 Agent-Friendly CLI Contract (`undreseller catalog ...`)

- **Binary / Script**: `pnpm catalog <subcommand>` (`src/cli/catalog.ts`, compiled/invoked via `tsx` or `bin`).
- **Environment-Only Credentials**:
  - `UNDRESELLER_URL` (e.g. `https://salon.example.com` or `http://127.0.0.1:3000`)
  - `UNDRESELLER_API_KEY` (required; passing `--api-key` or `--token` as CLI argument MUST fail immediately with exit code `2`).
- **Stream Separation**:
  - `stdout`: strictly machine-readable data (JSON when `--json` is passed, or raw export stream on `export`).
  - `stderr`: human-readable progress, warnings, and structured error JSON on failure.
- **Commands**:
  - `catalog doctor [--json]` → calls `GET /api/admin/catalog/readiness` + `/schema`, prints health & blockers.
  - `catalog export --format jsonl|csv [--out <path>]` → streams `/api/admin/catalog/export`.
  - `catalog import --file <path> --dry-run [--mode upsert|create_only] [--price-scale major_usd|minor_cents] [--json]` → streams chunks to `POST /plan`, prints batchId, diff summary, warnings, errors (exits `4` if `validation_failed`).
  - `catalog import --file <path> --apply --idempotency-key <uuid> --yes [--no-input] [--no-wait] [--json]` → plans then calls `/apply`, polls `GET /batches/[id]` until terminal state (never publishes; prints `/admin/catalog-import?batch=<id>` review URL).
  - `catalog rollback <batchId> --yes [--no-input] [--json]` → calls `POST /batches/[id]/rollback`.
  - `catalog preset list [--json]` → lists bundled vertical presets (`barbershop`, `beauty-salon`).
  - `catalog preset apply <vertical> (--dry-run | --apply --idempotency-key <uuid> --yes) [--no-input] [--json]` → submits bundled preset JSON via `/plan` (+ `/apply`).
- **Exit Codes**: `0` success/idempotent replay | `2` usage/missing `--yes`/missing `--idempotency-key`/secret flag rejected | `3` auth `401`/`403` | `4` validation `400`/`413`/`422`/`validation_failed` | `5` transient network/`409`/`429`/`5xx`/failed job.

---

## 3. Consumer-Driven Contract Testing Expectations

Every Wave 1 contract MUST be verified by automated Vitest contract tests (`tests/int/catalog-import-api.int.spec.ts` & `tests/int/catalog-cli.int.spec.ts`):
1. Schema contract snapshot for `GET /api/admin/catalog/schema` and `GET /api/admin/catalog/readiness`.
2. Auth matrix contract: `anonymous` → `401`, `customer`/`PERFORMER`/`OPERATOR` → `403`, `OWNER` API key on `/plan` & `/apply` → `200`/`202`, `OWNER` API key on `/publish` → `403 SESSION_REQUIRED_FOR_PUBLISH`, `OWNER` session cookie on `/publish` → `200`.
3. Boundary contract: `N=0` → `400 EMPTY_IMPORT_PLAN`, `N=2001` → `413 BATCH_LIMIT_EXCEEDED`, non-USD price → `UNSUPPORTED_CURRENCY`, concurrent second batch → `409 IMPORT_IN_PROGRESS`, rate-limit overflow → `429` + `Retry-After`.
4. CLI exit-code matrix (`0`, `2`, `3`, `4`, `5`) and pure-JSON `stdout` contract.

---

## 4. Wave 2 Architectural Interface Contract (Deferred — Post-Pilot)

Preserved here so Wave 1 `catalogImportService` signatures require zero breaking changes when Wave 2 opens:
- **MCP Endpoint (`POST /api/mcp`)**: Stateless Streamable HTTP (`2026-07-28`), dual kill-switch (`MCP_ENABLED=true` AND `FeatureSettings.mcpEnabled=true`), `Origin` allowlist (`403`), body `<= 256 KB` (`413`), `30 req/60s` (`429`), `@modelcontextprotocol/sdk >= 1.32.0` + `maxToolInputElements`, `OWNER` API key auth (`overrideAuth`).
- **6 MCP Tools (`<= 7,200` tokens total)**:
  1. `catalog_get_schema` → wraps `catalogImportService.getSchema()`
  2. `catalog_list_summary` → cursor-paginated `concise: true` summary (strips Lexical AST & `feedTokenVersion`)
  3. `catalog_plan_import` → inline `<= 50` items or `stagedFileId` (from `/api/admin/catalog/stage`, sharing `<= 2,000` rows / `5 MB` cap) → wraps `catalogImportService.plan()`
  4. `catalog_apply_import` → `{ batchId, idempotencyKey }` → wraps `catalogImportService.apply()` (draft-only; returns `/admin` review URL / MCP Elicitation `mode: "url"`)
  5. `catalog_import_status` → wraps `catalogImportService.getStatus(batchId)`
  6. `schedule_apply_template` → `{ dry_run: true default, idempotencyKey?, ... }` → wraps `scheduleService` + `catalogImportService`
