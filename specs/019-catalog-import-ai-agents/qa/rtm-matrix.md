# Requirements & Risk Traceability Matrix (RTM): 019-catalog-import-ai-agents

- **Standard**: ISO/IEC/IEEE 29119-2/3/4:2021
- **Created**: 2026-12-12
- **Source Spec**: `specs/019-catalog-import-ai-agents/spec.md` (post-Clarify Session `2026-12-12`)
- **Audit Gate**: `specs/019-catalog-import-ai-agents/requirements-audit.md` (**PASS**)
- **Active Release Scope**: **Wave 1 MVP** (`FR-019-01`..`FR-019-12`, `FR-019-18`, `NFR-019-01`..`NFR-019-10`) — **100% COVERED**; **Wave 2** (`FR-019-13`..`FR-019-17`) — **DEFERRED** per `business-plan-waiver.md` & Clarifications #1–#2.

---

## 1. Functional Requirements Traceability (`FR-019-01` .. `FR-019-18`)

| Req ID | Wave | Суть | Impact | Prob | Risk Score | Test Tier | Test Cases | Task | Implementation PR | Defect IDs | Статус |
| :----- | :--- | :--- | :---: | :---: | :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| FR-019-01 | W1 | Single domain spine (`catalogImportService`) & `CatalogImportBatches` 10-state FSM + Expand-only migration | 5 | 4 | **20** | Smoke / Regression | `TC-019-001`, `TC-019-002`, `TC-019-003`, `TC-019-004`, `UAT-001`, `EC-01` | `T005`, `T006`, `T013`, `T014` | `[PENDING]` | — | **COVERED** |
| FR-019-02 | W1 | Canonical `CatalogImportPlan` v1, `N=0..2,000`/`5 MB` BVA, USD price parser & non-USD rejection, `feedTokenVersion` strip, `EXISTING_RESERVATIONS_CONFLICT` | 5 | 4 | **20** | Smoke / Sanity / Regression | `TC-019-005`..`TC-019-013`, `UAT-001`, `UAT-005`, `EC-02` | `T004`, `T007`, `T010`, `T011`, `T013` | `[PENDING]` | — | **COVERED** |
| FR-019-03 | W1 | Topological `#temp` resolution (`UNRESOLVED_TEMP_REF` / `CYCLIC_TEMP_REF`), Markdown→Lexical + HTML/script strip, Cyrillic slugify | 4 | 4 | **16** | Sanity / Regression | `TC-019-014`, `TC-019-015`, `TC-019-016`, `TC-019-017` | `T007`, `T008`, `T009`, `T011` | `[PENDING]` | — | **COVERED** |
| FR-019-04 | W1 | Chunked draft-only `apply` (25/chunk, `overrideAccess: false`), `Resources.active=false`, session-only `publishBatch`, referential-safe `rollback`, `clearSlotCache`, `AuditEvents` | 5 | 5 | **25** | Smoke / Sanity / Regression | `TC-019-018`..`TC-019-024`, `UAT-001`, `UAT-004`, `EC-01`, `EC-03` | `T014`, `T015`, `T019`, `T037` | `[PENDING]` | — | **COVERED** |
| FR-019-05 | W1 | `OWNER`-only `/api/admin/catalog/*`, session-cookie-only `/publish` (`403` on API key), scoped `OWNER` API keys, rate limits `10/60s` & `30/60s` (`429 + Retry-After`) | 5 | 4 | **20** | Smoke / Sanity / Regression | `TC-019-025`, `TC-019-026`, `TC-019-027`, `TC-019-028`, `UAT-002`, `EC-03` | `T003`, `T012`, `T016`, `T018`, `T019`, `T020` | `[PENDING]` | — | **COVERED** |
| FR-019-06 | W1 | Browser CSV/XLSX Wizard (`/admin/catalog-import`, client `read-excel-file`, Fresha/Square/YCLIENTS presets, 25-row JSONL stream), `.xlsx` template dropdowns, OWASP CSV neutralization | 4 | 4 | **16** | Smoke / Sanity / Regression | `TC-019-029`, `TC-019-030`, `TC-019-031`, `UAT-001` | `T016`, `T017`, `T021`, `T022`, `T024` | `[PENDING]` | — | **COVERED** |
| FR-019-07 | W1 | Agent CLI (`pnpm catalog`), env-only API key (reject `--api-key` exit `2`), stdout/stderr split, `--no-input`, exit codes `0/2/3/4/5`, `SKILL.md <= 900` tokens | 4 | 3 | **12** | Sanity / Regression | `TC-019-032`, `TC-019-033`, `TC-019-034`, `UAT-002` | `T025`, `T026`, `T027`, `T028` | `[PENDING]` | — | **COVERED** |
| FR-019-08 | W1 | Vertical JSON presets (`barbershop`, `beauty-salon`) via `catalogImportService` strictly into drafts | 3 | 2 | **6** | Sanity | `TC-019-035`, `UAT-003` | `T029`, `T033`, `T034` | `[PENDING]` | — | **COVERED** |
| FR-019-09 | W1 | Copy `WeeklyHours`, weekday templates, holiday `AvailabilityExceptions` with `EXISTING_RESERVATIONS_CONFLICT` warning, rollback snapshot & `clearSlotCache` | 4 | 4 | **16** | Sanity / Regression | `TC-019-013`, `TC-019-036`, `UAT-005` | `T030`, `T033`, `T034` | `[PENDING]` | — | **COVERED** |
| FR-019-10 | W1 | Clone Service as Draft (`-copy-N` unique slug workaround for `#6157`, preserves booking fields, `_status: 'draft'`) | 3 | 3 | **9** | Sanity | `TC-019-037`, `UAT-003` | `T031`, `T033`, `T035` | `[PENDING]` | — | **COVERED** |
| FR-019-11 | W1 | Bulk Price / Deposit / Duration Editor routed through `catalogImportService` (immune to `#16091`) | 4 | 3 | **12** | Sanity / Regression | `TC-019-038`, `UAT-006` | `T002`, `T033`, `T035` | `[PENDING]` | — | **COVERED** |
| FR-019-12 | W1 | Storefront Readiness Widget («Пусковой кран») in `BeforeDashboard` + `GET /api/admin/catalog/readiness` (4 blockers + `/book` link) | 3 | 3 | **9** | Smoke / Sanity | `TC-019-039`, `UAT-003` | `T032`, `T033`, `T036` | `[PENDING]` | — | **COVERED** |
| FR-019-18 | W1 | Strict domain & security isolation (zero mutations/PII exposure on operational/money/auth tables; zero hard delete via import) | 5 | 3 | **15** | Regression | `TC-019-023`, `TC-019-026`, `TC-019-040` | `T012`, `T014`, `T039` | `[PENDING]` | — | **COVERED** |
| FR-019-13 | W2 | Stateless Streamable HTTP MCP (`POST /api/mcp`), dual kill-switch, `Origin` 403, `<= 256 KB`, `OWNER` auth | 5 | 4 | **20** | Wave 2 | `TC-019-W2-001..005` (planned) | Deferred (Wave 2) | `[DEFERRED]` | — | **DEFERRED (Wave 2)** |
| FR-019-14 | W2 | Exactly 6 domain MCP tools (`<= 7,200` tokens), `concise` pagination, draft-only | 4 | 3 | **12** | Wave 2 | `TC-019-W2-006..008` (planned) | Deferred (Wave 2) | `[DEFERRED]` | — | **DEFERRED (Wave 2)** |
| FR-019-15 | W2 | Telegram Staff Bot `OWNER`-only multimodal extraction (`gemma-4-e2b`, `reasoning_effort: 'none'`, `.xlsx` ZIP-bomb guard) | 5 | 4 | **20** | Wave 2 | `TC-019-W2-009..014` (planned) | Deferred (Wave 2) | `[DEFERRED]` | — | **DEFERRED (Wave 2)** |
| FR-019-16 | W2 | SSRF-hardened `imageUrl` media import (`https:`, `redirect: 'error'`, DNS blocklist, `<= 5 MB`, JPEG/PNG/WebP only) | 5 | 4 | **20** | Wave 2 | `TC-019-W2-015..019` (planned) | Deferred (Wave 2) | `[DEFERRED]` | — | **DEFERRED (Wave 2)** |
| FR-019-17 | W2 | Bilingual empty-locale draft auto-translation (`ru` ↔ `en`, gated on Payload DB `localization` ADR) | 3 | 3 | **9** | Wave 2 | `TC-019-W2-020..021` (planned) | Deferred (Wave 2) | `[DEFERRED]` | — | **DEFERRED (Wave 2)** |

---

## 2. NFR Traceability & Level 1 Evidence Table

| NFR ID | Категория | Требование | Метод валидации | Инструмент | Threshold | Test Cases | Task | Evidence (файл) | Статус |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| NFR-019-01 | Memory Fence | Total RSS `<= 500 MB`, transient server chunk heap `<= 10 MB` (target `<= 0.2 MB` / 25 rows), 0 server `.xlsx` DOM parse | 500-row stress & heap profiling | Node `process.memoryUsage()` + Docker `stats` | `RSS <= 500 MB`, chunk delta `<= 10 MB` | `TC-019-041`, `UAT-001`, `EC-02` | `T015`, `T040` | `[PENDING: evidence/perf-benchmark.md]` | `[ ]` |
| NFR-019-02 | Latency | Readiness/schema `p95 <= 150ms / p99 <= 400ms`; 50-row plan `p95 <= 800ms / p99 <= 2,000ms`; apply `>= 25 rows / 30s` | Latency benchmark (100 samples) | Vitest / Autocannon / Node `perf_hooks` | Exact p95/p99 & throughput bounds | `TC-019-041` | `T040` | `[PENDING: evidence/perf-benchmark.md]` | `[ ]` |
| NFR-019-03 | Context Budget | Wave 1 `SKILL.md <= 900` tokens (Wave 2 MCP `<= 7,200` tokens deferred) | Automated token counter test | Vitest (`tiktoken` / deterministic BPE check) | `<= 900` tokens | `TC-019-034` | `T027`, `T028` | `[PENDING: test log catalog-cli]` | `[ ]` |
| NFR-019-04 | Supply Chain | `pnpm audit` `0 High / 0 Critical`; pinned floors (`payload >= 3.93.0`, `csv-parse >= 7.0.2`, `read-excel-file >= 9.3.20`, `fflate >= 0.8.4`); 0 forbidden packages | Automated dependency & lockfile audit | `pnpm audit --json` + lockfile policy check | `0 High`, `0 Critical`, `0 forbidden` | `TC-019-042` | `T001`, `T042` | `[PENDING: evidence/audit-report.json]` | `[ ]` |
| NFR-019-05 | Concurrency & Idempotency | `UNIQUE(idempotencyKey)` = `0` duplicates; single-flight `pg_advisory_xact_lock` + CAS = `409 IMPORT_IN_PROGRESS` | Parallel race & replay integration test | Vitest (`Promise.all` against PG16) | `0` duplicates, deterministic `409` | `TC-019-019`, `TC-019-020`, `UAT-002`, `EC-01` | `T014`, `T015` | `[PENDING: test log catalog-import-service]` | `[ ]` |
| NFR-019-06 | Log Hygiene | `0` API keys, `PAYLOAD_SECRET`, `Authorization` headers, or customer PII in logs & `AuditEvents` | Negative log-stream & DB capture scan | Vitest spy on logger + SQL query on `audit_events` | `0` secret/PII matches | `TC-019-040` | `T039` | `[PENDING: test log catalog-security]` | `[ ]` |
| NFR-019-07 | Migration Parity | Expand-only DDL `<= 30 s` on PG16 + `push` vs `migrate` schema parity + guarded `down()` | Fresh scratch-DB migrate + parity diff | Vitest (`catalog-migration-parity.int.spec.ts`) | `<= 30 s`, `0` schema diffs, guarded `down` | `TC-019-001`, `TC-019-002` | `T005`, `T006` | `[PENDING: test log migration-parity]` | `[ ]` |
| NFR-019-08 | Degradation | Unset `LOCAL_LLM_BASE_URL` / `MCP_ENABLED` / Telegram tokens → Wave 1 100% healthy, 0 boot errors | Fault-injection boot & route test | Vitest with stripped env vars | `0` errors, HTTP 200 on Wave 1 routes | `TC-019-042` | `T020`, `T042` | `[PENDING: test log boot-degradation]` | `[ ]` |
| NFR-019-09 | A11y & UI States | WCAG 2.1 AA `>= 4.5:1`, keyboard nav, ARIA errors, `ru`/`en`, explicit empty/loading/error states | E2E UI & keyboard/ARIA check | Playwright (`catalog-import.e2e.spec.ts`) | `0` A11y/state defects | `TC-019-030`, `TC-019-039` | `T022`, `T036`, `T038` | `[PENDING: playwright-report]` | `[ ]` |
| NFR-019-10 | Regression Gate | `pnpm validate`, `pnpm lint`, `pnpm test:int` (232+ + 019), `pnpm build`, `generate:types` drift-free | Full local/CI verification pipeline | `tsc`, `eslint`, `vitest`, `next build` | Exit `0` across all 5 gates | `TC-019-042` | `T041`, `T042` | `[PENDING: evidence/regression-log.txt]` | `[ ]` |

---

## 3. Coverage Summary

- **Wave 1 Functional Requirements (`13 / 13`)**: **100% COVERED** (`TC-019-001` .. `TC-019-040` + `UAT-001` .. `UAT-006`).
- **Wave 1 Non-Functional Requirements (`10 / 10`)**: **100% COVERED** with Level 1 Evidence slots.
- **Wave 1 Critical Requirements (`Risk >= 20`, 6 total: `FR-019-01`, `FR-019-02`, `FR-019-04`, `FR-019-05`, `NFR-019-01`, `NFR-019-05`)**: **6 / 6** covered by Decision Tables, State Transition Matrices, 7-Point BVA, Attack/Error Guessing, Exploratory Charters (`EC-01`..`EC-03`), and UAT (`UAT-001`..`UAT-006`).
- **Wave 2 Requirements (`5 / 5`)**: Explicitly marked **DEFERRED (Wave 2)** with planned case IDs (`TC-019-W2-*`) — zero silent gaps.
