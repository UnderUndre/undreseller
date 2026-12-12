# Formal Test Case Specifications (ISO/IEC/IEEE 29119-3/4): 019 — Catalog Bulk Import (Wave 1 MVP)

- **Feature**: `019-catalog-import-ai-agents`
- **Standard**: ISO/IEC/IEEE 29119-3:2021 (documentation) & 29119-4:2021 (techniques: BVA, EP, Decision Table, State Transition, Error Guessing, Exploratory Charter)
- **Created**: 2026-12-12
- **Total Wave 1 Cases**: **42** (`TC-019-001` .. `TC-019-042`) + **3** Exploratory Charters (`EC-01` .. `EC-03`)
- **Positive vs Negative/Boundary/Security Mix**: `14` Positive (`33%`) / `28` Negative, Boundary & Security (`67%`) — exceeds `>= 60%` anti-slop floor.

---

## 0. Mandatory Decision Tables & State Transition Matrices (for `Risk >= 20`)

### DT-01: Catalog AuthZ & Publish Decision Table (`FR-019-04`, `FR-019-05`, Risk 20–25)
| Rule | Auth Credential | User Role | Target Endpoint | Expected HTTP | Expected Error / Outcome |
| :--- | :--- | :--- | :--- | :---: | :--- |
| R1 | None | Anonymous | Any `/api/admin/catalog/*` | `401` | `UNAUTHORIZED` |
| R2 | Session cookie | `customer` | Any `/api/admin/catalog/*` | `403` | `FORBIDDEN` |
| R3 | Session cookie | `PERFORMER` | Any `/api/admin/catalog/*` | `403` | `FORBIDDEN` |
| R4 | Session cookie | `OPERATOR` | Any `/api/admin/catalog/*` | `403` | `FORBIDDEN` |
| R5 | `OWNER` API key (`Bearer`/`API-Key`) | `OWNER` | `/plan`, `/apply`, `/rollback`, `/export`, `/schema`, `/readiness`, `/clone` | `200`/`202`/`201` | Allowed (`overrideAccess: false` + `user: actorUser`) |
| R6 | `OWNER` API key (`Bearer`/`API-Key`) | `OWNER` | `POST /batches/[id]/publish` | `403` | `SESSION_REQUIRED_FOR_PUBLISH` |
| R7 | `OWNER` Session cookie + `Authorization` API key | `OWNER` | `POST /batches/[id]/publish` | `200` | Allowed ONLY via `payload-token` cookie (`Authorization` stripped before `payload.auth()`) |
| R8 | `OWNER` Session cookie (no `Authorization`) | `OWNER` | `POST /batches/[id]/publish` | `200` | Valid drafts published (`25`/chunk), `AuditEvents` written |

### DT-02: Price & Deposit Validation Decision Table (`FR-019-02`, Risk 20)
| Rule | `bookable` | `addOn` | `priceInUSD` Input | `paymentMode` | `depositAmount` | `durationMin` | Expected Verdict |
| :--- | :---: | :---: | :--- | :--- | :--- | :---: | :--- |
| R1 | `true` | `false` | `"$45.00"` | `DEPOSIT` | `"15,50"` | `45` | **VALID** (`priceInUSD=45`, `depositAmount=15.5`) |
| R2 | `true` | `false` | `"45 USD"` | `DEPOSIT` | `45` | `5` | **VALID** (exact boundary `deposit === price`, `durationMin === 5`) |
| R3 | `true` | `false` | `45` | `DEPOSIT` | `45.01` | `30` | **FAIL** `DEPOSIT_EXCEEDS_PRICE` |
| R4 | `true` | `false` | `45` | `DEPOSIT` | `0` | `30` | **FAIL** `DEPOSIT_INVALID` |
| R5 | `true` | `true` | `0` | `DEPOSIT` | `0` | `0` | **VALID** (`014` free add-on deposit & duration parity) |
| R6 | `true` | `false` | `45` | `NONE` | `null` | `4` | **FAIL** `DURATION_TOO_SHORT` (`< 5` for primary bookable) |
| R7 | `true` | `false` | `"1500 RUB"` / `"45 €"` / `"200 AED"` | `NONE` | `null` | `30` | **FAIL** `UNSUPPORTED_CURRENCY` |
| R8 | `true` | `false` | `4500` (Square `minor_cents`) | `DEPOSIT` | `1500` | `30` | **VALID** (`priceInUSD=45`, `depositAmount=15`) |

### STM-01: `CatalogImportBatches.status` State Transition Matrix (`FR-019-01`, `FR-019-02`, `FR-019-04`, `FR-019-05`, `NFR-019-05`, Risk 20–25)
| From State | Event / Operation | Guard | To State | Invalid-Transition Behavior |
| :--- | :--- | :--- | :--- | :--- |
| *(none)* \| `staging` | `plan()` (`X-Chunk-Final: false`) | Cumulative `<= 2,000` rows, `<= 5 MB` | `staging` (`202`) | Overflow → `413`; bad chunk index → `400 INVALID_CHUNK_SEQUENCE` |
| *(none)* \| `staging` | `plan()` (valid, final) | `1 <= N <= 2,000`, `<= 5 MB`, `0` errors | `planned` (`200`) | `N=0` → `400`; `N>2,000` → `413` |
| *(none)* \| `staging` | `plan()` (invalid rows, final) | `1 <= N <= 2,000`, `>= 1` row error | `validation_failed` (`200`) | Cannot `apply()` → `422 INVALID_BATCH_STATE` |
| `planned` | `apply(idempotencyKey)` | Single-flight advisory lock free | `applying` | Active lock → `409 IMPORT_IN_PROGRESS` |
| `applying` | All chunks succeed | `processedRows === totalRows` | `applied` | Replay same key → `200 idempotentReplay: true` |
| `applying` | Chunk error after `>=1` row | Partial rollback snapshot saved | `partially_applied` | Cannot `publishBatch()` → `422 INVALID_BATCH_STATE` |
| `applying` | Chunk 1 fails (`0` applied) | No live rows mutated | `failed` | Cannot `rollback()` → `422 INVALID_BATCH_STATE` |
| `applied` | `publishBatch()` | Browser `OWNER` session cookie + lock free | `publishing` → `applied` (`publishedAt` set) | API key → `403`; concurrent lock → `409` |
| `applied` \| `partially_applied` | `rollback()` | Lock free + `rollbackSnapshotJson` present | `rolling_back` → `rolled_back` (`rolledBackAt` set) | Replay on `rolled_back` → `422 INVALID_BATCH_STATE` |

---

## 1. Migration, Schema & Domain Spine (`FR-019-01`, `NFR-019-07`)

### TC-019-001: Expand Migration Fresh-Install & Push/Migrate Schema Parity
- **Traceability**: `FR-019-01`, `NFR-019-07`, `T005`, `T006`
- **Tier**: `[Smoke]` | **Priority**: P0 | **Type**: Functional | **Technique**: Equivalence Partitioning
- **Pre-conditions**: Two clean PostgreSQL 16 scratch databases (`db_migrate`, `db_push`).
- **Test Data**: Migration `20261212_000001_019_catalog_import_expand.ts`.
- **Execution Steps**:
  1. Run full migration chain on `db_migrate` and measure elapsed wall time.
  2. Run Drizzle/Payload `push` on `db_push`.
  3. Diff `information_schema.columns`, `pg_type` enums, and `pg_indexes` between `db_migrate` and `db_push` for `catalog_import_batches`, `users`, and `payload_locked_documents_rels`.
- **Expected Result**: Migration completes in `<= 30 s` (`0` errors); `0` column type, enum label, nullability, or index diffs between `db_migrate` and `db_push`.
- **Post-conditions**: Drop both scratch databases.

### TC-019-002: Guarded `down()` Migration Refuses Non-Empty `catalog_import_batches`
- **Traceability**: `FR-019-01`, `NFR-019-07`, `T005`
- **Tier**: `[Regression]` | **Priority**: P1 | **Type**: Negative | **Technique**: Error Guessing
- **Pre-conditions**: Scratch PG16 DB with `20261212_000001_019_catalog_import_expand` applied and 1 row inserted into `catalog_import_batches` (`idempotency_key = 'guard-test-1'`).
- **Test Data**: `idempotency_key = 'guard-test-1'`, `status = 'planned'`.
- **Execution Steps**:
  1. Invoke `migration.down({ db })`.
  2. Delete the single row from `catalog_import_batches` and invoke `migration.down({ db })` again.
- **Expected Result**: Step 1 throws `REFUSE_NONEMPTY_DOWN_MIGRATION` and leaves table + row intact; Step 2 succeeds and cleanly drops `catalog_import_batches` and new `users` API-key columns.
- **Post-conditions**: Drop scratch DB.

### TC-019-003: `CatalogImportBatches` Write-Barrier Blocks Direct Payload REST Mutations
- **Traceability**: `FR-019-01`, `FR-019-18`, `T006`
- **Tier**: `[Sanity]` | **Priority**: P0 | **Type**: Security / Negative | **Technique**: Error Guessing
- **Pre-conditions**: Authenticated `OWNER` session cookie; existing batch `id = B1`.
- **Test Data**: `POST /api/catalog-import-batches`, `PATCH /api/catalog-import-batches/B1`, `DELETE /api/catalog-import-batches/B1`.
- **Execution Steps**:
  1. Send `POST`, `PATCH`, and `DELETE` directly to Payload's collection REST routes as `OWNER`.
  2. Send `GET /api/catalog-import-batches/B1` as `OWNER` and as `OPERATOR`.
- **Expected Result**: `POST`, `PATCH`, `DELETE` all return `403 Forbidden` (`create/update/delete: () => false`); `GET` returns `200` for `OWNER` and `403` for `OPERATOR`.
- **Post-conditions**: None (no rows mutated).

### TC-019-004: Reject Invalid State Machine Transitions on `CatalogImportBatches`
- **Traceability**: `FR-019-01`, `FR-019-04`, `T014`, `T019`
- **Tier**: `[Regression]` | **Priority**: P0 | **Type**: Negative | **Technique**: State Transition (`STM-01`)
- **Pre-conditions**: Authenticated `OWNER` session cookie; three batches seeded: `B_FAIL` (`status = 'validation_failed'`), `B_PARTIAL` (`status = 'partially_applied'`), `B_ROLLED` (`status = 'rolled_back'`).
- **Test Data**: Batch IDs `B_FAIL`, `B_PARTIAL`, `B_ROLLED`.
- **Execution Steps**:
  1. `POST /api/admin/catalog/batches/B_FAIL/apply` with matching `idempotencyKey`.
  2. `POST /api/admin/catalog/batches/B_PARTIAL/publish`.
  3. `POST /api/admin/catalog/batches/B_ROLLED/rollback`.
- **Expected Result**: Steps 1, 2, and 3 all return `422 INVALID_BATCH_STATE`; zero live catalog writes occur.
- **Post-conditions**: Delete test batches in cleanup hook.

---

## 2. Canonical Contract, 7-Point BVA, Price Parsing & Validation (`FR-019-02`)

### TC-019-005: Batch Cardinality BVA — `N=0` Empty Plan Rejected
- **Traceability**: `FR-019-02`, `T010`, `T018`
- **Tier**: `[Smoke]` | **Priority**: P0 | **Type**: Boundary / Negative | **Technique**: BVA (`MIN-1 = 0`)
- **Pre-conditions**: Authenticated `OWNER` API key.
- **Test Data**: `{ "schemaVersion": 1, "idempotencyKey": "bva-n0-uuid", "sourceType": "cli", "mode": "upsert", "publishMode": "draft", "products": [], "categories": [] }`.
- **Execution Steps**: Send `POST /api/admin/catalog/plan` with payload above.
- **Expected Result**: HTTP `400`, body `{ error: "EMPTY_IMPORT_PLAN" }`; `SELECT COUNT(*) FROM catalog_import_batches WHERE idempotency_key = 'bva-n0-uuid'` equals `0`.
- **Post-conditions**: None.

### TC-019-006: Batch Cardinality BVA — `N=1`, `N=2`, `N=1999`, `N=2000` Accepted; `N=2001` Rejected
- **Traceability**: `FR-019-02`, `T010`, `T018`
- **Tier**: `[Regression]` | **Priority**: P0 | **Type**: Boundary | **Technique**: BVA (7-point: `0, 1, 2, 100, 1999, 2000, 2001`)
- **Pre-conditions**: Authenticated `OWNER` API key.
- **Test Data**: Valid `CatalogImportPlan` payloads containing `1`, `2`, `100`, `1,999`, `2,000`, and `2,001` category items (`slug: "cat-<i>"`).
- **Execution Steps**: Submit each payload to `POST /api/admin/catalog/plan` with distinct `idempotencyKey` values.
- **Expected Result**: `N ∈ {1, 2, 100, 1999, 2000}` return HTTP `200` with `status: "planned"` and `totalRows === N`; `N = 2001` returns HTTP `413` with `{ error: "BATCH_LIMIT_EXCEEDED" }` before staging.
- **Post-conditions**: Clean up staged batches.

### TC-019-007: Payload Byte Size BVA — `5 MB` vs `5 MB + 1 byte`
- **Traceability**: `FR-019-02`, `NFR-019-01`, `T018`
- **Tier**: `[Regression]` | **Priority**: P0 | **Type**: Boundary / Negative | **Technique**: BVA (`MAX = 5,242,880`, `MAX+1 = 5,242,881`)
- **Pre-conditions**: Authenticated `OWNER` API key.
- **Test Data**: Two JSONL bodies sized exactly `5,242,880` bytes (valid) and `5,242,881` bytes (oversized).
- **Execution Steps**: `POST /api/admin/catalog/plan` with `Content-Type: application/x-ndjson` for both payloads.
- **Expected Result**: `5,242,880`-byte body succeeds (`200`); `5,242,881`-byte body is aborted during streaming and returns HTTP `413 BATCH_LIMIT_EXCEEDED`.
- **Post-conditions**: Clean up valid test batch.

### TC-019-008: USD Price Normalization & Non-USD Currency Rejection (`DT-02`)
- **Traceability**: `FR-019-02`, `T007`, `T011`
- **Tier**: `[Smoke]` | **Priority**: P0 | **Type**: Negative / Boundary | **Technique**: Decision Table (`DT-02`)
- **Pre-conditions**: Authenticated `OWNER` API key.
- **Test Data**:
  - Valid strings: `"$45.00"`, `"45,50"`, `"45 USD"`, `"1 200.50"`, `0`.
  - Invalid strings: `"1500 RUB"`, `"45 €"`, `"200 AED"`, `"30 GBP"`, `"₽990"`, `"-10"`, `"NaN"`.
- **Execution Steps**: Submit valid batch and invalid batch to `POST /api/admin/catalog/plan`.
- **Expected Result**: Valid strings normalize to `45`, `45.5`, `45`, `1200.5`, `0` (`status: "planned"`); every non-USD entry fails closed (`status: "validation_failed"`) with `code: "UNSUPPORTED_CURRENCY"` and negative/NaN entries fail with `code: "INVALID_PRICE"`.
- **Post-conditions**: Clean up batches.

### TC-019-009: Square Preset Minor-Cents Scale Conversion (`DT-02 R8`)
- **Traceability**: `FR-019-02`, `FR-019-06`, `T007`, `T021`
- **Tier**: `[Sanity]` | **Priority**: P1 | **Type**: Functional | **Technique**: Decision Table (`DT-02`)
- **Pre-conditions**: Authenticated `OWNER` on `/admin/catalog-import`.
- **Test Data**: Square CSV row with `Item Name = "Beard Trim"`, `Price = "4500"`, `Deposit = "1500"`, `Duration = "30"`.
- **Execution Steps**:
  1. Select preset `Square`. Attempt to click "Run Dry-Run" before explicitly choosing scale toggle (`Major USD` vs `Minor Cents`).
  2. Select `Minor Cents (divide by 100)` and run dry-run.
- **Expected Result**: Step 1 keeps submit button disabled with visible validation prompt requiring scale selection; Step 2 sends `X-Price-Scale: minor_cents` and dry-run plans `priceInUSD = 45`, `depositAmount = 15`.
- **Post-conditions**: Clean up batch.

### TC-019-010: Product Booking Field BVA (`durationMin`, `depositAmount`, `cancellationCutoffHours`, `014` Free Add-On Parity)
- **Traceability**: `FR-019-02`, `T010`, `T011`
- **Tier**: `[Regression]` | **Priority**: P0 | **Type**: Boundary | **Technique**: BVA + Decision Table (`DT-02`)
- **Pre-conditions**: Authenticated `OWNER` API key.
- **Test Data**:
  - Primary bookable `durationMin`: `4` (FAIL `DURATION_TOO_SHORT`), `5` (PASS), `6` (PASS).
  - Add-on (`addOn: true`) `durationMin`: `-1` (FAIL), `0` (PASS), `1` (PASS).
  - `DEPOSIT` (`priceInUSD: 50`): `depositAmount = 0` (FAIL `DEPOSIT_INVALID`), `0.01` (PASS), `50` (PASS), `50.01` (FAIL `DEPOSIT_EXCEEDS_PRICE`).
  - Free add-on (`addOn: true`, `priceInUSD: 0`, `paymentMode: 'DEPOSIT'`, `depositAmount: 0`): PASS (`014` parity).
  - `cancellationCutoffHours`: `-1` (FAIL), `0` (PASS), `168` (PASS), `169` (FAIL `CUTOFF_OUT_OF_RANGE`).
- **Execution Steps**: Submit each boundary vector to `POST /api/admin/catalog/plan`.
- **Expected Result**: Exact pass/fail verdicts and error codes match test data table; zero live rows written.
- **Post-conditions**: Clean up batches.

### TC-019-011: Strip/Reject `Resources.feedTokenVersion` & Enforce `MembershipPlans` `discount+package` Veto
- **Traceability**: `FR-019-02`, `FR-019-18`, `T010`, `T011`
- **Tier**: `[Sanity]` | **Priority**: P0 | **Type**: Security / Negative | **Technique**: Error Guessing
- **Pre-conditions**: Authenticated `OWNER` API key; existing Resource `R1` with `feedTokenVersion = 3`.
- **Test Data**:
  - Resource item `{ "id": R1, "name": "Master A", "feedTokenVersion": 99 }`.
  - MembershipPlan item `{ "title": "Abuse Pack", "kind": "discount", "grantSource": "package", "active": true }`.
- **Execution Steps**: Submit plan containing both items to `POST /api/admin/catalog/plan`.
- **Expected Result**: `status: "validation_failed"` returning `FORBIDDEN_FIELD_FEED_TOKEN_VERSION` on the resource row and `DISCOUNT_PACKAGE_INVALID` on the membership plan row; `R1.feedTokenVersion` in DB remains `3`.
- **Post-conditions**: Clean up batch.

### TC-019-012: `Media.alt` Required Fallback & `create_only` vs `upsert` Slug Collision
- **Traceability**: `FR-019-02`, `T010`, `T013`
- **Tier**: `[Regression]` | **Priority**: P1 | **Type**: Functional / Negative | **Technique**: Equivalence Partitioning
- **Pre-conditions**: Existing published product with `slug = "classic-cut"`.
- **Test Data**: Plan with `slug = "classic-cut"` under `mode = "create_only"` and under `mode = "upsert"`, plus media entry with `alt = ""` attached to `"Classic Cut"`.
- **Execution Steps**: Call `POST /api/admin/catalog/plan` for both modes.
- **Expected Result**: `create_only` fails with `DUPLICATE_SLUG`; `upsert` plans `update: 1` preserving untouched `relatedProducts`/`layout`; empty `Media.alt` defaults to `"Classic Cut"` with warning `DEFAULT_ALT_APPLIED`.
- **Post-conditions**: Clean up batches.

### TC-019-013: Schedule Plan Detects Active `SlotReservations` Conflict Without Cancelling Bookings
- **Traceability**: `FR-019-02`, `FR-019-09`, `FR-019-18`, `T013`, `T030`
- **Tier**: `[Sanity]` | **Priority**: P0 | **Type**: Negative / Boundary | **Technique**: Equivalence Partitioning
- **Pre-conditions**: Active Resource `R1` with `CONFIRMED` `SlotReservation` `SR1` on `2027-01-15 10:00–11:00` (Friday, weekday `5`).
- **Test Data**: Plan adding `AvailabilityException { resourceRef: R1, date: "2027-01-15", isClosed: true }` AND shrinking weekday `5` `WeeklyHours` to `12:00–18:00`.
- **Execution Steps**:
  1. Call `POST /api/admin/catalog/plan` and inspect `warnings`.
  2. Apply the batch (`POST /apply`).
  3. Query `slot_reservations` for `SR1`.
- **Expected Result**: Step 1 returns `status: "planned"` with non-blocking warning `EXISTING_RESERVATIONS_CONFLICT { resourceId: R1, count: 1, dates: ["2027-01-15"] }` and **zero customer PII** (no name/phone/email); Step 3 confirms `SR1.status` is STILL `CONFIRMED` (never cancelled).
- **Post-conditions**: Roll back batch; delete `SR1`.

---

## 3. `#temp` Graph, Markdown → Lexical & Transliteration (`FR-019-03`)

### TC-019-014: Topological `#temp` Reference Resolution Across 5 Collections
- **Traceability**: `FR-019-03`, `T008`, `T014`
- **Tier**: `[Smoke]` | **Priority**: P0 | **Type**: Functional | **Technique**: Equivalence Partitioning
- **Pre-conditions**: Clean catalog state; authenticated `OWNER` API key.
- **Test Data**: Plan declaring `#cat-hair`, `#res-alex`, `#prod-fade` referencing `#cat-hair`, `weeklyHours` referencing `#res-alex`, and `availabilityExceptions` referencing `#res-alex` (intentionally ordered out-of-order in JSON input).
- **Execution Steps**: Plan and apply the batch.
- **Expected Result**: Service creates in strict topological order (`categories → resources → products → weekly-hours → availability-exceptions`); `#prod-fade.categories` contains real integer ID of `#cat-hair`; `weekly_hours.resource_id` contains real integer ID of `#res-alex`.
- **Post-conditions**: Roll back batch.

### TC-019-015: Unresolved & Cyclic `#temp` References Rejected in `plan()`
- **Traceability**: `FR-019-03`, `T008`, `T011`
- **Tier**: `[Sanity]` | **Priority**: P0 | **Type**: Negative | **Technique**: Error Guessing
- **Pre-conditions**: Authenticated `OWNER` API key.
- **Test Data**:
  - Case A: Product referencing `categoryRefs: ["#cat-does-not-exist"]`.
  - Case B: Synthetic cyclic ref `#a → #b → #a`.
- **Execution Steps**: Submit Case A and Case B to `POST /api/admin/catalog/plan`.
- **Expected Result**: Case A fails with `UNRESOLVED_TEMP_REF`; Case B fails with `CYCLIC_TEMP_REF`; `0` live rows written.
- **Post-conditions**: Clean up batches.

### TC-019-016: Markdown → Lexical Conversion Strips `<script>` / `<iframe>` XSS Payloads
- **Traceability**: `FR-019-03`, `T009`, `T011`, `T039`
- **Tier**: `[Sanity]` | **Priority**: P0 | **Type**: Security / Negative | **Technique**: Error Guessing (Attack Pattern)
- **Pre-conditions**: Authenticated `OWNER` API key.
- **Test Data**: `descriptionMarkdown = "## Fade\n- **Hot towel**\n<script>alert(1)</script><iframe src=\"https://evil.test\"></iframe>"`.
- **Execution Steps**: Plan, apply, and inspect stored `products.description` Lexical JSON in PostgreSQL.
- **Expected Result**: Stored JSON is valid Payload Lexical root containing `h2` heading `"Fade"` and bold list item `"Hot towel"`, with zero `<script>`, `<iframe>`, or `alert(1)` executable HTML nodes.
- **Post-conditions**: Roll back batch.

### TC-019-017: Cyrillic Title Auto-Transliteration & Collision Suffixing
- **Traceability**: `FR-019-03`, `T007`, `T011`
- **Tier**: `[Regression]` | **Priority**: P2 | **Type**: Functional / Boundary | **Technique**: Equivalence Partitioning
- **Pre-conditions**: Existing product with `slug = "muzhskaya-strizhka"`.
- **Test Data**: Two new products without `slug` column: `title = "Мужская стрижка"` and `title = "Мужская стрижка"`.
- **Execution Steps**: Plan in `upsert` / `create_only` mode.
- **Expected Result**: Deterministic ASCII transliteration produces `muzhskaya-strizhka` (matching existing or suffixing `-2`, `-3` when creating new distinct items) with `SLUG_TRANSLITERATED` warning; regex `^[a-z0-9-]+$` holds for all generated slugs.
- **Post-conditions**: Clean up batch.

---

## 4. Chunked Draft Apply, Single-Flight Concurrency, Session-Only Publish & Rollback (`FR-019-04`, `NFR-019-05`)

### TC-019-018: Chunked Apply (`batchSize = 25`) Forces `_status: 'draft'` & `Resources.active = false` + `overrideAccess: false`
- **Traceability**: `FR-019-04`, `T014`, `T015`
- **Tier**: `[Smoke]` | **Priority**: P0 | **Type**: Functional | **Technique**: State Transition (`STM-01`)
- **Pre-conditions**: Authenticated `OWNER` API key.
- **Test Data**: Valid plan with `60` products (attempting `"_status": "published"`) and `2` new resources (attempting `"active": true`).
- **Execution Steps**:
  1. `POST /api/admin/catalog/plan`, then `POST /api/admin/catalog/batches/[id]/apply`.
  2. Run background job ticks until `status === 'applied'`.
  3. Query `products`, `resources`, and `audit_events` directly in PostgreSQL.
- **Expected Result**: Job processes in 3 chunks (`25 + 25 + 10`), `processedRows` reaches `62`; ALL 60 products have `_status = 'draft'`; BOTH new resources have `active = false`; spy verifies every Local API write passed `{ overrideAccess: false, user: actorUser }`; `audit_events` contains `action = 'catalog.import.applied'` with `createdCount: 62`.
- **Post-conditions**: Roll back batch.

### TC-019-019: Idempotent Apply Replay Yields Zero Duplicate Rows
- **Traceability**: `FR-019-04`, `NFR-019-05`, `T014`, `T015`
- **Tier**: `[Smoke]` | **Priority**: P0 | **Type**: Negative / Concurrency | **Technique**: State Transition + Error Guessing
- **Pre-conditions**: Planned batch `B1` with `idempotencyKey = "idem-key-19"` containing 10 new products.
- **Test Data**: `idempotencyKey = "idem-key-19"`.
- **Execution Steps**:
  1. Fire two simultaneous `POST /api/admin/catalog/batches/B1/apply` requests (`Promise.all`) with `idempotencyKey = "idem-key-19"`.
  2. After `applied`, send a third `POST /apply` with the same key.
- **Expected Result**: Exactly 10 products exist in DB (`0` duplicates); concurrent/subsequent calls return `200 { idempotentReplay: true }` without re-enqueueing mutations.
- **Post-conditions**: Roll back `B1`.

### TC-019-020: Single-Flight Concurrency Lock Returns `409 IMPORT_IN_PROGRESS` for Second Batch
- **Traceability**: `NFR-019-05`, `FR-019-04`, `T014`, `T015`
- **Tier**: `[Sanity]` | **Priority**: P0 | **Type**: Concurrency / Negative | **Technique**: State Transition (`STM-01`)
- **Pre-conditions**: Two valid planned batches `B1` and `B2` with different `idempotencyKey`s; `B1` currently in `status = 'applying'`.
- **Test Data**: `B2` (`status = 'planned'`).
- **Execution Steps**: Call `POST /api/admin/catalog/batches/B2/apply` while `B1` is `applying`.
- **Expected Result**: HTTP `409` with `{ error: "IMPORT_IN_PROGRESS" }`; `B2.status` remains `'planned'`; `B1`'s `rollbackSnapshotJson` is untouched.
- **Post-conditions**: Complete/clean up `B1` and `B2`.

### TC-019-021: Human Session-Cookie-Only Batch Publish Publishes Drafts, Activates Resources & Clears `slotCache`
- **Traceability**: `FR-019-04`, `FR-019-05`, `T014`, `T019`
- **Tier**: `[Smoke]` | **Priority**: P0 | **Type**: Functional | **Technique**: Decision Table (`DT-01 R8`)
- **Pre-conditions**: Applied batch `B1` with 3 draft bookable products (`priceInUSD: 50`, `durationMin: 30`), 1 inactive resource `R_NEW`, and `WeeklyHours` Mon–Sun `09:00–18:00`; `slotCache` primed with stale empty response for a future weekday.
- **Test Data**: `POST /api/admin/catalog/batches/B1/publish` with `{ "activateNewResources": true }` using `OWNER` browser `payload-token` cookie ONLY.
- **Execution Steps**:
  1. Call `/publish` with `OWNER` session cookie.
  2. Immediately call `GET /api/availability?service=<prodId>&date=<future-weekday>` (within 1s — well inside 20s cache TTL).
  3. Inspect `audit_events` and `catalog_import_batches`.
- **Expected Result**: HTTP `200 { publishedProducts: 3, activatedResources: 1, skippedInvalid: [] }`; `B1.publishedAt` set; `GET /api/availability` immediately returns open slots (proving `clearSlotCache()`); `audit_events` logs `catalog.batch.published`.
- **Post-conditions**: Roll back `B1`.

### TC-019-022: Batch Rollback Restores Exact Pre-Mutation Values on Updated Products
- **Traceability**: `FR-019-04`, `T014`, `T019`
- **Tier**: `[Smoke]` | **Priority**: P0 | **Type**: Functional | **Technique**: State Transition (`STM-01`)
- **Pre-conditions**: Existing product `P1` (`priceInUSD = 40`, `durationMin = 30`); batch `B1` applied updating `P1` to `priceInUSD = 65`, `durationMin = 45`.
- **Test Data**: `POST /api/admin/catalog/batches/B1/rollback`.
- **Execution Steps**: Invoke rollback, then read `P1` and `B1` and `audit_events` from DB.
- **Expected Result**: HTTP `200 { status: "rolled_back", restoredCount: 1 }`; `P1` has exact prior values `priceInUSD = 40`, `durationMin = 30`; `B1.status = 'rolled_back'`, `B1.rolledBackAt` set; `audit_events` logs `catalog.import.rolled_back`.
- **Post-conditions**: Clean up `B1` and `P1`.

### TC-019-023: Rollback Referential Safety — Never Hard-Deletes Booking-Referenced Product
- **Traceability**: `FR-019-04`, `FR-019-18`, `T014`, `T019`
- **Tier**: `[Sanity]` | **Priority**: P0 | **Type**: Negative / Integrity | **Technique**: Error Guessing
- **Pre-conditions**: Batch `B1` created products `P_REF` and `P_FREE`; both published; `SlotReservation` `SR1` references `P_REF`; `P_FREE` has 0 reservations/orders.
- **Test Data**: `POST /api/admin/catalog/batches/B1/rollback`.
- **Execution Steps**: Invoke rollback and inspect `products` and response JSON.
- **Expected Result**: HTTP `200` with `deletedCount: 1` (`P_FREE` deleted), `P_REF` STILL EXISTS in DB with `_status = 'draft'` (unpublished, NOT hard-deleted), and `partialRollbackWarnings` contains `{ collection: "products", id: P_REF, reason: "REFERENCED_BY_RESERVATION_OR_ORDER" }`.
- **Post-conditions**: Delete `SR1`, `P_REF`, `B1`.

### TC-019-024: Nightly `gdprPurge` Nulls `staged_plan_json` After 90 Days (BVA ±1 Day)
- **Traceability**: `FR-019-01`, `FR-019-04`, `T037`
- **Tier**: `[Regression]` | **Priority**: P1 | **Type**: Boundary | **Technique**: BVA (`89d`, `90d`, `91d`)
- **Pre-conditions**: Two terminal `applied` batches in DB: `B_89` (`updated_at = now() - 89 days`), `B_91` (`updated_at = now() - 91 days`), both with non-null `staged_plan_json` and `plan_summary_json`.
- **Test Data**: `B_89`, `B_91`.
- **Execution Steps**: Run `runGdprPurge(payload)`.
- **Expected Result**: `B_89.staged_plan_json` remains non-null; `B_91.staged_plan_json` becomes `NULL` while `B_91.plan_summary_json` and `audit_events` remain intact.
- **Post-conditions**: Delete `B_89`, `B_91`.

---

## 5. AuthZ, Session-Only Publish & Rate Limits (`FR-019-05`)

### TC-019-025: API Key Blocked on `/publish` (`403 SESSION_REQUIRED_FOR_PUBLISH`) (`DT-01 R6`)
- **Traceability**: `FR-019-05`, `FR-019-04`, `T012`, `T019`, `T020`
- **Tier**: `[Smoke]` | **Priority**: P0 | **Type**: Security / Negative | **Technique**: Decision Table (`DT-01`)
- **Pre-conditions**: Applied batch `B1`; valid `OWNER` API key `K_OWNER`.
- **Test Data**:
  - Request 1: `Authorization: Bearer <K_OWNER>` (no cookie).
  - Request 2: `Authorization: users API-Key <K_OWNER>` (no cookie).
- **Execution Steps**: Send both requests to `POST /api/admin/catalog/batches/B1/publish`.
- **Expected Result**: Both return HTTP `403` with `{ error: "SESSION_REQUIRED_FOR_PUBLISH" }`; all products in `B1` remain `_status = 'draft'`.
- **Post-conditions**: Clean up `B1`.

### TC-019-026: Role Hierarchy Denial Matrix (`anonymous`, `customer`, `PERFORMER`, `OPERATOR`) (`DT-01 R1–R4`)
- **Traceability**: `FR-019-05`, `FR-019-18`, `T012`, `T020`, `T039`
- **Tier**: `[Smoke]` | **Priority**: P0 | **Type**: Security / Negative | **Technique**: Decision Table (`DT-01`)
- **Pre-conditions**: Seeded users for `customer`, `PERFORMER`, `OPERATOR`, and `OWNER`.
- **Test Data**: All `/api/admin/catalog/*` routes (`schema`, `readiness`, `export`, `template.xlsx`, `plan`, `apply`, `publish`, `rollback`, `clone`).
- **Execution Steps**: Call every route as anonymous, `customer`, `PERFORMER`, and `OPERATOR`. Attempt to set `enableAPIKey: true` on `OPERATOR` user via `PATCH /api/users/[opId]` as `OPERATOR`.
- **Expected Result**: Anonymous receives `401`; `customer`, `PERFORMER`, `OPERATOR` receive `403` on every route; non-`OWNER` cannot enable/read `enableAPIKey`/`apiKey` (`adminOnlyFieldAccess`).
- **Post-conditions**: Delete test users.

### TC-019-027: Rate Limit Enforcement (`10 / 60s` Mutating, `30 / 60s` Reads, Null-IP Fail-Closed)
- **Traceability**: `FR-019-05`, `T012`, `T020`, `T039`
- **Tier**: `[Regression]` | **Priority**: P1 | **Type**: Boundary / Security | **Technique**: BVA (`10`, `11`, `30`, `31`)
- **Pre-conditions**: Authenticated `OWNER` API key; isolated `x-forwarded-for: 203.0.113.55`.
- **Test Data**: 11 rapid requests to `POST /api/admin/catalog/plan` and 31 rapid requests to `GET /api/admin/catalog/schema`; plus 1 request with `NODE_ENV=production` and no IP headers.
- **Execution Steps**: Execute bursts inside a 60s window.
- **Expected Result**: Request #11 to `/plan` and Request #31 to `/schema` return HTTP `429` with numeric `Retry-After` header `> 0`; null-IP request in production fails closed (`429`).
- **Post-conditions**: Clean up staged batches.

### TC-019-028: Partial Batch Failure Recovery & Rollback
- **Traceability**: `FR-019-04`, `T014`, `T015`
- **Tier**: `[Regression]` | **Priority**: P1 | **Type**: Negative / Failure Simulation | **Technique**: State Transition (`STM-01`)
- **Pre-conditions**: Planned batch `B_ERR` of 40 products (2 chunks: `25 + 15`); fault injected on chunk 2 row 28.
- **Test Data**: 40 valid products.
- **Execution Steps**:
  1. Run `apply()` until chunk 2 fails.
  2. Inspect `B_ERR.status` and `B_ERR.processedRows`.
  3. Invoke `POST /api/admin/catalog/batches/B_ERR/rollback`.
- **Expected Result**: Step 2 shows `status = 'partially_applied'`, `processedRows = 27`, `rollbackSnapshotJson` contains all 27 created IDs; Step 3 cleanly unwinds all 27 created products and sets `status = 'rolled_back'`.
- **Post-conditions**: Clean up `B_ERR`.

---

## 6. Browser CSV/XLSX Wizard, Validated `.xlsx` Template & OWASP CSV (`FR-019-06`)

### TC-019-029: Downloadable `.xlsx` Template Structure & Dropdown Data Validations
- **Traceability**: `FR-019-06`, `T017`, `T020`
- **Tier**: `[Sanity]` | **Priority**: P1 | **Type**: Functional | **Technique**: Equivalence Partitioning
- **Pre-conditions**: Authenticated `OWNER`; existing category `slug = "haircuts"`.
- **Test Data**: `GET /api/admin/catalog/template.xlsx`.
- **Execution Steps**: Download binary `.xlsx`, inspect ZIP magic bytes `PK\x03\x04`, parse sheets and worksheet XML data-validation nodes.
- **Expected Result**: HTTP `200`, valid `.xlsx` with frozen header row (`ySplit="1"`), Instructions sheet, and dropdown validation lists containing `NONE,FULL_PREPAYMENT,DEPOSIT`, `true,false`, and `haircuts`.
- **Post-conditions**: None.

### TC-019-030: Browser Wizard Client-Side `.xlsx` Parsing, Chunked JSONL Upload & Explicit UI States
- **Traceability**: `FR-019-06`, `NFR-019-09`, `T021`, `T022`, `T023`, `T024`, `T038`
- **Tier**: `[Smoke]` | **Priority**: P0 | **Type**: UI-UX / Functional | **Technique**: Equivalence Partitioning
- **Pre-conditions**: `OWNER` logged into `/admin/catalog-import` in Playwright; fixture `tests/fixtures/fresha-60rows.xlsx` (58 valid + 2 invalid rows).
- **Test Data**: `fresha-60rows.xlsx`.
- **Execution Steps**:
  1. Verify empty state CTA renders when 0 batches exist.
  2. Drop `fresha-60rows.xlsx`, select `Fresha` preset, verify network tab sends **0 raw `.xlsx` uploads** to server and streams `application/x-ndjson` chunks to `/api/admin/catalog/plan`.
  3. Verify row-indexed ARIA error table highlights the 2 invalid rows; toggle UI locale `ru` ↔ `en` and test keyboard `Tab` focus rings.
- **Expected Result**: Zero raw `.xlsx` payloads hit the server; dry-run table displays exact row indices & field errors; bilingual labels render; keyboard focus visible.
- **Post-conditions**: Clean up test batch.

### TC-019-031: OWASP CSV Formula Injection Neutralization on Export
- **Traceability**: `FR-019-06`, `T008`, `T016`, `T039`
- **Tier**: `[Sanity]` | **Priority**: P0 | **Type**: Security / Negative | **Technique**: Error Guessing (OWASP WSTG-INPV-14)
- **Pre-conditions**: Seeded products titled `=HYPERLINK("http://evil.test","X")`, `+1+1`, `-2+3`, `@SUM(1,1)`, `\t=cmd`, `\r=cmd`.
- **Test Data**: `GET /api/admin/catalog/export?format=csv`.
- **Execution Steps**: Download CSV export and inspect raw cell bytes.
- **Expected Result**: Every cell starting with `=`, `+`, `-`, `@`, `\t`, or `\r` is prefixed with `'` (`'=HYPERLINK(...)`, `'+1+1`, `'-2+3`, `'@SUM(1,1)`, etc.).
- **Post-conditions**: Delete seeded products.

---

## 7. Agent-Friendly CLI & Compact `SKILL.md` (`FR-019-07`, `NFR-019-03`)

### TC-019-032: CLI Secret Hygiene & Non-Interactive Safety Barriers (Exit Code `2` & `3`)
- **Traceability**: `FR-019-07`, `T025`, `T027`
- **Tier**: `[Smoke]` | **Priority**: P0 | **Type**: Security / Negative | **Technique**: Error Guessing
- **Pre-conditions**: Local server running on `http://127.0.0.1:3000`.
- **Test Data**:
  - Cmd 1: `pnpm catalog doctor --api-key secret123`
  - Cmd 2: `UNDRESELLER_API_KEY="" pnpm catalog doctor --json`
  - Cmd 3: `pnpm catalog import --file plan.jsonl --apply --no-input --json` (missing `--yes` & `--idempotency-key`)
- **Execution Steps**: Spawn each CLI command with piped (non-TTY) stdin and capture `exitCode`, `stdout`, `stderr`.
- **Expected Result**: Cmd 1 exits `2` (`API_KEY_FLAG_FORBIDDEN`); Cmd 2 exits `3` (auth error on `stderr`, empty `stdout`); Cmd 3 exits `2` without hanging or sending HTTP requests.
- **Post-conditions**: None.

### TC-019-033: CLI Full Lifecycle Exit Codes (`0`, `4`, `5`) & Pure-JSON `stdout`
- **Traceability**: `FR-019-07`, `T026`, `T027`
- **Tier**: `[Sanity]` | **Priority**: P1 | **Type**: Functional / Negative | **Technique**: Equivalence Partitioning
- **Pre-conditions**: Valid `UNDRESELLER_URL` and `UNDRESELLER_API_KEY` in env.
- **Test Data**: `valid-5rows.jsonl`, `invalid-currency.jsonl`, unreachable port `http://127.0.0.1:59999`.
- **Execution Steps**:
  1. `pnpm catalog import --file invalid-currency.jsonl --dry-run --json`
  2. `pnpm catalog import --file valid-5rows.jsonl --apply --idempotency-key cli-k1 --yes --json`
  3. `pnpm catalog rollback <batchId> --yes --json`
  4. `UNDRESELLER_URL=http://127.0.0.1:59999 pnpm catalog doctor --json`
- **Expected Result**: Step 1 exits `4`; Step 2 exits `0` with `JSON.parse(stdout)` succeeding and `status: "applied"`; Step 3 exits `0` (`status: "rolled_back"`); Step 4 exits `5`; zero progress text leaks into `stdout`.
- **Post-conditions**: None (Step 3 rolled back).

### TC-019-034: `SKILL.md` Context Budget Assertion (`<= 900` Tokens)
- **Traceability**: `FR-019-07`, `NFR-019-03`, `T028`
- **Tier**: `[Regression]` | **Priority**: P1 | **Type**: Boundary | **Technique**: BVA (`<= 900` tokens)
- **Pre-conditions**: File `.claude/skills/undreseller-catalog/SKILL.md` exists.
- **Test Data**: Raw UTF-8 contents of `SKILL.md`.
- **Execution Steps**: Count tokens via deterministic BPE tokenizer and assert required sections (`doctor`, `import`, `rollback`, exit codes `0/2/3/4/5`, `#temp`, `UNDRESELLER_API_KEY`).
- **Expected Result**: Token count `<= 900` AND all required reference strings present.
- **Post-conditions**: None.

---

## 8. Deterministic Onboarding UX (`FR-019-08` .. `FR-019-12`)

### TC-019-035: Vertical Presets (`barbershop`, `beauty-salon`) Apply Strictly as Drafts
- **Traceability**: `FR-019-08`, `T029`, `T033`, `T034`
- **Tier**: `[Sanity]` | **Priority**: P1 | **Type**: Functional | **Technique**: Equivalence Partitioning
- **Pre-conditions**: Fresh instance; `OWNER` authenticated.
- **Test Data**: Presets `barbershop` and `beauty-salon`.
- **Execution Steps**: Run dry-run and apply for `barbershop` via Preset Loader / CLI.
- **Expected Result**: All preset products created with `_status = 'draft'`, sample resource created with `active = false`, `GET /ru/book` shows 0 unpublished preset services until published, and `AuditEvents` records `sourceType = 'preset'`.
- **Post-conditions**: Roll back batch.

### TC-019-036: Schedule Copy (`WeeklyHours`), Weekday Template & Break Range BVA
- **Traceability**: `FR-019-09`, `T030`, `T033`, `T034`
- **Tier**: `[Sanity]` | **Priority**: P1 | **Type**: Boundary / Functional | **Technique**: BVA (`startMin/endMin/breakStartMin/breakEndMin`)
- **Pre-conditions**: Resource `R_SRC` has Mon–Fri `09:00–18:00` (`540..1080`) with break `13:00–14:00` (`780..840`); Resource `R_DST` has Sat `10:00–14:00`.
- **Test Data**: Copy `R_SRC → R_DST`; also negative test with break `17:30–18:30` (`1050..1110`, outside `endMin = 1080`).
- **Execution Steps**:
  1. Dry-run copy `R_SRC → R_DST`, apply, verify `R_DST` rows & `clearSlotCache()`, then rollback `R_DST` back to Sat `10:00–14:00`.
  2. Submit invalid break outside hours.
- **Expected Result**: Step 1 copies 5 exact rows and rollback restores original Sat row; Step 2 fails with `BREAK_OUTSIDE_HOURS`.
- **Post-conditions**: Clean up resources & batches.

### TC-019-037: Clone Service as Draft Unique Slug Collision Chain (`#6157`)
- **Traceability**: `FR-019-10`, `T031`, `T033`, `T035`
- **Tier**: `[Sanity]` | **Priority**: P1 | **Type**: Functional / Boundary | **Technique**: Equivalence Partitioning
- **Pre-conditions**: Published bookable product `P1` (`slug = "classic-haircut"`, `durationMin = 45`, `paymentMode = "DEPOSIT"`, `depositAmount = 15`, `priceInUSD = 45`).
- **Test Data**: Two sequential calls to `POST /api/admin/catalog/products/P1/clone`.
- **Execution Steps**: Trigger Clone twice as `OWNER`.
- **Expected Result**: First clone returns `201` with `slug = "classic-haircut-copy-1"`, `_status = 'draft'`, exact copied booking fields; second clone returns `201` with `slug = "classic-haircut-copy-2"`, `_status = 'draft'`; `AuditEvents` logs two `catalog.product.cloned` rows.
- **Post-conditions**: Delete cloned drafts & `P1`.

### TC-019-038: Bulk Price / Deposit Editor Rejects Invalid Deposit Bounds & Bypasses `#16091`
- **Traceability**: `FR-019-11`, `T033`, `T035`
- **Tier**: `[Sanity]` | **Priority**: P1 | **Type**: Negative / Functional | **Technique**: Equivalence Partitioning
- **Pre-conditions**: Two bookable products: `P1` (`priceInUSD = 50`), `P2` (`priceInUSD = 15`).
- **Test Data**: Bulk edit setting `paymentMode = "DEPOSIT"`, `depositAmount = 20` on `[P1, P2]`; then valid bulk edit `+10%` `priceInUSD` on `[P1, P2]`.
- **Execution Steps**: Submit invalid bulk edit, then valid bulk edit via Bulk Price Editor.
- **Expected Result**: First edit fails dry-run on `P2` with `DEPOSIT_EXCEEDS_PRICE` (`20 > 15`) and writes 0 rows; second edit stages draft prices `55` and `16.5` through `catalogImportService` with rollback snapshot (even though `Products` has named `meta` tab).
- **Post-conditions**: Roll back batch; delete `P1`, `P2`.

### TC-019-039: Storefront Readiness Widget («Пусковой кран») Detects All 4 Launch Blockers
- **Traceability**: `FR-019-12`, `NFR-019-09`, `T032`, `T033`, `T036`, `T038`
- **Tier**: `[Smoke]` | **Priority**: P0 | **Type**: Functional / UI-UX | **Technique**: Decision Table (4 independent boolean blockers)
- **Pre-conditions**: Fresh instance (`ShopSettings.timeZone = "UTC"`, 0 published bookable products, 0 active resources with `WeeklyHours`).
- **Test Data**: Sequential fixes: (1) set `timeZone = "Asia/Yerevan"`, (2) publish 1 bookable product, (3) activate 1 resource + add `WeeklyHours`, (4) test bad deposit state vs valid deposit.
- **Execution Steps**: Call `GET /api/admin/catalog/readiness` and inspect `BeforeDashboard` widget after each step.
- **Expected Result**: Starts with `ready: false` and failing flags with remediation links; flips to `ready: true` with green status and `/book` CTA only when all 4 checks pass.
- **Post-conditions**: Restore test settings.

---

## 9. Security Isolation, Performance & Supply-Chain Gate (`FR-019-18`, `NFR-019-01..10`)

### TC-019-040: Log Hygiene & Zero Secret / PII Leakage Scan
- **Traceability**: `FR-019-18`, `NFR-019-06`, `T039`
- **Tier**: `[Regression]` | **Priority**: P0 | **Type**: Security / Negative | **Technique**: Error Guessing
- **Pre-conditions**: Log interceptor active; seeded booking with customer PII (`email: "secret.client@example.com"`, `phone: "+15550199999"`) overlapping an imported schedule; `OWNER` API key `"sk_live_test_secret_999"`.
- **Test Data**: Run `plan`, `apply`, `publishBatch`, and `rollback`.
- **Execution Steps**: Capture all stdout/stderr structured logs and query all newly inserted `audit_events` rows.
- **Expected Result**: Regex scan finds `0` occurrences of `"sk_live_test_secret_999"`, `PAYLOAD_SECRET`, `Authorization`, `"secret.client@example.com"`, or `"+15550199999"`.
- **Post-conditions**: Clean up test records.

### TC-019-041: 500-Row Memory Fence (`<= 500 MB` RSS) & Latency Quantile Benchmark
- **Traceability**: `NFR-019-01`, `NFR-019-02`, `T040`
- **Tier**: `[Extended]` | **Priority**: P0 | **Type**: Performance / Boundary | **Technique**: Stress & Quantile Profiling
- **Pre-conditions**: Single-instance production build (`REPLICA_COUNT=1`) running against PG16.
- **Test Data**: 500-row JSONL catalog plan + 100-request latency loop on `/readiness`, `/schema`, and 50-row `/plan`.
- **Execution Steps**: Execute benchmark script capturing `process.memoryUsage().rss`, per-chunk heap delta, and p95/p99 latencies.
- **Expected Result**: Peak `RSS <= 500 MB`; transient chunk heap delta `<= 10 MB`; `/readiness` & `/schema` `p95 <= 150 ms / p99 <= 400 ms`; 50-row `/plan` `p95 <= 800 ms / p99 <= 2,000 ms`; apply throughput `>= 25 rows / 30 s`.
- **Post-conditions**: Roll back 500-row benchmark batch.

### TC-019-042: Supply-Chain CVE Audit (`0` H/C), Forbidden Deps, Graceful Degradation & Full Regression Gate
- **Traceability**: `NFR-019-04`, `NFR-019-08`, `NFR-019-10`, `T001`, `T042`
- **Tier**: `[Regression]` | **Priority**: P0 | **Type**: Security / Compliance | **Technique**: Dependency & Fault-Injection Audit
- **Pre-conditions**: Complete Wave 1 branch with `LOCAL_LLM_BASE_URL`, `MCP_ENABLED`, and Telegram bot tokens all unset.
- **Test Data**: `package.json`, `pnpm-lock.yaml`, full codebase.
- **Execution Steps**:
  1. Run `pnpm audit --json` and scan `package.json`/`pnpm-lock.yaml` for forbidden packages (`xlsx`, `exceljs`, `@payloadcms/plugin-import-export`, `@brainwebuk/payload-plugin-mcp-oauth`) and pinned floors (`fflate >= 0.8.4`, `csv-parse >= 7.0.2`, `read-excel-file >= 9.3.20`).
  2. Boot app with unset optional env vars and verify `/api/admin/catalog/readiness` returns `200`.
  3. Run `pnpm validate && pnpm lint && pnpm test:int && pnpm build && pnpm generate:types` (0 git diff on `payload-types.ts`).
- **Expected Result**: `0 High / 0 Critical` vulnerabilities; `0` forbidden packages; all 5 verification commands exit `0`.
- **Post-conditions**: Save raw outputs to `specs/019-catalog-import-ai-agents/evidence/`.

---

## 10. Exploratory Testing Charters (Required for `Risk >= 20`)

### EC-01: Concurrent Operator Chaos & Batch State Machine Integrity (`FR-019-01`, `FR-019-04`, `NFR-019-05`)
- **Charter**: Explore `CatalogImportBatches` transitions using two browser tabs + CLI simultaneously firing `apply`, `publish`, and `rollback` while interrupting network connections mid-chunk.
- **Timebox**: 30 minutes | **Focus**: Verify single-flight `409`, zero orphaned locks after crash, and 100% accurate `rollbackSnapshotJson` recovery.

### EC-02: Adversarial Spreadsheet Torture Test (`FR-019-02`, `NFR-019-01`)
- **Charter**: Feed real-world messy Fresha, Square, and YCLIENTS `.xlsx`/`.csv` exports (merged cells, BOM UTF-8, Windows-1251 mojibake, mixed currencies `₽`/`€`/`$`, formulas `=SUM()`, empty trailing rows, 2,000+ rows) into `/admin/catalog-import`.
- **Timebox**: 30 minutes | **Focus**: Confirm zero browser freezes, zero server OOM spikes, clear row-level errors, and zero silent price mis-scaling.

### EC-03: Auth Boundary & Privilege Escalation Hunt (`FR-019-05`, `FR-019-18`)
- **Charter**: Probe `/api/admin/catalog/*` and Payload collection REST endpoints with mixed cookie + Bearer headers, revoked API keys, `OPERATOR`/`PERFORMER` tokens, forged `X-Forwarded-For`, and `feedTokenVersion` payloads.
- **Timebox**: 30 minutes | **Focus**: Confirm zero bypass of session-only `/publish`, zero ACL leaks, and zero secrets in server logs.
