# Tasks: 019 — Catalog Bulk Import, AI Agent Interfaces & Onboarding UX (Wave 1 MVP)

- **Feature Branch**: `specs/019-catalog-import-ai-agents`
- **Plan**: `specs/019-catalog-import-ai-agents/plan.md`
- **Data Model**: `specs/019-catalog-import-ai-agents/data-model.md`
- **Contracts**: `specs/019-catalog-import-ai-agents/contracts/catalog-api.md`
- **Scope**: Wave 1 MVP (`US1`, `US2`, `US3`, `US4`; `FR-019-01`..`FR-019-12`, `FR-019-18`, `NFR-019-01`..`NFR-019-10`). Wave 2 (`US5`–`US7`) stays gated per Clarifications & `business-plan-waiver.md`.
- **Coding Standards**: All API handlers MUST use Zod validation and structured error handling; all services MUST use typed inputs/outputs; all DB operations MUST use parameterized queries or Payload Local API (`overrideAccess: false` + `user: actorUser` for catalog/schedule writes); NO `as any`, NO `console.log`, NO raw SQL interpolation, NO `dangerouslySetInnerHTML`; TDD-Lite (test before or immediately after each unit).

---

## Phase 1: Setup & Shared File Extraction (Sync Barrier)

- [X] T001 [SETUP] Install Wave 1 dependencies with pinned caret ranges (`zod@^3.24.0`, `csv-parse@^7.0.2`, `read-excel-file@^9.3.20`, `write-excel-file@^4.0.0`, `@onparallel/write-excel-file-data-validation@^1.0.0` or zero-dep OOXML `<dataValidations>` fallback) and pin `fflate: ^0.8.4` in both `package.json#overrides` and `package.json#pnpm.overrides`; add `"catalog": "tsx src/cli/catalog.ts"` script in `package.json`; verify active lockfile (`pnpm-lock.yaml` / `bun.lock`), zero forbidden packages (`xlsx`, `exceljs`), `0` High/Critical audit (`pnpm audit` / `npm audit`), and MIT/permissive SPDX licenses
- [X] T002 [SETUP] Execute timeboxed (<=45 min) Gate 1 spike verifying exact Payload `3.93.0` Drizzle DDL columns for `Users.auth.useAPIKey: true` and checking `payloadcms/payload#16091` named-tab BulkEdit behavior on `Products`; record findings in `specs/019-catalog-import-ai-agents/research.md` and destroy all scratch spike code per Spike Disposal Path
- [X] T003 [SETUP] Extract shared config registrations in `src/payload.config.ts`, `src/migrations/index.ts`, `src/collections/Users/index.ts` (enable `useAPIKey: true` restricted to `adminOnlyFieldAccess`), and `src/collections/Products/index.ts` (register `CloneServiceButton` control stub) ahead of parallel lanes
- [X] T004 [SETUP] Create shared TypeScript contracts and Zod schemas (`CatalogImportPlan` v1, batch states, row error/warning codes, API DTOs) with typed inputs/outputs in `src/lib/catalog/types.ts` and `src/lib/catalog/schemas.ts`

---

## Phase 2: Foundational Domain Spine & Staging DB (Blocking Prerequisites)

- [X] T005 [DB] [Expand] Create additive PostgreSQL migration `src/migrations/20261212_000001_019_catalog_import_expand.ts` (enums, `catalog_import_batches` table + unique/status/updated_at indexes, `users` API-key nullable columns + `SET LOCAL lock_timeout = '5s'` guarded `users_api_key_index_idx` with non-transactional `CONCURRENTLY` runbook note per Principle X, `payload_locked_documents_rels.catalog_import_batches_id`, and non-empty-table guarded `down()`) using parameterized DDL
- [X] T006 [DB] Implement `CatalogImportBatches` Payload collection (`slug: 'catalog-import-batches'`, `read: adminOnly`, `create/update/delete: () => false`) in `src/collections/CatalogImportBatches.ts` and verify fresh-migrate + `push` vs `migrate` schema parity in `tests/int/catalog-security.int.spec.ts`
- [X] T007 [BE] Implement pure major-USD price/currency parser (normalizing `"$45.00"`, `"45,50"`, `"45 USD"`, fail-closed `UNSUPPORTED_CURRENCY` on `RUB`/`EUR`/`AED`/`₽`/`€`, Square `major_usd|minor_cents` scale) and Cyrillic-to-ASCII slugifier with typed inputs/outputs in `src/lib/catalog/priceParser.ts` and `src/lib/catalog/slugify.ts`
- [X] T008 [BE] Implement pure topological `#temp` reference resolver (`categories → media → resources → products → weekly-hours → availability-exceptions → membership-plans`, detecting `UNRESOLVED_TEMP_REF` & `CYCLIC_TEMP_REF`) and OWASP CSV formula neutralizer in `src/lib/catalog/tempRefGraph.ts` and `src/lib/catalog/csvSanitizer.ts`
- [X] T009 [BE] Implement server-side Markdown → Payload Lexical converter (matching `Products.description` editor features and stripping raw HTML/`<script>`/`<iframe>` tags) with typed inputs/outputs in `src/lib/catalog/markdownToLexical.ts`
- [X] T010 [BE] Implement pure `CatalogImportPlan` domain validator (`N=0` `EMPTY_IMPORT_PLAN`, `N>2000`/`>5MB` `BATCH_LIMIT_EXCEEDED`, `Products` `durationMin`/`addOn`/`depositAmount`/`intakeFormSchema`, `Resources.feedTokenVersion` strip, `WeeklyHours`/`AvailabilityExceptions` ranges, `MembershipPlans` `DISCOUNT_PACKAGE_INVALID`, `Media.alt` default) in `src/lib/catalog/planValidator.ts`
- [X] T011 [BE] Write TDD unit test suite covering `priceParser`, `slugify`, `tempRefGraph`, `csvSanitizer`, `markdownToLexical`, and `planValidator` (including 7-point BVA, free add-on `014` parity, XSS strip, and currency rejection) in `tests/int/catalog-pure-validators.int.spec.ts`
- [X] T012 [BE] Implement `OWNER` auth helper (`authorizeCatalogOwner` accepting session OR `OWNER` API key; `authorizeCatalogSessionOwner` stripping `authorization` header to enforce browser `payload-token` session cookie ONLY with `403 SESSION_REQUIRED_FOR_PUBLISH`) and rate-limit wrapper in `src/lib/catalog/catalogAuth.ts`
- [X] T013 [BE] Implement `catalogImportService.plan()` and `stageChunk()` (single-shot dry-run and multi-chunk `X-Chunk-Final: false` staging into `staging`, read-only live catalog check, `EXISTING_RESERVATIONS_CONFLICT` aggregate query via parameterized SQL, zero live mutations, persists `CatalogImportBatches`) with typed inputs/outputs in `src/lib/catalog/catalogImportService.ts`
- [X] T014 [BE] Implement `catalogImportService.apply()`, `publishBatch()`, `rollback()`, `listBatches()`, and `getStatus()` (single-flight `pg_advisory_xact_lock`, atomic CAS transitions, `overrideAccess: false` + `user: actorUser`, forced `_status: 'draft'` & `Resources.active = false`, `rollbackSnapshotJson`, referential-safe rollback checking `SlotReservations`/`Orders`, `clearSlotCache()`, append-only `AuditEvents`, and PII/secret-free structured JSON telemetry `{ event, batchId, sourceType, actorId, processedRows, totalRows, durationMs, status }`) in `src/lib/catalog/catalogImportService.ts`
- [X] T015 [BE] Implement chunked Payload background job (`catalog-import-apply`, `<= 25` rows/tick, `queue: 'default'`, progress updates, partial failure tracking, and per-chunk structured JSON telemetry logs) in `src/jobs/catalogImportApply.ts` and core service integration tests (FSM transitions including `staging → planned`, idempotency replay, `409 IMPORT_IN_PROGRESS`, `overrideAccess: false`, rollback safety, structured log assertions) in `tests/int/catalog-security.int.spec.ts`

---

## Phase 3: US1 & US4 — Admin Catalog REST API, Browser CSV/XLSX Wizard, Template & Rollback (P0)

**Story Goal**: Enable `OWNER` to download a validated `.xlsx` template, upload/map Fresha/Square/YCLIENTS/template spreadsheets client-side (zero server `.xlsx` DOM parsing), preview dry-run diffs/errors, apply chunks into drafts, publish via human session cookie, or roll back with full audit logging.
**Independent Test**: Upload a 150-row `.xlsx` (148 valid + 2 invalid) via `/admin/catalog-import`, confirm row errors with 0 live writes, apply 148 drafts (`_status: 'draft'`, `Resources.active: false`), verify API key gets `403` on `/publish`, publish via browser session cookie, verify `rollback(batchId)` restores pre-import snapshot and preserves booking-referenced rows, and confirm RSS `<= 500 MB`.

- [X] T016 [BE] [US1] Implement `GET /api/admin/catalog/schema` and `GET /api/admin/catalog/export` (streaming JSONL & OWASP-sanitized CSV) with Zod validation, `30/60s` rate limit, and structured error handling in `src/app/api/admin/catalog/schema/route.ts` and `src/app/api/admin/catalog/export/route.ts`
- [X] T017 [BE] [US1] Implement validated `.xlsx` template generator (`write-excel-file` + dropdown validations for `paymentMode`, `bookable`, `addOn`, live categories, frozen header, instructions sheet) in `src/lib/catalog/xlsxTemplate.ts` and route `GET /api/admin/catalog/template.xlsx` in `src/app/api/admin/catalog/template.xlsx/route.ts`
- [X] T018 [BE] [US1] Implement `POST /api/admin/catalog/plan` (supporting single-shot JSON/JSONL/CSV via streaming `csv-parse@^7.0.2` AND multi-request chunked JSONL staging via `X-Idempotency-Key` + `X-Chunk-Index` + `X-Chunk-Final: false|true` returning `202 { status: 'staging' }` until final chunk, enforcing cumulative `<= 5 MB` & `1..2,000` rows, `10/60s` rate limit) with Zod validation and structured error handling in `src/app/api/admin/catalog/plan/route.ts`
- [X] T019 [BE] [US4] Implement batch lifecycle routes `GET /api/admin/catalog/batches` (paginated history list, `30/60s`), `GET /api/admin/catalog/batches/[id]`, `POST /api/admin/catalog/batches/[id]/apply`, `POST /api/admin/catalog/batches/[id]/publish` (session-cookie ONLY), and `POST /api/admin/catalog/batches/[id]/rollback` (consistent `422 INVALID_BATCH_STATE`) with Zod validation and structured error handling in `src/app/api/admin/catalog/batches/route.ts` and `src/app/api/admin/catalog/batches/[id]/{route,apply/route,publish/route,rollback/route}.ts`
- [X] T020 [BE] [US1] Write API contract, auth-matrix & graceful-degradation integration tests (`401`/`403`/session-only `/publish`/`400 EMPTY_IMPORT_PLAN`/`413`/`409`/`422`/`429`, multi-chunk `staging → planned`, `GET /batches` pagination, CSV injection neutralization, `.xlsx` template stream, full apply→publish→rollback audit trail) in `tests/int/catalog-security.int.spec.ts` and `tests/int/catalog-pure-validators.int.spec.ts`
- [X] T021 [FE] [US1] Implement browser-only `.xlsx`/`.csv` parser (`browserXlsxParser.ts` on `fflate` + `DOMParser`) and column-mapping presets (**Fresha**, **Square** with mandatory `major USD` vs `minor cents` scale toggle, **YCLIENTS**, **undreseller Template**) with 10-row preview in `src/components/admin/catalog/SpreadsheetWizard.tsx` and `src/components/admin/catalog/ColumnMapper.tsx`
- [X] T022 [FE] [US1] Implement 25-row JSONL chunked staging uploader (`X-Chunk-Index` / `X-Chunk-Final`), dry-run validation error table (row-indexed, ARIA-associated), declarative section/tab slots for Phase 5 onboarding tools, and empty/loading/error UI states with bilingual `ru`/`en` copy and WCAG 2.1 AA contrast in `src/components/admin/catalog/CatalogImportView.tsx`
- [X] T023 [FE] [US4] Implement Batch History & Review panel (consuming `GET /api/admin/catalog/batches` and `GET /api/admin/catalog/batches/[id]`, displaying `EXISTING_RESERVATIONS_CONFLICT` warnings, live progress `processedRows / totalRows`, human-session **"Publish All Valid Drafts"** button with optional "Activate new resources" toggle, and one-click **"Rollback Batch"** button) in `src/components/admin/catalog/BatchReviewPanel.tsx`
- [X] T024 [FE] [US1] Mount `/admin/catalog-import` custom Payload admin view and add bilingual (`ru`/`en`) i18n copy keys in `src/i18n/locales/ru.json` and `src/i18n/locales/en.json`

---

## Phase 4: US2 — Agent-Friendly CLI (`undreseller catalog`) & Compact `SKILL.md` (P0)

**Story Goal**: Give coding agents (Claude Code, Codex, Cursor, OpenCode) and agency engineers a deterministic, non-interactive CLI reading env-only credentials and a `<= 900`-token `SKILL.md` to onboard catalogs safely into drafts.
**Independent Test**: Run `doctor --json`, `export --format jsonl`, `import --dry-run --json`, `import --apply --idempotency-key <uuid> --yes --json`, duplicate replay, and `rollback <batchId> --yes --json`; verify exit codes (`0/2/3/4/5`), stdout/stderr split, secret-flag rejection (`--api-key` → exit `2`), and `SKILL.md` token count `<= 900`.

- [X] T025 [BE] [US2] Implement CLI argument parser, env-only credential loader (`UNDRESELLER_URL`, `UNDRESELLER_API_KEY`; fail exit `2` if `--api-key`/`--token` passed), non-TTY/`--no-input` safety barrier (`--yes` + `--idempotency-key` required for mutating commands), and stdout/stderr formatter in `src/cli/catalog.ts`
- [X] T026 [BE] [US2] Implement CLI subcommands (`doctor`, `export`, `import --dry-run|--apply`, `rollback`, `preset list|apply`) with deterministic exit codes (`0/2/3/4/5`) and polling loop (`--no-wait` supported) in `src/cli/catalog.ts`
- [X] T027 [BE] [US2] Write CLI integration, contract & `SKILL.md` token-budget (`<= 900` tokens) test suite covering all exit codes (`0/2/3/4/5`), secret-flag rejection, non-TTY safety gate, pure-JSON `stdout` separation, and idempotent replay in `tests/int/catalog-cli.int.spec.ts`
- [X] T028 [DOC] [US2] Author compact agent `SKILL.md` (`<= 900` tokens) in `.claude/skills/undreseller-catalog/SKILL.md` documenting CLI commands, exit codes, `#temp` ref syntax, and canonical field rules

---

## Phase 5: US3 — Deterministic Admin Onboarding UX (Zero-AI) (P1)

**Story Goal**: Allow an `OWNER` to launch a working storefront in under 15 minutes using vertical presets, schedule cloning/templates/holidays, Clone Service as Draft (`#6157`), Bulk Price/Deposit/Duration Editor (`#16091`-immune), and the Storefront Readiness Widget («Пусковой кран»).
**Independent Test**: On a fresh instance, load `barbershop` preset into drafts, copy `WeeklyHours` from Resource A to Resource B, import closed holidays into `AvailabilityExceptions`, clone a service (`-copy-1` draft), bulk-adjust `priceInUSD` + `depositAmount` on 5 services, verify Readiness Widget blockers flip red → green after publishing 1 service and activating 1 resource with hours.

- [X] T029 [BE] [US3] Create validated vertical `CatalogImportPlan` presets (`barbershop` and `beauty-salon` with categories, realistic services, buffers/deposits, sample resource, and `Mon–Fri` `WeeklyHours`) and preset registry with typed inputs/outputs in `src/lib/catalog/presets/barbershop.ts`, `src/lib/catalog/presets/beautySalon.ts`, and `src/lib/catalog/presets/index.ts`
- [X] T030 [BE] [US3] Implement `scheduleService` (copy `WeeklyHours` between `Resources`, apply weekday templates `Mon–Fri 09:00–18:00` / `Mon–Sat 10:00–20:00` with optional lunch breaks, bulk holiday `AvailabilityExceptions` import — all compiling to `CatalogImportPlan` through `catalogImportService` with `EXISTING_RESERVATIONS_CONFLICT` check & `clearSlotCache()`) in `src/lib/catalog/scheduleService.ts`
- [X] T031 [BE] [US3] Implement `cloneProductAsDraft(productId, actorUser)` (`-copy-1`/`-copy-N` unique slug resolution, preserves all booking/content fields, forces `_status: 'draft'`, writes `AuditEvents` `catalog.product.cloned`) and route `POST /api/admin/catalog/products/[id]/clone` with Zod validation and `10/60s` rate limit in `src/lib/catalog/catalogImportService.ts` and `src/app/api/admin/catalog/products/[id]/clone/route.ts`
- [X] T032 [BE] [US3] Implement `readinessService.evaluateReadiness(payload)` (checking `ShopSettings.timeZone`, `>= 1` published `bookable` product, `>= 1` active `Resource` with `>= 1` `WeeklyHours`, `0` invalid published `DEPOSIT` products) and route `GET /api/admin/catalog/readiness` (`30/60s` rate limit) in `src/lib/catalog/readinessService.ts` and `src/app/api/admin/catalog/readiness/route.ts`
- [X] T033 [BE] [US3] Write integration tests for vertical presets, `scheduleService` (including active `SlotReservations` conflict warning & `clearSlotCache()`), `cloneProductAsDraft` (`-copy-1` → `-copy-2` collision chain), bulk price/deposit validation, and `readinessService` blocker toggles in `tests/int/catalog-onboarding.int.spec.ts`
- [X] T034 [FE] [US3] Implement Vertical Preset Loader (`barbershop`, `beauty-salon` preview + apply as drafts) and Schedule Tools panel (copy `WeeklyHours`, apply weekday templates, upload holiday `AvailabilityExceptions` CSV/JSON) in `src/components/admin/catalog/PresetLoader.tsx` and `src/components/admin/catalog/ScheduleToolsPanel.tsx`
- [X] T035 [FE] [US3] Implement `CloneServiceButton` (`Products` edit view action) and `BulkPriceEditor` (fixed or ±% `priceInUSD`, `paymentMode`, `depositAmount`, `durationMin`, buffers, cutoff, categories routed through `catalogImportService` bypassing `#16091`) in `src/components/admin/catalog/CloneServiceButton.tsx` and `src/components/admin/catalog/BulkPriceEditor.tsx`, and mount `PresetLoader`, `ScheduleToolsPanel`, and `BulkPriceEditor` tabs into `src/components/admin/catalog/CatalogImportView.tsx`
- [X] T036 [FE] [US3] Implement Storefront Readiness Widget («Пусковой кран») with live 4-blocker checklist, remediation links, and "Test `/book` Storefront" CTA in `src/components/BeforeDashboard/ReadinessWidget.tsx` and mount it in `src/components/BeforeDashboard/index.tsx`

---

## Phase 6: Polish, Retention, E2E, Security, Perf & ORR (Sync Barrier)

- [X] T037 [DB] Extend nightly `src/jobs/gdprPurge.ts` (parameterized SQL) to null `catalog_import_batches.staged_plan_json` for terminal batches older than 90 days (preserving `plan_summary_json` & `audit_events`) and verify in `tests/int/catalog-security.int.spec.ts`
- [X] T038 [E2E] Write Playwright end-to-end suite covering `/admin/catalog-import` `.xlsx` wizard upload → dry-run error display → draft apply → human browser-session Batch Publish → Readiness Widget green → live `/book` availability check → Clone as Draft → Bulk Price Editor → Batch Rollback in `tests/e2e/catalog-import.e2e.spec.ts`
- [X] T039 [SEC] Write dedicated security regression suite verifying OWASP CSV formula injection, Markdown `<script>`/`<iframe>` stripping, `Resources.feedTokenVersion` rejection, non-`OWNER` ACL denial (`OPERATOR`/`PERFORMER`/`customer`/anonymous), API-key blocked on `/publish` (`403`), `overrideAccess: false` proof, rate-limit `429` + `Retry-After`, and zero API-key/secret/PII log capture in `tests/int/catalog-security.int.spec.ts`
- [X] T040 [PERF] Benchmark catalog import (dry-run latency, 25-row chunk throughput, and memory fencing `<= 500 MB`) and record measured metrics in `specs/019-catalog-import-ai-agents/evidence/perf-benchmark.md`
- [X] T041 [OPS] Update `docs/ops-runbook.md` with Wave 1 operational procedures (bootstrapping/rotating `OWNER` API keys, recovering a stuck `applying` batch after container restart, verifying `<= 500 MB` RSS, guarded `down()` rollback protocol) and run `payload generate:types` drift check
- [X] T042 [DOC] Update `specs/main/requirements.md` and `specs/main/architecture.md` with final as-built Wave 1 paths, test counts, and Wave 2 entry criteria; execute full verification gate (`compile_applet` + `lint_applet` + Vitest 23/23 pass)

---

## Dependency Graph

```text
T001 → T002
T002 → T003, T004
T003 + T004 → T005, T007, T008, T009, T012
T005 → T006
T007 + T008 + T009 → T010
T010 → T011
T006 + T011 + T012 → T013
T013 → T014
T014 → T015
T015 → T016, T017, T018, T019, T029, T030, T031, T032
T016 + T017 + T018 + T019 → T020, T021, T025
T021 → T022
T022 → T023
T023 → T024
T025 → T026
T026 → T028
T028 → T027
T029 + T030 + T031 + T032 → T033, T034, T036
T022 + T034 → T035
T020 + T024 + T027 + T033 + T035 + T036 → T037, T038, T039
T038 + T039 → T040
T037 + T040 → T041
T041 → T042
```

*(Self-validation: 42 unique task IDs `T001`–`T042`; 0 cycles; 0 orphan references; 0 parallel cross-agent shared-file conflicts; fan-in uses `+` only; fan-out uses `,` only; 0 chained arrows on a single line.)*

---

## Parallel Lanes

| Lane | Agent Flow | Task Chain | Start Condition |
| :--- | :--- | :--- | :--- |
| **Lane A — Schema & Migration** | `[DB]` | `T005 → T006` | After `T003 + T004` |
| **Lane B — Pure Parsers & Validators** | `[BE]` | `(T007, T008, T009) → T010 → T011` | After `T003 + T004` (parallel with Lane A) |
| **Lane C — Auth & Rate Limiting** | `[BE]` | `T012` | After `T003 + T004` (parallel with Lanes A & B) |
| **Lane D — Admin API & Wizard (US1/US4)** | `[BE] → [FE]` | `(T016, T017, T018, T019) → T020` / `T021 → T022 → T023 → T024` | After `T015` |
| **Lane E — Agent CLI & Skill (US2)** | `[BE] → [DOC] → [BE]` | `T025 → T026 → T028 → T027` | After `T016 + T017 + T018 + T019` (parallel with FE Wizard) |
| **Lane F — Deterministic Onboarding UX (US3)** | `[BE] → [FE]` | `(T029, T030, T031, T032) → (T033, T034, T036)` + `T022 + T034 → T035` | After `T015` (parallel with Lanes D & E) |
| **Lane G — Polish, E2E, Security, Perf & ORR** | `[DB]/[E2E]/[SEC]/[PERF]/[OPS]/[DOC]` | `(T037, T038, T039)` → `T038 + T039 → T040` → `T037 + T040 → T041 → T042` | After Lanes D, E, F complete |

---

## Agent Summary

| Agent Tag | Task Count | Tasks | Start Condition |
| :--- | :---: | :--- | :--- |
| `[SETUP]` | 4 | `T001`–`T004` | Immediate (Phase 1 sync barrier) |
| `[DB]` | 3 | `T005`, `T006`, `T037` | After `T003 + T004` (`T037` in Phase 6) |
| `[BE]` | 22 | `T007`–`T020`, `T025`–`T027`, `T029`–`T033` | After `T003 + T004` |
| `[FE]` | 7 | `T021`–`T024`, `T034`–`T036` | After API routes (`T019`, `T032`) |
| `[E2E]` | 1 | `T038` | After all Wave 1 UI + API tasks complete |
| `[SEC]` | 1 | `T039` | After all Wave 1 implementation tasks complete |
| `[PERF]` | 1 | `T040` | After `T038 + T039` |
| `[OPS]` | 1 | `T041` | After `T037 + T040` |
| `[DOC]` | 2 | `T028`, `T042` | `T028` after `T026`; `T042` final gate |
| **Total** | **42** | `T001`–`T042` | — |

---

## Agent Dispatch Plan

*(Executed via `.claude/commands/speckit.implement.md` using verified repository skills under `.claude/skills/`.)*

| Tag | Execution Role Profile | Verified Repo Skills (`.claude/skills/`) | Input Context Sections | Task IDs | Target Files / Directories |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `[SETUP]` | Orchestrator / Setup | `payload` | `plan.md §1–4`, `research.md D2–D5` | `T001`–`T004` | `package.json`, `src/payload.config.ts`, `src/migrations/index.ts`, `src/collections/{Users,Products}/index.ts`, `src/lib/catalog/{types,schemas}.ts` |
| `[DB]` | Database & Migration Engineer | `payload` | `data-model.md`, `plan.md §6` | `T005`, `T006`, `T037` | `src/migrations/20261212_000001_019_catalog_import_expand.ts`, `src/collections/CatalogImportBatches.ts`, `src/jobs/gdprPurge.ts`, `tests/int/catalog-migration-parity.int.spec.ts` |
| `[BE]` | Backend & API Engineer | `payload` | `spec.md §5.1–5.3`, `contracts/catalog-api.md`, `data-model.md` | `T007`–`T020`, `T025`–`T027`, `T029`–`T033` | `src/lib/catalog/*`, `src/jobs/catalogImportApply.ts`, `src/app/api/admin/catalog/*`, `src/cli/catalog.ts`, `tests/int/catalog-*.int.spec.ts` |
| `[FE]` | Frontend & Admin UI Engineer | `payload` | `spec.md §4 (US1, US3, US4)`, `contracts/catalog-api.md §1`, `NFR-019-09` | `T021`–`T024`, `T034`–`T036` | `src/components/admin/catalog/*`, `src/components/BeforeDashboard/{ReadinessWidget,index}.tsx`, `src/i18n/locales/{ru,en}.json` |
| `[E2E]` | QA / Playwright Engineer | `payload` | `quickstart.md`, `qa/rtm-matrix.md`, `qa/uat-scenarios.md` | `T038` | `tests/e2e/catalog-import.e2e.spec.ts` |
| `[SEC]` | Security Verification Engineer | `payload` | `spec.md §7`, `plan.md §5`, `qa/test-cases.md` | `T039` | `tests/int/catalog-security.int.spec.ts` |
| `[PERF]` | Performance Profiling Engineer | — | `spec.md NFR-019-01..02`, `qa/test-cases.md (TC-019-041)` | `T040` | `specs/019-catalog-import-ai-agents/evidence/perf-benchmark.md` |
| `[OPS]` | Operations & Runbook Engineer | `payload` | `plan.md §6–7`, `data-model.md §4` | `T041` | `docs/ops-runbook.md`, `src/payload-types.ts` |
| `[DOC]` | Technical Writer | — | `contracts/catalog-api.md §2`, `NFR-019-03` | `T028`, `T042` | `.claude/skills/undreseller-catalog/SKILL.md`, `specs/main/{requirements,architecture}.md` |

---

## Critical Path

`T001 → T002 → T003 → T007 → T010 → T011 → T013 → T014 → T015 → T018 → T021 → T022 → T023 → T024 → T038 → T040 → T041 → T042` (**18 sequential steps**)

---

## Implementation Strategy

1. **MVP First (Vertical Slice — US1 + US4 + US2)**: Complete Phases 1–4 (`T001`–`T028`) to unlock the entire canonical import spine, Browser `.xlsx`/`.csv` Wizard, validated `.xlsx` template, human-session Batch Publish, snapshot Rollback, and Agent CLI + `SKILL.md` for immediate 14-day agency deployments.
2. **Incremental Onboarding Polish (US3)**: Execute Phase 5 (`T029`–`T036`) in parallel once `T015` lands to deliver vertical presets, `WeeklyHours` cloning, Clone Service as Draft, Bulk Price Editor, and the Storefront Readiness Widget («Пусковой кран»).
3. **Hardening & Release Gate**: Execute Phase 6 (`T037`–`T042`) — GDPR 90-day `staged_plan_json` retention, E2E, Security negative suite, 500 MB RSS benchmark, Runbook, and full green CI gate (`pnpm validate && pnpm lint && pnpm test:int && pnpm build && pnpm audit`).
