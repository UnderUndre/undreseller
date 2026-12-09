# SpecKit Analyze: 018-referral-loyalty-reviews

**Reviewer**: analyze (zcode, GLM-5.4 — self-consistency run; the same tool patched the artifacts it is analyzing, so this is NOT an independent review)
**Reviewed at**: 2026-12-06T10:49:55+04:00
**Commit**: 08616dd41ec4f306ee303b5760709cba7b1431e9 (working tree DIRTY: all 018 artifacts are uncommitted on top of this commit — analyzed as found on disk; supersedes the previous run of 2026-12-06T10:31 with verdict CRITICAL)
**Artifacts**: spec.md, plan.md, tasks.md, data-model.md, migrations.md, business-plan-waiver.md, qa/preliminary-rtm.md, reviews/zcode.md, reviews/solar.md, reviews/codex.md; `.specify/memory/constitution.md`; `undreplans/docs/projects/undreseller/undreseller-business-plan.md`
**Prerequisites script**: `.specify/scripts/powershell/check-prerequisites.ps1` does not exist in this repo (only `snapshot-stage.ps1`); FEATURE_DIR resolved manually.

## Findings

| ID | Category | Severity | Location(s) | Summary | Recommendation |
| --- | --- | --- | --- | --- | --- |
| R1 | Coverage / RTM (Principle XII) | MEDIUM | qa/preliminary-rtm.md, requirements-audit.md | RTM rows for FR-018-15/16/17 and NFR-018-05/06/07 were appended manually with provisional scores; `requirements-audit.md` (PASS, 2026-11-30) predates the rewrite. | Run `/speckit.requirements-audit`; it owns the RTM. |
| R2 | Supply chain | MEDIUM | plan.md § Dependencies, tasks.md T002 | Licenses of the three new packages (`axe-core`, `passkit-generator`, `google-auth-library`) are stated from memory, to be re-verified at install; exact versions are not yet pinned. | T002 pins exact versions and fails on copyleft — acceptable before implementation, must not be skipped. |
| R3 | Operability | MEDIUM | plan.md § Assumptions | No OpenTelemetry SDK: telemetry is structured events + counters via the existing logging path. Deliberate deviation from the OTel guideline (no trace backend, single-VPS monolith), stated in plan. | Accept explicitly, or add a trace backend spec. |
| R4 | Underspecification | LOW | tasks.md T012 | The Legitimate Interest Assessment / privacy paragraph has no automated test (existence check only). | PR review checklist item. |
| R5 | Inconsistency | LOW | tasks.md (file paths) | Paths are intended targets; only `DepositPayment.tsx`, `stripeGateway.ts`, `gdprPurge.ts`, `next.config.ts`, `src/middleware.ts`, `bookingService.ts` were verified against the tree. | Adjust during implementation; tests are binding. |

Closed since the previous run (2026-12-06T10:31): G1 Dependency Graph added (46 relations, 0 orphans, 0 cycles) · G2 shared-file serial chains stated and encoded as edges · G3 all 30 tasks carry `[AGENT]` tags · G4 Parallel Lanes table added · G5 Agent Summary table added · F1 T003/T023 ordering resolved (setup tasks T002/T003 now precede everything), contract task depends on the writers of `grant_type` · F2 RTM rows appended · F3 `COMPLETED` replaced by **Completed Visit** (`visitCloseSweep` → `slot_reservations.visitClosedAt`) in spec/plan/data-model/tasks · F4 path fixed to `src/middleware.ts` · B1 messaging consent = `users.messagingConsent` with task T010 · C1 gift-card purchase path T016 · I1 dependencies named with licenses + T002 · M1 telemetry task T011 + RPO/RTO stated · C2 referral UI T019 and "Add to wallet" T022 · B2 referral expiry default, fee clause, jurisdiction rule resolved · E1 NFR-018-05/06 asserted in T007/T005 tests · F5 stale root `analyze.md` removed · T1 `FeatureSettings` rename, terminology unified · L1 partial unique index specified · L2 per-wave sections.

## Coverage Summary

| Requirement Key | Has Task? | Task IDs | Notes |
| --- | --- | --- | --- |
| FR-018-01 express-checkout | Yes | T007 | |
| FR-018-02 consent-snapshot | Yes | T004 | |
| FR-018-03 dispute-evidence-retention | Yes | T005, T006, T012 | |
| FR-018-04 eaa-wcag | Yes | T008 | |
| FR-018-05 rebooking-loop | Yes | T009, T010, T020 | |
| FR-018-06 cancel-intercept | Yes | T021 | |
| FR-018-07 gift-cards | Yes | T014, T015, T016 | |
| FR-018-08 referral | Yes | T017, T018 | |
| FR-018-09 wallet-passes | Yes | T022 | |
| FR-018-10 tma-storefront-payment-links | Yes | T023, T024 | |
| FR-018-11 embed-widget | Yes | T025 | |
| FR-018-12 intake-forms | Yes | T026 | |
| FR-018-13 operator-dashboard | Yes | T027 | |
| FR-018-14 stripe-tax | Yes | T028 | |
| FR-018-15 pii-hashing-secrets | Yes | T003, T011 | |
| FR-018-16 reserved | n/a | — | |
| FR-018-17 reviews | Yes | T029 | |
| NFR-018-01 migrations | Yes | T001, T014, T017, T022, T030 | |
| NFR-018-02 idempotency | Yes | T015, T016, T018, T020 | |
| NFR-018-03 a11y-scores | Yes | T008 | |
| NFR-018-04 fiat-policy | Yes | T024 | |
| NFR-018-05 mount-budget | Yes | T007 | asserted in e2e |
| NFR-018-06 retention-perf | Yes | T005, T020 | asserted with seeded rows |
| NFR-018-07 log-hygiene | Yes | T003, T011 | |

## Constitution Alignment Issues

- **Principle VI (gate)** — not an artifact defect but recorded: this analyze is a self-check; `reviews/codex.md` is an unfilled template; `reviews/solar.md` is HIGH against the pre-patch spec. Zero external PASS verdicts exist.
- **Principle XII** — RTM provisional (R1).
- Principle X: no violation — nullable-only expand, concurrent indexes, `NOT VALID` FKs, `NOT NULL` only with default in the contract phase, down-path described.
- Principle XI: no spikes declared or reused.
- Principle IX / XIII: one wave = one branch, WIP cap 2, tasks grouped per wave.
- Principle XIV: KPI figures tagged `[HEURISTIC]` / `[UNRELIABLE: LEVEL 3]`.

## Commercial / Business Plan Alignment

- Plan files loaded: `undreplans/docs/projects/undreseller/undreseller-business-plan.md` (v2.8.0); `business-plan-waiver.md` present.
- Focus/hard laws checked: no SKU/price change, no killed SKU, no Lab/dual-front work, no paid cold CAC task, brand isolation intact.
- Findings: **No commercial drift detected.**

## Unmapped Tasks

- T001–T003, T013, T030 are setup/schema/contract work serving several requirements (no single FR).
- T011 (telemetry/health), T012 (LIA + runbook) are operational.

## Metrics

- Total Requirements: 23 (16 active FR + 7 NFR; FR-018-16 reserved, excluded)
- Total Tasks: 30
- Coverage % (requirements with ≥1 task): 23/23 = 100 %
- Ambiguity count: 0
- Duplication count: 0
- CRITICAL count: 0
- HIGH count: 0
- MEDIUM count: 3
- LOW count: 2

## VERDICT

```yaml
verdict: PASS
reviewer: analyze
reviewed_at: 2026-12-06T10:49:55+04:00
commit: 08616dd41ec4f306ee303b5760709cba7b1431e9
critical_count: 0
high_count: 0
medium_count: 3
low_count: 2
```

> Caveat: PASS reflects the artifact state on disk, produced and checked by the same tool. Principle VI still requires two external PASS reviews.
