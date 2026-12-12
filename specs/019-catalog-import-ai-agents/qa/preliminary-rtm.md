# Preliminary Requirements Traceability Matrix (Draft RTM): 019-catalog-import-ai-agents

- **Created**: 2026-12-12
- **Source Spec**: `specs/019-catalog-import-ai-agents/spec.md` (post-Clarify Session `2026-12-12`)
- **Audit Gate**: `specs/019-catalog-import-ai-agents/requirements-audit.md` (**PASS**)
- **Scoring Rubric**: `Risk Score = Impact (1–5) × Probability (1–5)`
  - `>= 20` (**Critical**): Decision Table + State Transition Machine + Exploratory Charter + UAT
  - `15–19` (**High**): BVA (7-point), Negative Tests, Failure Simulation
  - `6–14` (**Medium**): EP + Basic Negative Checks
  - `1–5` (**Low**): Smoke Happy-Path

## Functional Requirements (`FR-019-01` .. `FR-019-18`)

| Req ID | Wave | Тип | Формулировка | Impact | Prob | Risk Score | Обязательные техники верификации | Planned Verification Level |
| :----- | :--- | :-- | :----------- | :----- | :--- | :--------- | :------------------------------- | :------------------------- |
| FR-019-01 | W1 | FR | Single Domain Spine (`catalogImportService`) & `CatalogImportBatches` 10-state staging collection + Expand-only migration | 5 | 4 | **20** | Decision Table, State Transition Machine, Exploratory Charter, UAT | Integration + Migration Parity + Manual QA |
| FR-019-02 | W1 | FR | Canonical `CatalogImportPlan` v1 validation, `N=0..2,000`/`5 MB` bounds, USD price normalization & non-USD rejection, `feedTokenVersion` strip, `EXISTING_RESERVATIONS_CONFLICT` warnings | 5 | 4 | **20** | Decision Table, State Transition Machine, BVA (7-point), Exploratory Charter, UAT | Unit + Integration + Negative Security Tests |
| FR-019-03 | W1 | FR | Topological `#temp` reference resolution (`UNRESOLVED_TEMP_REF` / `CYCLIC_TEMP_REF`) & server Markdown→Lexical conversion (HTML/script strip) | 4 | 4 | **16** | BVA (7-point), Negative Tests (XSS/cycles), Failure Simulation | Unit + Integration (Vitest) |
| FR-019-04 | W1 | FR | Chunked draft-only `apply` (25/chunk, `overrideAccess: false` + `user`), `Resources.active=false`, session-only `publishBatch`, referential-safe `rollback`, `clearSlotCache`, immutable `AuditEvents` | 5 | 5 | **25** | Decision Table, State Transition Machine, Exploratory Charter, UAT | Integration (Vitest) + Playwright E2E + Manual QA |
| FR-019-05 | W1 | FR | `OWNER`-only `/api/admin/catalog/*` REST API, session-only `/publish` (`403` on API key), scoped `OWNER` API keys, rate limits `10/60s` & `30/60s` (`429 + Retry-After`) | 5 | 4 | **20** | Decision Table, State Transition Machine, Attack Guessing, Exploratory Charter, UAT | Integration AuthZ/RL Tests + Contract Test |
| FR-019-06 | W1 | FR | Browser CSV/XLSX Import Wizard (`/admin/catalog-import`, client `read-excel-file`, Fresha/Square/YCLIENTS presets, 25-row JSONL stream), `.xlsx` template with dropdowns, OWASP CSV formula neutralization | 4 | 4 | **16** | BVA (7-point), Negative Tests (CSV injection, malformed xlsx), Failure Simulation | Unit + Playwright E2E |
| FR-019-07 | W1 | FR | Agent-friendly CLI (`undreseller catalog ...`), env-only API key (reject `--api-key` exit `2`), stdout/stderr split, `--no-input`, exit codes `0/2/3/4/5`, compact `SKILL.md <= 900` tokens | 4 | 3 | **12** | EP + Negative Checks (exit codes, non-TTY, secret flag rejection) | Integration CLI Suite (Vitest) |
| FR-019-08 | W1 | FR | Vertical JSON presets (`barbershop`, `beauty-salon`) routed via `catalogImportService` strictly into drafts | 3 | 2 | **6** | EP + Basic Negative Checks | Integration (Vitest) |
| FR-019-09 | W1 | FR | Copy `WeeklyHours`, weekday templates, bulk holiday `AvailabilityExceptions` with dry-run `EXISTING_RESERVATIONS_CONFLICT` warning, rollback snapshot & `clearSlotCache` | 4 | 4 | **16** | BVA (7-point), Negative Tests (overlapping bookings, invalid break ranges), Failure Simulation | Unit + Integration (Vitest) |
| FR-019-10 | W1 | FR | Clone Service as Draft (`-copy-N` unique slug workaround for `#6157`, preserves booking fields, `_status: 'draft'`) | 3 | 3 | **9** | EP + Negative Checks (slug collision chain) | Integration + Playwright E2E |
| FR-019-11 | W1 | FR | Bulk Price / Deposit / Duration Editor routed via `catalogImportService` (immune to `#16091` named-tab BulkEdit bug) | 4 | 3 | **12** | EP + Negative Checks (`depositAmount > priceInUSD` rejection) | Integration + Playwright E2E |
| FR-019-12 | W1 | FR | Storefront Readiness Widget («Пусковой кран») in `BeforeDashboard` + `GET /api/admin/catalog/readiness` (4 blockers + `/book` link) | 3 | 3 | **9** | EP + Basic Negative Checks (each blocker toggle) | Integration + Playwright E2E |
| FR-019-13 | W2 | FR | Stateless Streamable HTTP MCP (`POST /api/mcp`), dual kill-switch (`MCP_ENABLED` + `FeatureSettings.mcpEnabled`), `Origin` `403`, `<= 256 KB` `413`, `maxToolInputElements`, `OWNER` auth, `30/60s` RL | 5 | 4 | **20** | Decision Table, State Transition Machine, Attack Guessing, Exploratory Charter, UAT | Wave 2 Security & Contract Integration Suite |
| FR-019-14 | W2 | FR | Exactly 6 coarse-grained domain MCP tools (`<= 7,200` tokens), `concise` pagination, draft-only apply, `schedule_apply_template` `dry_run: true` default, zero CRUD/delete tools | 4 | 3 | **12** | EP + Negative Checks (tool list snapshot, token count, forbidden ops) | Wave 2 Contract Integration Suite |
| FR-019-15 | W2 | FR | Telegram Staff Bot `OWNER`-only multimodal price-list extraction via `localLlmClient` (`gemma-4-e2b`, `reasoning_effort: 'none'`, 10–25 row chunks), server `.xlsx` ZIP-bomb/macro guard, temp file `finally` unlink, 2-step preview card | 5 | 4 | **20** | Decision Table, State Transition Machine, Prompt-Injection & ZIP-Bomb Negative Suite, UAT | Wave 2 Integration + Eval Suite |
| FR-019-16 | W2 | FR | SSRF-hardened `imageUrl` media import (`https:` only, `redirect: 'error'`, DNS pre-resolve + private/CGNAT/ULA/`::ffff:*` blocklist, direct IP bind, `<= 5 MB`, JPEG/PNG/WebP magic bytes, no SVG) | 5 | 4 | **20** | Decision Table, Attack Guessing (SSRF/DNS rebinding/SVG XSS), Exploratory Charter, UAT | Wave 2 Security Integration Suite |
| FR-019-17 | W2 | FR | Bilingual empty-locale draft auto-translation (`ru` ↔ `en`, preserves non-empty manual translations; gated on Payload DB `localization` ADR) | 3 | 3 | **9** | EP + Negative Checks (overwrite prevention, unset LLM disabled state) | Wave 2 Integration Suite (post-localization ADR) |
| FR-019-18 | W1+W2 | FR | Strict domain & security isolation (zero mutations/PII exposure on operational/money/auth tables; zero hard delete via import/MCP) | 5 | 3 | **15** | BVA (7-point), Negative Attack Tests, Failure Simulation | Automated Security Regression Suite |

## Non-Functional Requirements (`NFR-019-01` .. `NFR-019-10`)

| Req ID | Wave | Тип | Формулировка | Impact | Prob | Risk Score | Обязательные техники верификации | Planned Verification Level |
| :----- | :--- | :-- | :----------- | :----- | :--- | :--------- | :------------------------------- | :------------------------- |
| NFR-019-01 | W1+W2 | NFR | Memory Fencing: total RSS `<= 500 MB`, transient server chunk heap `<= 10 MB` (target `<= 0.2 MB` / 25 rows), zero full-DOM server `.xlsx` | 5 | 4 | **20** | Stress/Memory Profiling (500-row import), Failure Simulation, UAT | Container RSS Benchmark + Integration |
| NFR-019-02 | W1+W2 | NFR | Latency quantiles: readiness/schema `p95 <= 150ms`, 50-row plan `p95 <= 800ms`, MCP reads `p95 <= 250ms`, apply `>= 25 rows / 30s` | 3 | 3 | **9** | Latency Profiling & Throughput Check | Automated Benchmark / Integration |
| NFR-019-03 | W1+W2 | NFR | Context token budget: `SKILL.md <= 900` tokens (W1), MCP `tools/list <= 7,200` tokens (W2) | 3 | 2 | **6** | Deterministic Token-Count Assertion | Automated CI Unit Test |
| NFR-019-04 | W1+W2 | NFR | Supply-chain CVE gate: `pnpm audit` `0 High / 0 Critical`, pinned floors (`payload >= 3.93.0`, `csv-parse >= 7.0.2`, `read-excel-file >= 9.3.20`, `fflate >= 0.8.4`, `@modelcontextprotocol/sdk >= 1.32.0`), forbidden packages check | 5 | 3 | **15** | Dependency Audit, Lockfile Policy Check, Negative Review | Pre-Push / CI Gate (`pnpm audit`) |
| NFR-019-05 | W1 | NFR | Idempotency (`UNIQUE(idempotencyKey)`, `0` duplicates) & single-flight concurrency (`pg_advisory_xact_lock`, CAS, `409 IMPORT_IN_PROGRESS`) | 5 | 4 | **20** | State Transition Machine, Concurrency Race Simulation, UAT | Parallel Integration Tests (Vitest) |
| NFR-019-06 | W1+W2 | NFR | Log hygiene: `0` API keys, `PAYLOAD_SECRET`, `Authorization` headers, Telegram file URLs, or customer PII in logs & `AuditEvents` | 4 | 3 | **12** | Negative Log-Capture Scan | Automated Integration Log-Hygiene Test |
| NFR-019-07 | W1+W2 | NFR | Expand-only SQL migrations (`<= 30 s` on PG16) + `push` vs `migrate` schema-parity check + guarded `down()` | 4 | 3 | **12** | Fresh Scratch-DB Migrate + Schema-Parity Test | Pre-Push Integration Gate |
| NFR-019-08 | W1+W2 | NFR | Graceful degradation when `LOCAL_LLM_BASE_URL` unset, `MCP_ENABLED=false`, or Telegram tokens absent | 3 | 2 | **6** | EP + Fault-Injection Negative Checks | Integration Boot & Route Tests |
| NFR-019-09 | W1 | NFR | Accessibility (WCAG 2.1 AA `>= 4.5:1`, keyboard nav, ARIA), bilingual UI (`ru`/`en`), explicit empty/loading/error states | 3 | 3 | **9** | EP + Negative UI State Checks | Playwright E2E + Manual QA |
| NFR-019-10 | W1+W2 | NFR | Zero regressions: `pnpm validate`, `pnpm lint`, `pnpm test:int` (232+ existing + 019 suites), `pnpm build`, drift-free `generate:types` | 4 | 3 | **12** | Full Regression Suite Execution | Pre-Push Quality Gate |
