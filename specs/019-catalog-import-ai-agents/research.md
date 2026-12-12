# Research & Technical Decisions: 019 — Catalog Bulk Import, AI Agent Interfaces & Onboarding UX

- **Feature**: `019-catalog-import-ai-agents`
- **Date**: 2026-12-12
- **Scope**: Wave 1 (MVP) implementation decisions + Wave 2 architectural gates
- **Codebase Baseline**: Payload `3.93.0`, Next.js `16.5.0`, React `19.2.9`, PostgreSQL 16, Node `>=22.23.4`, `REPLICA_COUNT=1`, `<= 500 MB` RAM

---

## D1 — Canonical Domain Spine (`catalogImportService`) & Single-Flight Concurrency

- **Decision**: Centralize all catalog & schedule bulk mutations inside `src/lib/catalog/catalogImportService.ts` backed by a new Payload collection `CatalogImportBatches` (`slug: 'catalog-import-batches'`) and a chunked Payload Job (`catalog-import-apply`, 25 items/step). Serialize mutating batch operations (`apply`, `publishBatch`, `rollback`) with PostgreSQL `pg_advisory_xact_lock(hashtext('catalog_import_lock'))` + atomic CAS state transitions (`max 1` active mutating batch; concurrent attempt → `409 IMPORT_IN_PROGRESS`).
- **Rationale**:
  - Guarantees every channel (Browser Wizard, CLI, Presets, Schedule Tools, Bulk Editor, and Wave 2 MCP/Telegram) shares identical domain validation, `#temp` reference resolution, `_status: 'draft'` enforcement, `rollbackSnapshotJson` capture, `clearSlotCache()`, and immutable `AuditEvents` writes.
  - Prevents interleaved rollback snapshots when two `OWNER` sessions or CLI + Admin UI attempt concurrent bulk mutations.
  - Reuses existing `payload.config.ts` `jobs.autoRun` (`limit: 25`, `*/30s`) without introducing Redis, BullMQ, or external queues (preserving white-label VPS autonomy).
- **Alternatives Considered**:
  - `@payloadcms/plugin-import-export`: Rejected — broken 1:N relation round-trip (`payloadcms/payload#17110`), lacks `.xlsx`, lacks dry-run diff, lacks rollback snapshots.
  - Per-slug optimistic locking allowing concurrent batches: Rejected — breaks batch-level atomic rollback semantics and complicates memory fencing on a 500 MB container.

---

## D2 — Spreadsheet Parsing, Template Generation & Memory Fencing

- **Decision**:
  - **Browser `.xlsx` parsing (Wave 1)**: `read-excel-file >= 9.3.20` with lockfile-pinned `fflate >= 0.8.4` executed strictly in the browser inside `/admin/catalog-import`; mapped rows stream to `/api/admin/catalog/plan` in JSONL chunks of 25 rows.
  - **`.xlsx` template generation (Wave 1)**: `write-excel-file >= 4.x` + `@onparallel/write-excel-file-data-validation` (frozen header row, instructions sheet, dropdown validations for `paymentMode`, `bookable`, `addOn`, and live category slugs).
  - **Server streaming CSV (Wave 1)**: `csv-parse >= 7.0.2` (streaming async iterator) for CLI/API CSV imports; custom RFC 4180 streaming CSV serializer with OWASP WSTG-INPV-14 formula neutralization (prefixing leading `=`, `+`, `-`, `@`, `\t`, `\r` with `'`).
- **Rationale**:
  - Eliminates server-side full-DOM `.xlsx` memory blowup (10 MB `.xlsx` → ~320 MB JS heap on a 500 MB VPS).
  - Satisfies `NFR-019-04` (`pnpm audit` 0 High/Critical): avoids `xlsx` npm (`0.18.5`, CVE-2023-30533/CVE-2024-22363), `exceljs` (`4.4.0`, 17 CVEs in 2026), and `papaparse < 5.7.1`.
  - Pure major-USD price normalizer (`src/lib/catalog/priceParser.ts`) matches `src/lib/payments/amounts.ts` (`priceInUSD` in major USD) and fails closed on non-USD currency markers (`UNSUPPORTED_CURRENCY`) while requiring explicit `major USD` vs `minor cents` toggle in the Square preset.
- **Alternatives Considered**:
  - Server-side `.xlsx` parsing for Web UI: Rejected due to 500 MB RAM ceiling and ZIP-bomb risk.
  - CSV-only template without `.xlsx`: Rejected because merchant operators in beauty/barbershop/clinic verticals primarily edit catalogs in Excel/Google Sheets and rely on dropdown validation to prevent typo failures.

---

## D3 — Authentication Split: Scoped `OWNER` API Keys vs Browser Session-Cookie-Only Publish

- **Decision**:
  - Enable `useAPIKey: true` on `Users` (`src/collections/Users/index.ts`) with field-level `adminOnlyFieldAccess` on `enableAPIKey` and `apiKey` (via Payload `auth.useAPIKey` + field override or hook preventing non-`OWNER` users from enabling/using API keys).
  - Create a shared auth helper `src/lib/catalog/catalogAuth.ts`:
    - `authorizeCatalogOwner(req)` — accepts Payload `OWNER` session cookie OR `OWNER` API key (`Authorization: users API-Key <key>` or `Authorization: Bearer <key>` normalized to Payload API-key header), verifies `hasMinimumRole(user.roles, 'OWNER')`, returns `{ actorUser, authMethod: 'session' | 'api_key' }`.
    - `authorizeCatalogSessionOwner(req)` — strictly for `POST /api/admin/catalog/batches/[id]/publish`: explicitly strips `authorization` header before calling `payload.auth({ headers })` and verifies `payload-token` session cookie + `hasMinimumRole(user.roles, 'OWNER')`; if request carried an API key or lacks a session cookie, fails closed with `403 SESSION_REQUIRED_FOR_PUBLISH`.
- **Rationale**:
  - Reuses Payload's native salted/indexed API key storage (`users.enable_a_p_i_key`, `users.api_key`, `users.api_key_index`) instead of rolling custom token crypto tables.
  - Enforces a deterministic, un-bypassable boundary between automated draft staging (CLI/MCP/API key allowed) and live storefront publishing (human browser `OWNER` session cookie ONLY).
- **Alternatives Considered**:
  - Separate `ApiKeys` collection: Unnecessary boilerplate for Wave 1; Payload `useAPIKey` already integrates with `payload.auth()` and `overrideAccess: false`.
  - Allowing `--publish` from CLI: Rejected by Clarification #3 (maintains strict Maker-Checker boundary).

---

## D4 — Markdown → Lexical Conversion, HTML Sanitization & Cyrillic Slug Transliteration

- **Decision**:
  - Use `@payloadcms/richtext-lexical` `convertMarkdownToLexical` (already installed at `3.93.0`) initialized against the exact `Products.description` editor config (`Bold`, `Italic`, `Underline`, `OrderedList`, `UnorderedList`, `Link`, `Indent`, `EXPERIMENTAL_Table`, `HeadingFeature(h1-h4)`, `HorizontalRule`).
  - Pre-sanitize input Markdown (`src/lib/catalog/markdownToLexical.ts`): strip `<script>`, `<iframe>`, `<style>`, `<object>`, `<embed>`, and raw HTML tags before Lexical conversion so untrusted spreadsheets cannot inject executable markup.
  - Implement a deterministic Cyrillic-to-Latin transliterator (`src/lib/catalog/slugify.ts`, GOST/URL-safe lowercase ASCII `[a-z0-9-]`) so Russian service names (`Мужская стрижка` → `muzhskaya-strizhka`) generate clean storefront URLs with deterministic `-2`/`-copy-N` collision suffixing.
- **Rationale**: Agents and spreadsheets never have to synthesize brittle Lexical JSON ASTs; zero extra runtime dependencies required.
- **Alternatives Considered**:
  - Storing plain text instead of Lexical: Rejected — breaks `Products.description` existing `richText` schema and storefront rendering.

---

## D5 — Admin UI Mount Points, Clone-as-Draft (`#6157`) & BulkEdit (`#16091`)

- **Decision**:
  - **Custom Admin View (`/admin/catalog-import`)**: Register via `payload.config.ts` `admin.components.views` (Payload 3.x App Router native admin view) + sidebar link in `BeforeDashboard`. Houses: (1) Browser CSV/XLSX Import Wizard, (2) Batch History & Review screen (with human-only "Publish Valid Drafts" & "Rollback" buttons), (3) Vertical Preset Loader (`barbershop`, `beauty-salon`), (4) Schedule Copy / Weekday Template / Holiday Exceptions tool, and (5) Bulk Price/Deposit/Duration Editor.
  - **Clone as Draft (`#6157` workaround)**: Add a custom button component in `Products.admin.components.edit.beforeDocumentControls` calling `POST /api/admin/catalog/products/[id]/clone`, which creates a `_status: 'draft'` copy with unique `-copy-N` slug and all booking fields preserved.
  - **Storefront Readiness Widget («Пусковой кран»)**: Mount inside existing `src/components/BeforeDashboard/index.tsx` calling `GET /api/admin/catalog/readiness` (replaces/enhances template welcome instructions with deterministic 4-blocker launch status + action links).
- **Spike Governance (Gate 1 — `payloadcms/payload#16091` & `Users.useAPIKey` DDL Columns)**:
  - **Timebox**: `<= 45 minutes` during Phase 1 Setup (`T002`) before writing migration SQL.
  - **Quantitative Verification Metrics**:
    1. Confirm exact Drizzle-generated column names & types for `Users` with `useAPIKey: true` and `CatalogImportBatches` via scratch-DB `push` vs `migrate` parity test (`0` schema drift).
    2. Reproduce/check native Payload `3.93.0` List BulkEdit on `Products` (named `meta` tab) to record `#16091` status in `specs/019-catalog-import-ai-agents/research.md`.
  - **Spike Disposal Path**: Any scratch probe script is deleted immediately after recording findings; production code and migration SQL are written cleanly from scratch in the feature branch with zero prototype code retained.

---

## D6 — Wave 2 Architectural Contract & Pre-Implementation Gates (Not Built in Wave 1)

- **Decision**: Keep Wave 2 cleanly decoupled behind the Wave 1 `catalogImportService` spine so Wave 2 adds zero Wave 1 complexity or dependencies:
  - **6-Tool Domain MCP (`POST /api/mcp`)**: Deferred until Wave 1 client import logs are reviewed; gated on verifying `@modelcontextprotocol/sdk >= 1.32.0` transitive resolution + `0 High/Critical` `pnpm audit` + dual kill-switch (`MCP_ENABLED` + `FeatureSettings.mcpEnabled`).
  - **Telegram Staff Bot Multimodal Extraction (`gemma-4-e2b`)**: Deferred to Wave 2; reuses `src/lib/ai/localLlmClient.ts` (`reasoning_effort: 'none'`, 10–25 row chunks) + server `.xlsx` ZIP-bomb guard + `TelegramOutbox` 2-step preview card.
  - **SSRF-Hardened `imageUrl` Media Import**: Deferred to Wave 2; `https:` only, `redirect: 'error'`, DNS pre-resolve + private/CGNAT/ULA/`::ffff:*` blocklist, direct IP connect, `<= 5 MB`, JPEG/PNG/WebP magic bytes, no SVG.
  - **Bilingual Auto-Translation (`US7` / `FR-019-17`)**: Deferred to Wave 2 behind a dedicated ADR enabling Payload DB `localization: { locales: ['ru', 'en'], defaultLocale: 'ru', fallback: true }` + Expand-only `*_locales` migration.

---

## Gate 1 Verification Record (2026-12-12)

- **`Users.auth.useAPIKey: true` Drizzle Columns**: Verified on Payload `3.93.0` + PostgreSQL/PGlite (`enable_a_p_i_key boolean`, `api_key varchar`, `api_key_index varchar` + `users_api_key_index_idx`). Expand-only migration `20261212_000001_019_catalog_import_expand.ts` matches Payload's generated Drizzle schema with zero drift (`npm run generate:types` exited `0`).
- **Browser `.xlsx` Bundle Memory**: To guarantee zero Turbopack OOM on constrained containers while keeping `fflate >= 0.8.4`, the Admin UI uses a lightweight browser-only OOXML parser (`src/components/admin/catalog/browserXlsxParser.ts` built directly on `fflate` + `DOMParser`) while server/test tooling uses `write-excel-file@4.x` (with OOXML `<pane>` + `<dataValidations>` patch via `fflate`) and `read-excel-file@9.x`.
- **BulkEdit (`#16091`) & Clone as Draft (`#6157`)**: Mitigated deterministically in Wave 1 via dedicated `BulkPriceEditor` (routed through `catalogImportService`) and `CloneServiceButton` (`POST /api/admin/catalog/products/[id]/clone`).

