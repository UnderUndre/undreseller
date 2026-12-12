# Regression Suite & Execution Windows: 019 — Catalog Bulk Import (Wave 1)

- **Feature**: `019-catalog-import-ai-agents`
- **Created**: 2026-12-12
- **Standard**: ISO/IEC/IEEE 29119-2/3:2021

---

## 1. Smoke Suite (P0 — `<= 15 minutes`, Staging Deploy Blocker)

**Trigger**: Every PR / staging deployment touching `src/lib/catalog/*`, `src/collections/CatalogImportBatches.ts`, `src/app/api/admin/catalog/*`, `src/cli/catalog.ts`, or `src/components/admin/catalog/*`. Any failure **blocks** deployment.

| TC ID | Focus | Automation Target |
| :--- | :--- | :--- |
| `TC-019-001` | Fresh Expand migration + `push` vs `migrate` schema parity | `tests/int/catalog-migration-parity.int.spec.ts` |
| `TC-019-005` | `N=0` empty plan fail-closed (`400 EMPTY_IMPORT_PLAN`) | `tests/int/catalog-import-api.int.spec.ts` |
| `TC-019-008` | USD price normalization & non-USD `UNSUPPORTED_CURRENCY` rejection | `tests/int/catalog-pure-validators.int.spec.ts` |
| `TC-019-014` | Topological `#temp` reference resolution across 5 collections | `tests/int/catalog-import-service.int.spec.ts` |
| `TC-019-018` | Chunked apply (25/chunk), `_status: 'draft'`, `Resources.active=false`, `overrideAccess: false` | `tests/int/catalog-import-service.int.spec.ts` |
| `TC-019-019` | Idempotent `apply` replay (`0` duplicate rows) | `tests/int/catalog-import-service.int.spec.ts` |
| `TC-019-021` | Human session-cookie-only Batch Publish + `clearSlotCache()` + `AuditEvents` | `tests/int/catalog-import-api.int.spec.ts` |
| `TC-019-022` | Batch rollback exact snapshot restoration | `tests/int/catalog-import-service.int.spec.ts` |
| `TC-019-025` | API key blocked on `/publish` (`403 SESSION_REQUIRED_FOR_PUBLISH`) | `tests/int/catalog-import-api.int.spec.ts` |
| `TC-019-026` | Non-`OWNER` role denial matrix (`401`/`403`) | `tests/int/catalog-security.int.spec.ts` |
| `TC-019-030` | Browser `.xlsx` client-side parsing + chunked JSONL + empty/error UI states | `tests/e2e/catalog-import.e2e.spec.ts` |
| `TC-019-032` | CLI secret-flag rejection (`--api-key` exit `2`) & non-TTY safety barrier | `tests/int/catalog-cli.int.spec.ts` |
| `TC-019-039` | Storefront Readiness Widget («Пусковой кран») 4 blockers | `tests/int/catalog-onboarding.int.spec.ts` |

---

## 2. Sanity Suite (P1 — `<= 45 minutes`, Adjacent Subsystems)

**Trigger**: Merge to release branch / nightly staging verification. Covers all Smoke cases PLUS:

| TC ID | Focus | Adjacent Subsystem Verified |
| :--- | :--- | :--- |
| `TC-019-003` | `CatalogImportBatches` direct REST write-barrier (`403`) | Payload REST API ACL |
| `TC-019-009` | Square preset explicit `minor_cents` scale toggle | Browser Wizard + `priceParser` |
| `TC-019-011` | `Resources.feedTokenVersion` strip + `MembershipPlans` `discount+package` veto | Spec `005` Calendar Feed + Spec `016` Memberships |
| `TC-019-013` | `EXISTING_RESERVATIONS_CONFLICT` warning without cancelling bookings | Spec `002` `SlotReservations` |
| `TC-019-015` | `UNRESOLVED_TEMP_REF` & `CYCLIC_TEMP_REF` rejection | `#temp` Graph |
| `TC-019-016` | Markdown → Lexical `<script>` / `<iframe>` XSS stripping | Payload Lexical Editor |
| `TC-019-020` | Single-flight `pg_advisory_xact_lock` → `409 IMPORT_IN_PROGRESS` | PostgreSQL Concurrency |
| `TC-019-023` | Rollback referential safety (never hard-deletes booked product) | Spec `002`/`003` `SlotReservations` + `Orders` |
| `TC-019-029` | Validated `.xlsx` template XML dropdowns & frozen header | `write-excel-file` |
| `TC-019-031` | OWASP CSV formula injection neutralization | Export Streamer |
| `TC-019-033` | CLI full lifecycle exit codes (`0/4/5`) & pure-JSON `stdout` | `src/cli/catalog.ts` |
| `TC-019-035` | Vertical presets (`barbershop`, `beauty-salon`) into drafts | Onboarding Presets |
| `TC-019-036` | `WeeklyHours` copy, weekday templates & break-range BVA | Spec `002` Availability + `slotCache` |
| `TC-019-037` | Clone Service as Draft (`-copy-N` unique slug workaround `#6157`) | `Products` Collection |
| `TC-019-038` | Bulk Price / Deposit Editor (`#16091`-immune) | `Products` + `catalogImportService` |

---

## 3. Full Regression Suite (P0–P2 — Pre-Release & Branch Promotion)

**Trigger**: Before tagging Wave 1 release or promoting `specs/019-catalog-import-ai-agents` to `main`.
- **Includes**: All Smoke (`13`) + Sanity (`15`) + Remaining Boundary/Retention/Audit cases (`TC-019-002`, `TC-019-004`, `TC-019-006`, `TC-019-007`, `TC-019-010`, `TC-019-012`, `TC-019-017`, `TC-019-024`, `TC-019-027`, `TC-019-028`, `TC-019-034`, `TC-019-040`, `TC-019-042`) + Existing `undreseller` baseline regression (`232+` Vitest int tests + `015` Playwright E2E suites) + Manual UAT sign-off (`UAT-001` .. `UAT-006`) + Exploratory Charters (`EC-01` .. `EC-03`).

---

## 4. Extended / Performance Suite (Pre-Go-Live Capacity Gate)

- `TC-019-041`: 500-row stress import verifying `RSS <= 500 MB`, transient chunk heap `<= 10 MB`, p95/p99 latency targets, and `>= 25 rows / 30 s` chunk throughput on a 500 MB Docker-fenced container.

---

## 5. Defect Report Template (For Staging / QA Execution)

```markdown
### DEF-019-NNN: [Short Title]
- **Severity**: Blocker | Critical | Major | Minor
- **Environment**: [commit SHA, PG16 version, container RAM limit, browser/OS]
- **Related TC / Req**: TC-019-XXX / FR-019-XX
- **Steps to Reproduce**: 1. ... 2. ...
- **Actual Result**: ...
- **Expected Result**: ...
- **Level 1 Evidence**: [raw curl / HTTP response JSON / structured log excerpt / DB query output]
```
