# Implementation Plan: 019 — Catalog Bulk Import, AI Agent Interfaces & Onboarding UX (Wave 1 MVP)

- **Feature Branch**: `specs/019-catalog-import-ai-agents`
- **Created**: 2026-12-12
- **Specification**: `specs/019-catalog-import-ai-agents/spec.md` (post-Clarify Session `2026-12-12`, 5/5 resolved)
- **Requirements Audit**: `specs/019-catalog-import-ai-agents/requirements-audit.md` (**PASS**, 0 violations across 4 ISO 29148 pillars)
- **Business Plan Posture**: `specs/019-catalog-import-ai-agents/business-plan-waiver.md` (Wave 1 MVP first; Wave 2 gated on real Wave 1 client import files/logs)

---

## 1. Technical Context & Architectural Topology Evaluation

- **Runtime & Framework**: Next.js `16.5.0` (App Router) + React `19.2.9` + Payload CMS `3.93.0` + PostgreSQL 16 (`@payloadcms/db-postgres`) + TypeScript `5.7.2` + Tailwind CSS 4.
- **Deployment Constraints**: Single-instance modular monolith (`REPLICA_COUNT=1` enforced by `src/instrumentation.ts`), `<= 500 MB` RAM container fence (`docker-compose.yml`), zero external message brokers (uses Payload Jobs `autoRun` every `*/30s`, `limit: 25`), zero external cloud LLM dependencies.
- **Architectural Topology Evaluation (Conway's Law)**: **Modular Monolith (Default — Approved)**. No distributed service split is justified: there is no separate PCI CDE boundary (catalog import never touches Stripe secrets or payment paths), no heterogeneous GPU requirement in Wave 1 (local `gemma-4-e2b` stays in Wave 2 via existing optional `localLlmClient.ts`), and single-team ownership. All Wave 1 logic lives in cohesive modules under `src/lib/catalog/`, `src/collections/`, `src/jobs/`, `src/app/api/admin/catalog/`, `src/components/admin/catalog/`, and `src/cli/`.
- **Commercial / Focus Constraints**: Respects `business-plan-waiver.md` Launch Valve Rule: Wave 1 ships deterministic onboarding (Import Spine, Browser `.xlsx`/`.csv` Wizard, Validated `.xlsx` Template, Agent CLI + `SKILL.md`, Vertical Presets, Schedule Copy/Templates/Holidays, Clone as Draft, Bulk Price/Deposit/Duration Editor, Storefront Readiness Widget). Wave 2 (6-tool MCP, Telegram multimodal extraction, SSRF media URL fetch, bilingual DB localization/translation) remains strictly out of Wave 1 code changes while its interface contracts are preserved in `contracts/catalog-api.md`.

---

## 2. Constitution Check (`.specify/memory/constitution.md` v1.10.1)

| Principle | Status | Verification |
| :--- | :---: | :--- |
| **I–III (Source of Truth `.claude/`, Transformer Not Fork, Protected Slots)** | **N/A (App Repo)** | Per Constitution v1.10.1 app-repo adaptation (`undreseller` is a Next.js + Payload app, not the `clai-helpers` CLI); `.claude/` remains canonical for the new `undreseller-catalog` skill (`T028`). |
| **IV (SemVer Discipline in 0.x Zone)** | **N/A (App Repo)** | Per Constitution v1.10.1 Release Gate (`N/A` for app repo — Docker releases from tagged commits; pinned dependency upgrades follow dedicated specs). |
| **V (Token Economy for AI Artifacts)** | **PASS** | New `.claude/skills/undreseller-catalog/SKILL.md` (`T028`) is strictly budgeted at `<= 900` tokens (asserted automatically in `T027`) with zero decorative clones or extraneous `ultrathink` markers. |
| **VI (Cross-AI Review Gate — NON-NEGOTIABLE)** | **PASS (Enforced)** | `/speckit.implement` is gated on `/speckit.analyze` `PASS` (`reviews/analyze.md`) plus `>= 2` distinct external AI `/speckit.review` `PASS` verdicts before writing implementation code. |
| **VII (Artifact Versioning)** | **PASS** | Zero `.history/` copies created; every mutating stage (`specify`, `clarify`, `requirements-audit`, `plan`, `tasks`, `test-design`, `review`, `qa-signoff`) uses `snapshot-stage.{sh,ps1}` git tags. |
| **VII-B (Business Plan Stage)** | **PASS (Waived)** | Governed by `specs/019-catalog-import-ai-agents/business-plan-waiver.md` (Launch Valve Rule: Wave 1 deterministic onboarding first; Wave 2 MCP/Telegram/SSRF/Localization gated on Wave 1 client logs). |
| **VIII (Self-Maintaining Knowledge)** | **PASS** | Living specs `specs/main/architecture.md` and `specs/main/requirements.md` updated (`T042`); reusable import spine patterns staged for `/learn` extraction. |
| **IX (Two-Phase Review Flow)** | **PASS** | Planning artifacts live strictly on `specs/019-catalog-import-ai-agents`; implementation code lands on `<slug>` implementation branch after planning gate approval. |
| **X (Zero-Downtime Data Architecture & Expand/Contract — NON-NEGOTIABLE)** | **PASS** | 4-phase Expand/Contract in `data-model.md §4`: additive-only `20261212_000001_019_catalog_import_expand.ts` (`IF NOT EXISTS`, `SET LOCAL lock_timeout = '5s'` / non-transactional `CONCURRENTLY` note on `users_api_key_index_idx`), guarded `down()`, `push` vs `migrate` parity test (`T006`), zero single-step breaking DDL. |
| **XI (Spike Governance & Prototype Deprecation)** | **PASS** | Gate 1 spike (`T002`, `research.md D5`) timeboxed `<= 45 min` (`<= 2 days`), verified with numerical metrics (`0` schema drift, `#16091` repro), and enforces Mandatory Code Disposal (scratch probe deleted; production code written clean-room). |
| **XII (QA & Test Artifact Contour — ISO 29119 + 29148)** | **PASS** | Stage 2.5 `requirements-audit.md` (**PASS**, 0 violations); Stage 5.5 `qa/{rtm-matrix,test-cases,uat-scenarios,regression-suite}.md` (100% Wave 1 RTM coverage, 42 TCs, DT-01/02, STM-01, EC-01..03, UAT-001..006); Stage 8.5 `/speckit.qa-signoff` mandatory before merge; §XII.4 evidence-backed completion enforced. |
| **XIII (Sovereign Capacity & Productization Discipline)** | **PASS** | Strict Wave 1 MVP scope (`42` atomic tasks `< 500 LOC` each); Wave 2 deferred to prevent WIP overload; Wave 1 presets/CLI/wizard directly eliminate manual onboarding waste across client deployments. |
| **XIV–XV (Signal-Based GTM & Two-Layer Client Artifacts)** | **PASS (Aligned)** | External vendor-blog benchmarks explicitly tagged `[HEURISTIC]` `[UNRELIABLE: LEVEL 3]` in `spec.md` & `business-plan-waiver.md`; no client Discovery memo produced in this engineering feature. |

**Gate Evaluation**: **0 unjustified violations — proceed cleanly.**

---

## 3. Wave 1 Architecture & Module Map

| Layer | File / Module Path | Responsibility |
| :--- | :--- | :--- |
| **Migration & Schema (`[DB]`)** | `src/migrations/20261212_000001_019_catalog_import_expand.ts` + `src/migrations/index.ts` | Expand-only DDL for `catalog_import_batches`, `users` API-key columns (`enable_a_p_i_key`, `api_key`, `api_key_index`), `payload_locked_documents_rels.catalog_import_batches_id`, guarded `down()`. |
| **Collections (`[DB]`)** | `src/collections/CatalogImportBatches.ts`, `src/collections/Users/index.ts`, `src/collections/Products/index.ts`, `src/payload.config.ts` | Register `CatalogImportBatches` (API-locked write barrier), enable `Users.auth.useAPIKey: true` with `adminOnlyFieldAccess`, register `catalogImportApplyTask`, mount `/admin/catalog-import` view & `CloneServiceButton` on `Products`. |
| **Pure Domain (`[BE]`)** | `src/lib/catalog/types.ts`, `schemas.ts`, `priceParser.ts`, `slugify.ts`, `tempRefGraph.ts`, `csvSanitizer.ts`, `markdownToLexical.ts`, `planValidator.ts`, `xlsxTemplate.ts`, `presets/{index,barbershop,beautySalon}.ts` | Zero-IO Zod schemas (`CatalogImportPlan` v1), major-USD parser & non-USD rejector, Cyrillic transliterator, topological `#temp` resolver (`UNRESOLVED_TEMP_REF`/`CYCLIC_TEMP_REF`), OWASP CSV formula neutralizer, Markdown→Lexical + HTML strip, `.xlsx` template builder, vertical presets. |
| **Domain Spine & Jobs (`[BE]`)** | `src/lib/catalog/catalogAuth.ts`, `catalogImportService.ts`, `scheduleService.ts`, `readinessService.ts`, `src/jobs/catalogImportApply.ts`, `src/jobs/gdprPurge.ts` | `plan()` (dry-run + `EXISTING_RESERVATIONS_CONFLICT` read-only check), single-flight `apply()` (advisory lock + CAS + 25-row chunk job + `overrideAccess: false` + `_status: 'draft'` + `Resources.active = false` + `rollbackSnapshotJson` + `clearSlotCache()` + `AuditEvents`), session-only `publishBatch()`, referential-safe `rollback()`, `cloneProductAsDraft()`, schedule copy/templates/holidays, Readiness evaluator, 90-day `staged_plan_json` purge. |
| **REST API (`[BE]`)** | `src/app/api/admin/catalog/{schema,readiness,export,template.xlsx,plan}/route.ts`, `batches/route.ts`, `batches/[id]/{route,apply,publish,rollback}/route.ts`, `products/[id]/clone/route.ts` | `OWNER`-only REST surface with Zod validation, fixed-window rate limits (`10/60s` mutating, `30/60s` reads), single-shot & multi-chunk JSONL/CSV staging (`X-Chunk-Index`/`X-Chunk-Final`), paginated batch history list, session-only `/publish` enforcement (`403 SESSION_REQUIRED_FOR_PUBLISH`). |
| **Agent CLI & Skill (`[BE]`/`[DOC]`)** | `src/cli/catalog.ts`, `package.json` (`"catalog"` script), `SKILL.md` (or `.claude/skills/undreseller-catalog/SKILL.md` + root link) | Non-interactive CLI (`doctor`, `export`, `import --dry-run|--apply`, `rollback`, `preset list|apply`), env-only `UNDRESELLER_API_KEY`, stdout/stderr split, exit codes `0/2/3/4/5`, compact `SKILL.md <= 900` tokens. |
| **Admin UI (`[FE]`)** | `src/components/BeforeDashboard/ReadinessWidget.tsx` (wired into `BeforeDashboard/index.tsx`), `src/components/admin/catalog/{CatalogImportView,SpreadsheetWizard,ColumnMapper,BatchReviewPanel,PresetLoader,ScheduleToolsPanel,BulkPriceEditor,CloneServiceButton}.tsx` | Browser-side `.xlsx` parsing (`read-excel-file`), Fresha/Square (with scale toggle)/YCLIENTS column presets, 25-row JSONL chunk uploader, Batch Review with human-only Publish & Rollback, Vertical Presets, Schedule Copy/Holidays, Clone as Draft, Bulk Price/Deposit/Duration Editor, Readiness Widget («Пусковой кран»), WCAG 2.1 AA + `ru`/`en` + explicit empty/loading/error states. |

---

## 4. Dependency Policy & Supply-Chain CVE Gate (`NFR-019-04`)

| Package | Pinned Range (Careted Floor) | Usage Context | License |
| :--- | :--- | :--- | :--- |
| `zod` | `^3.24.0` | Runtime schema validation (`CatalogImportPlan`, API routes, CLI responses) | MIT |
| `csv-parse` | `^7.0.2` | Server-side streaming CSV ingestion (`POST /plan`) | MIT |
| `read-excel-file` | `^9.3.20` | **Browser-only** `.xlsx` parsing in `/admin/catalog-import` | MIT |
| `fflate` (override/pin) | `^0.8.4` (`>= 0.8.4` in both `"overrides"` and `"pnpm.overrides"`) | Lockfile security floor for `read-excel-file` transitive ZIP extraction | MIT |
| `write-excel-file` | `^4.0.0` | Validated `.xlsx` template generation (`GET /template.xlsx`) | MIT |
| `@onparallel/write-excel-file-data-validation` | `^1.0.0` *(exact floor locked in `T001`; fallback: zero-dep OOXML `<dataValidations>` XML patch if unavailable or failing audit)* | Excel enum dropdown validation in `.xlsx` template | MIT |

**Explicitly Forbidden**: `xlsx`, `exceljs`, `papaparse < 5.7.1`, `@payloadcms/plugin-import-export`, `@brainwebuk/payload-plugin-mcp-oauth`.
**Lockfile & Audit Gate**: Pin `fflate` in both `package.json#overrides` (npm/bun workspace lockfile `bun.lock`) and `package.json#pnpm.overrides` (CI/prod `pnpm-lock.yaml`); active lockfile integrity + `pnpm audit` (or `npm audit --omit=dev` when `pnpm` unavailable) MUST exit with **0 High / 0 Critical** advisories before Phase 1 completes.

---

## 5. STRIDE Threat Model (Wave 1 Network & Auth Surfaces)

| Category | Threat | Concrete Control in Wave 1 |
| :--- | :--- | :--- |
| **Spoofing (S)** | API key leaked via CLI args or forged `Authorization` on `/publish` | CLI rejects `--api-key`/`--token` (exit `2`); `authorizeCatalogSessionOwner` strips `authorization` header before `payload.auth()` and requires `payload-token` cookie (`403 SESSION_REQUIRED_FOR_PUBLISH`). |
| **Tampering (T)** | CSV formula injection (`=cmd\|...`), raw HTML/script in Markdown, or overwriting `Resources.feedTokenVersion` | OWASP prefix `'` on CSV export cells starting with `= + - @ \t \r`; HTML/script stripped before `convertMarkdownToLexical`; `feedTokenVersion` rejected with `FORBIDDEN_FIELD_FEED_TOKEN_VERSION`. |
| **Repudiation (R)** | Unattributed bulk price/schedule modifications or batch publish/rollback | Immutable `AuditEvents` row written on every `apply`, `publishBatch`, `rollback`, and `clone` with `actorId`, `sourceType`, `batchId`, and counts (0 PII). |
| **Information Disclosure (I)** | Non-`OWNER` reading `CatalogImportBatches` or PII/secrets leaking in logs | `CatalogImportBatches.access.read = adminOnly`; `Users` API-key fields restricted to `adminOnlyFieldAccess`; zero raw keys/headers/PII in logs or `AuditEvents.metadataJson`. |
| **Denial of Service (D)** | Giant `.xlsx`/JSONL OOM on 500 MB container, concurrent batch race, endpoint flooding | Browser-only `.xlsx` parsing; hard caps `N <= 2,000` & `<= 5 MB` (`413`); 25-row chunked job; single-flight `pg_advisory_xact_lock` (`409`); rate limits `10/60s` & `30/60s` (`429 + Retry-After`). |
| **Elevation of Privilege (E)** | Payload Local API default `overrideAccess: true` bypassing ACL, or agent publishing live prices | Explicit `overrideAccess: false` + `user: actorUser` on every catalog/schedule Local API write; `apply()` strictly forces `_status: 'draft'` and `Resources.active: false`. |

---

## 6. Database Migration Strategy (4-Phase Expand/Contract)

Full DDL manifest in `data-model.md`:
1. **Expand (`T005`)**: Single additive migration `20261212_000001_019_catalog_import_expand.ts` creating `catalog_import_batches` + enums + indexes, adding nullable `users` API-key columns, and adding `payload_locked_documents_rels.catalog_import_batches_id`. Executes in `<= 5 s` (budget `<= 30 s`). Verified by scratch-DB `push` vs `migrate` parity test (`T006`).
2. **Dual-Write**: N/A (new table starts empty; zero DDL on existing catalog collections).
3. **Retention Read-Switch (`T037`)**: Nightly `gdprPurge` nulls `catalog_import_batches.staged_plan_json` for terminal batches older than 90 days.
4. **Contract**: Nothing dropped in Wave 1. `down()` is guarded against non-empty `catalog_import_batches` per `017` canon.

---

## 7. Observability, Operational Readiness Review (ORR) & Recovery

- **Structured Logging**: Emit JSON structured logs via existing app logger with `{ event, batchId, sourceType, actorId, processedRows, totalRows, durationMs, status }` — strictly zero API keys, zero `Authorization` headers, zero customer PII.
- **Telemetry / Metrics**: Single-VPS modular monolith uses structured log events + `CatalogImportBatches` durability counters (consistent with `018` plan: no OpenTelemetry collector added unless a trace backend is provisioned).
- **SLO / SLI Impact**: Admin import endpoints are isolated from public `/api/availability` and `/api/booking` rate-limit buckets; chunked 25-row job execution keeps event-loop lag minimal and total RSS `<= 500 MB`.
- **RTO / RPO & Rollback**: `catalog_import_batches` lives in the same PostgreSQL 16 backup/WAL chain as `products` (RPO = last backup + WAL, RTO `<= 4 h`). Operational rollback of bad catalog edits takes `< 30 s` via `catalogImportService.rollback(batchId)`. Runbook updates (`docs/ops-runbook.md`) cover API-key rotation, stuck `applying` batch recovery, and verifying `<= 500 MB` RSS.

---

## 8. Delivery Sequencing (Wave 1 Sub-Phases)

1. **Phase 1 — Setup & Shared Contracts (`T001–T004`)**: Dependency install + `pnpm audit` 0 H/C, Gate 1 spike (`Users.useAPIKey` columns & `#16091` check + spike disposal), shared config wiring (`package.json`, `payload.config.ts`, `migrations/index.ts`), shared types & Zod schemas.
2. **Phase 2 — Foundational Spine (`T005–T015`)**: Expand migration + parity test, `CatalogImportBatches` & `Users.useAPIKey` config, pure parsers/validators/slugify/Markdown→Lexical + TDD unit suite, `catalogAuth`, core `catalogImportService` (`plan`, `apply`, `publishBatch`, `rollback`), `catalogImportApplyTask` + core integration tests.
3. **Phase 3 — US1 & US4: Admin API, Browser CSV/XLSX Wizard, Validated Template & Rollback (`T016–T024`)**: All `/api/admin/catalog/*` routes, `.xlsx` template & OWASP CSV export, API contract tests, `/admin/catalog-import` Wizard + Fresha/Square/YCLIENTS mappers + Batch Review (Publish/Rollback) + bilingual UI copy.
4. **Phase 4 — US2: Agent-Friendly CLI & `SKILL.md` (`T025–T028`)**: `src/cli/catalog.ts`, exit-code & idempotency tests, compact `SKILL.md` (`<= 900` tokens) + token-budget assertion test.
5. **Phase 5 — US3: Deterministic Onboarding UX (`T029–T036`)**: Vertical presets (`barbershop`, `beauty-salon`), `scheduleService` (copy `WeeklyHours`, weekday templates, holiday `AvailabilityExceptions`), `CloneServiceButton` (`#6157`), `BulkPriceEditor` (`#16091`-immune), `ReadinessWidget` («Пусковой кран») in `BeforeDashboard`, onboarding integration tests.
6. **Phase 6 — Polish, E2E, Security, Perf & ORR (`T037–T042`)**: `gdprPurge` 90-day `staged_plan_json` sweep, Playwright E2E regression (`wizard → apply → publish → /book → rollback`), security negative suite (ACL/CSV-injection/session-only publish/rate-limit/log-hygiene), 500-row RSS & latency benchmark, `docs/ops-runbook.md` & `generate:types`, final sync & full regression gate (`pnpm validate && pnpm lint && pnpm test:int && pnpm build && pnpm audit`).
