# SpecKit Analyze: 019-catalog-import-ai-agents

**Reviewer**: analyze (Claude self-consistency — re-run after remediation)
**Reviewed at**: 2026-12-12T06:18:00-08:00
**Commit**: `uncommitted-workspace` (no `.git` directory in container)
**Artifacts**: `spec.md`, `plan.md`, `tasks.md`, `data-model.md`, `research.md`, `contracts/catalog-api.md`, `quickstart.md`, `business-plan-waiver.md`, `requirements-audit.md`, `qa/rtm-matrix.md`, `qa/test-cases.md`

---

## Findings

*(No open findings across Passes A–M. All 17 findings from the initial analysis pass — `G1` [CRITICAL], `D1`/`F1`/`I1` [HIGH], `C1`/`C2`/`C3`/`E1`/`G2`/`J1`/`M1` [MEDIUM], and `B1`/`B2`/`D2`/`F2`/`F4`/`F5` [LOW] — have been verified resolved.)*

| ID | Category | Severity | Location(s) | Summary | Recommendation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| — | — | — | — | **0 open findings** | Ready for external `/speckit.review` (≥2 distinct AI providers) |

### Remediation Verification Summary (Closed Since Prior Run)
- **`G1` [CRITICAL] — Closed**: `T028 [DOC]` now touches only `.claude/skills/undreseller-catalog/SKILL.md`; `T027 [BE]` owns `tests/int/catalog-cli.int.spec.ts` (including the `<= 900` token assertion) strictly after `T028` (`T026 → T028`, `T028 → T027`). Zero parallel cross-agent file conflicts across all 42 tasks.
- **`D1` [HIGH] — Closed**: `plan.md §2` now accurately audits `.specify/memory/constitution.md` v1.10.1 Principles **I–XV** (including VII-B, X, XI, XII, XIII, XIV–XV) with explicit N/A notes for app-repo CLI-only principles (I–IV).
- **`F1` [HIGH] — Closed**: Multi-chunk browser staging (`X-Idempotency-Key`, `X-Chunk-Index`, `X-Chunk-Final: false|true`, `202 { status: 'staging' }` → `200 { status: 'planned' | 'validation_failed' }`) is consistently specified across `spec.md`, `contracts/catalog-api.md`, `data-model.md`, `plan.md`, `tasks.md` (`T013`, `T015`, `T018`, `T020`, `T022`), and `qa/test-cases.md` (`STM-01`).
- **`I1` [HIGH] — Closed**: All Wave 1 dependencies use pinned caret ranges (`zod@^3.24.0`, `csv-parse@^7.0.2`, `read-excel-file@^9.3.20`, `write-excel-file@^4.0.0`, `@onparallel/write-excel-file-data-validation@^1.0.0` with zero-dep OOXML `<dataValidations>` fallback) and `fflate: ^0.8.4` is pinned in both `package.json#overrides` and `package.json#pnpm.overrides` across `plan.md §4` and `T001`.
- **`C1`–`C3`, `E1`, `G2`, `J1`, `M1` [MEDIUM] — Closed**: Agent Dispatch Plan references verified repo paths only; `GET /api/admin/catalog/batches` paginated history endpoint added across `spec.md`/`contracts/catalog-api.md`/`plan.md`/`T014`/`T019`/`T020`/`T023`; Phase 5 tab mounting serialized (`T022 + T034 → T035`); `NFR-019-08` stripped-env test added to `T020` & `rtm-matrix.md`; `[BE]` task count corrected `21 → 22` (total = `42` exact); `SET LOCAL lock_timeout = '5s'` + non-transactional `CONCURRENTLY` note added to `data-model.md §4` & `T005`; structured JSON telemetry emission explicitly tasked in `T014`/`T015`.
- **`B1`, `B2`, `D2`, `F2`, `F4`, `F5` [LOW] — Closed**: Unquantified `"secure"` replaced; `actorId` locked to `text`; `INVALID_BATCH_STATE` harmonized to HTTP `422` across `/apply`, `/publish`, `/rollback`, and `TC-019-004`/`STM-01`; `NFR-019-05` links `UAT-002`; `STM-01` header cites `FR-019-02` & `FR-019-05`; Gate 1 `#16091` spike path unified to `research.md`; `spec.md` status updated.

---

## Coverage Summary

### Wave 1 In-Scope Requirements (`23 / 23` = **100% task coverage**, **100% RTM TC coverage**)

| Requirement Key | Wave | Has Task? | Task IDs | RTM TC Coverage | Notes |
| :--- | :---: | :---: | :--- | :--- | :--- |
| `FR-019-01` (`single-domain-spine-and-batches`) | W1 | Yes | `T005`, `T006`, `T013`, `T014` | `TC-019-001..004`, `UAT-001`, `EC-01` | Risk 20; `STM-01` covered |
| `FR-019-02` (`canonical-plan-bounds-and-validation`) | W1 | Yes | `T004`, `T007`, `T010`, `T011`, `T013` | `TC-019-005..013`, `UAT-001/005`, `EC-02` | Risk 20; `DT-02` + `STM-01` covered |
| `FR-019-03` (`temp-ref-resolution-and-markdown-lexical`) | W1 | Yes | `T007`, `T008`, `T009`, `T011` | `TC-019-014..017` | Full pure + integration coverage |
| `FR-019-04` (`chunked-draft-apply-publish-rollback-audit`) | W1 | Yes | `T014`, `T015`, `T019`, `T037` | `TC-019-018..024`, `UAT-001/004`, `EC-01/03` | Risk 25; `DT-01` + `STM-01` covered |
| `FR-019-05` (`owner-only-api-apikey-session-publish-ratelimit`) | W1 | Yes | `T003`, `T012`, `T016`, `T018`, `T019`, `T020` | `TC-019-025..028`, `UAT-002`, `EC-03` | Risk 20; `DT-01` + `STM-01` covered |
| `FR-019-06` (`browser-wizard-xlsx-template-csv-safety`) | W1 | Yes | `T016`, `T017`, `T021`, `T022`, `T024` | `TC-019-029..031`, `UAT-001` | Multi-chunk staging & pinned deps aligned |
| `FR-019-07` (`agent-cli-and-compact-skill`) | W1 | Yes | `T025`, `T026`, `T027`, `T028` | `TC-019-032..034`, `UAT-002` | Serialized `T028 → T027` (0 file conflict) |
| `FR-019-08` (`vertical-json-presets`) | W1 | Yes | `T029`, `T033`, `T034` | `TC-019-035`, `UAT-003` | Tab wiring serialized via `T035` |
| `FR-019-09` (`schedule-cloning-templates-holidays`) | W1 | Yes | `T030`, `T033`, `T034` | `TC-019-013`, `TC-019-036`, `UAT-005` | Tab wiring serialized via `T035` |
| `FR-019-10` (`clone-service-as-draft`) | W1 | Yes | `T031`, `T033`, `T035` | `TC-019-037`, `UAT-003` | Clean |
| `FR-019-11` (`bulk-price-deposit-duration-editor`) | W1 | Yes | `T002`, `T033`, `T035` | `TC-019-038`, `UAT-006` | `#16091` spike + isolated Bulk Editor |
| `FR-019-12` (`storefront-readiness-widget`) | W1 | Yes | `T032`, `T033`, `T036` | `TC-019-039`, `UAT-003` | Clean |
| `FR-019-18` (`domain-and-security-isolation`) | W1 | Yes | `T012`, `T014`, `T039` | `TC-019-023`, `TC-019-026`, `TC-019-040` | Clean |
| `NFR-019-01` (`memory-fencing-500mb`) | W1 | Yes | `T015`, `T021`, `T040` | `TC-019-041`, `UAT-001`, `EC-02` | Risk 20 |
| `NFR-019-02` (`latency-quantiles-and-throughput`) | W1 | Yes | `T040` | `TC-019-041` | Clean |
| `NFR-019-03` (`agent-context-token-budget`) | W1 | Yes | `T027`, `T028` | `TC-019-034` | Clean |
| `NFR-019-04` (`supply-chain-and-cve-gate`) | W1 | Yes | `T001`, `T042` | `TC-019-042` | Pinned ranges + dual overrides |
| `NFR-019-05` (`idempotency-and-single-flight`) | W1 | Yes | `T005`, `T014`, `T015` | `TC-019-019..020`, `UAT-002`, `EC-01` | Risk 20; `STM-01` + UAT + EC covered |
| `NFR-019-06` (`log-hygiene-zero-pii-secrets`) | W1 | Yes | `T014`, `T015`, `T039` | `TC-019-040` | Structured telemetry + zero PII/secret assertions |
| `NFR-019-07` (`expand-only-ddl-and-parity`) | W1 | Yes | `T005`, `T006` | `TC-019-001..002` | `lock_timeout` + `CONCURRENTLY` note + guarded `down()` |
| `NFR-019-08` (`graceful-degradation`) | W1 | Yes | `T020`, `T042` | `TC-019-042` | Dedicated stripped-env test in `T020` |
| `NFR-019-09` (`a11y-bilingual-ui-states`) | W1 | Yes | `T022`, `T036`, `T038` | `TC-019-030`, `TC-019-039` | Clean |
| `NFR-019-10` (`regression-and-test-coverage`) | W1 | Yes | `T041`, `T042` | `TC-019-042` | Clean |

### Wave 2 Deferred Requirements (`5 / 5` explicitly deferred per Clarifications #1–#2 & `business-plan-waiver.md`)
- `FR-019-13` (Stateless Streamable HTTP MCP), `FR-019-14` (6 Domain MCP Tools), `FR-019-15` (Telegram Multimodal `gemma-4-e2b`), `FR-019-16` (SSRF `imageUrl`), `FR-019-17` (Bilingual Auto-Translation): Deferred to Wave 2 with preserved contracts in `contracts/catalog-api.md §4` and planned test IDs `TC-019-W2-001..021` in `qa/rtm-matrix.md`.

---

## Constitution Alignment Issues

None. All applicable Principles **V–XV** of `.specify/memory/constitution.md` v1.10.1 pass (`I–IV` N/A for app repo per v1.10.1 adaptation; `VII-B` governed by `business-plan-waiver.md`; `X` Expand/Contract + lock-timeout verified; `XI` Gate 1 spike timebox/metrics/disposal verified; `XII` 100% Wave 1 RTM coverage & `0` unverifiable completed tasks under §XII.4).

---

## Commercial / Business Plan Alignment

- **Plan files loaded**: none (`docs/**/*business-plan*.md` absent; governed by `specs/019-catalog-import-ai-agents/business-plan-waiver.md`).
- **Focus/hard laws checked**: Launch Valve Rule (Wave 1 deterministic onboarding first; Wave 2 MCP/Telegram/SSRF/Localization gated on Wave 1 client import files/logs; OAuth 2.1 DCR deferred; vendor benchmarks tagged `[HEURISTIC]` `[UNRELIABLE: LEVEL 3]`).
- **Findings**: none (Pass H waived via `business-plan-waiver.md`; Wave 1 plan/tasks fully aligned with waiver constraints).

---

## Unmapped Tasks

None (`0` unmapped tasks across `T001`–`T042`).

---

## Metrics

- **Total Requirements**: 28 (`23` Wave 1 in-scope + `5` Wave 2 explicitly deferred)
- **Total Tasks**: 42 (`T001`–`T042`, Wave 1 MVP; `[SETUP]=4`, `[DB]=3`, `[BE]=22`, `[FE]=7`, `[E2E]=1`, `[SEC]=1`, `[PERF]=1`, `[OPS]=1`, `[DOC]=2`)
- **Coverage % (Wave 1 requirements with ≥1 task)**: `100%` (`23 / 23`)
- **Coverage % (Wave 1 requirements with ≥1 RTM TC)**: `100%` (`23 / 23`)
- **Ambiguity count**: `0`
- **Duplication count**: `0`
- **CRITICAL count**: `0`
- **HIGH count**: `0`
- **MEDIUM count**: `0`
- **LOW count**: `0`

---

## VERDICT

```yaml
verdict: PASS
reviewer: analyze
reviewed_at: 2026-12-12T06:18:00-08:00
commit: uncommitted-workspace
critical_count: 0
high_count: 0
medium_count: 0
low_count: 0
```
