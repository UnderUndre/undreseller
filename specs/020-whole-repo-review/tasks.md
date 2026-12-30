# Tasks: 020 — Whole-Repository Review Remediation

**Status**: planning draft; all tasks pending. Implementation remains blocked
by branch/snapshot governance, open research, analyze and independent review
gates. Do not execute against shared or production databases.

## Setup and foundations

- [X] T001 [SETUP] Reconcile `specs/017-code-review/tasks.md` ownership and 020 baseline; allocate shared files and DST T085 to exactly one owner. 017 T085 owns shop-TZ/DST availability logic; 020 T005 uses it as a dependency and T004/T006/T007 remain 020-only.
- [!] T002 [SETUP] Establish isolated PostgreSQL and synthetic fixtures for `tests/int/`; Docker Desktop/Postgres API unavailable (`npipe:////./pipe/dockerDesktopLinuxEngine`), so target isolation could not be verified. No database test or migration was started.
- [~] T003 [PERF] Capture fail-before baseline of NFR-020-04 using the profile in `spec.md`; record environment and raw samples. Blocked by T002.

## US1 — Booking and identity

- [~] T004 [BE] [US1] Fix asymmetric protected-interval checks under the resource lock in `src/lib/booking/bookingService.ts`; add concurrent regression in `tests/int/booking-service.int.spec.ts` (FR-020-02). Blocked by T002.
- [~] T005 [BE] [US1] Resolve shop-local dates across `src/lib/booking/intentService.ts`, `src/app/api/booking/route.ts`, and `src/lib/booking/bookingService.ts`; test UTC boundaries without duplicating 017 DST ownership (FR-020-03). Blocked by T002.
- [~] T006 [BE] [US1] Exclude only the current reservation in `src/lib/availability/resolver.ts` and the reschedule caller; test own and other interval conflicts (FR-020-04). Blocked by T002.
- [~] T007 [BE] [US1] Associate the verified server-side customer with the order in `src/lib/booking/bookingService.ts`; test verified and guest/spoofed identities through visit closure (FR-020-05). Blocked by T002.

## US2 — Rewards, wallet and evidence

- [~] T008 [BE] [US2] Make vesting and reward issuance atomic or recoverable with parameterized queries in `src/lib/referrals/service.ts` and `src/lib/kernel/visitClose.ts`; test partial failure and replay (FR-020-06). Blocked by T002.
- [~] T009 [BE] [US2] Validate Apple pass protocol, PKCS #7 signature, required assets, multi-credential/revocation design and resource limits for `src/lib/walletPasses/apple.ts`; document simulator/device results in `research.md` before choosing a schema (FR-020-07). Blocked by T002.
- [~] T010 [DB] [US2] After T009, prepare additive backwards-compatible wallet migration and rollback checks in `src/migrations/`; retain old hash without plaintext (FR-020-07, NFR-020-03). Blocked by T002/T009.
- [~] T011 [BE] [US2] Implement verified reissue and authentication contract in `src/lib/walletPasses/apple.ts` and `src/app/api/wallet/`; test old/new credentials and revocation (FR-020-07). Blocked by T002/T009/T010.
- [~] T012 [BE] [US2] Audit or deny direct protected reads in `src/collections/ConsentRetentionExemption.ts` and `src/app/api/admin/dispute-evidence/`; test standard and dedicated API plus audit-write failure (FR-020-08). Blocked by T002.

## US3 — Database, rollback and email

- [~] T013 [BE] [US3] Enforce external-only database selection when required in `src/lib/db/pglitePg.ts` and `src/payload.config.ts`; test selection and initial connection failures (FR-020-01). Blocked by T002.
- [~] T014 [DB] [US3] Inventory every destructive object and guard populated rollback under writer exclusion in `src/migrations/20261209_000001_018_expand.ts` and `src/migrations/20261212_000001_019_catalog_import_expand.ts`; test scratch DB refusal before DDL (FR-020-09). Blocked by T002.
- [~] T015 [BE] [US3] Inventory every adapter/transport caller and its upstream retry mechanism; verify provider acceptance, timeout and idempotency/reconciliation behavior for `src/lib/email/resendAdapter.ts`; update `research.md`, without assuming provider guarantees (FR-020-15). Blocked by T002.
- [~] T016 [DB] [US3] Design additive operation records and legacy-log `dispatching`/`unknown` states, missing sender kinds and operation link in `src/collections/EmailDeliveryLog.ts` and `src/migrations/`; verify old-reader compatibility and keep old workers gated before bridge activation (FR-020-10, FR-020-11, FR-020-15). Blocked by T002/T015.
- [~] T017 [BE] [US3] Route order-access sends through configured transport in `src/components/forms/FindOrderForm/sendOrderAccessEmail.ts` and `src/payload.config.ts`; test indistinguishable public responses and internal outcomes (FR-020-10). Blocked by T002/T013/T016.
- [~] T018 [BE] [US3] Send consented email and persist acceptance only after provider acknowledgment in `src/jobs/rebookSweep.ts` and `src/jobs/reviewRequestSweep.ts`; test email-only consent and definitive failures (FR-020-11). Blocked by T017.
- [~] T019 [BE] [US3] Implement the atomic pre-dispatch claim and linked legacy-log write, plus atomic paired outcome transitions, for every affected transport caller, including `src/lib/email/resendAdapter.ts`, `src/jobs/bookingEmail.ts`, `src/lib/waitlist/waitlistService.ts` and `src/lib/booking/intentService.ts`; block unknown/released-claim retries and test lost response, DB failures, concurrent claims, replay and indefinite hold (FR-020-15). Blocked by T018.
- [~] T020 [BE] [US3] Make failure/unknown visible within 60 seconds in `src/collections/EmailDeliveryLog.ts`; enqueue supplemental configured staff alert via `src/lib/telegram/`; test persistence failure and redaction (FR-020-10, NFR-020-02). Blocked by T019.

## US4 — Storefront recovery and localization

- [X] T021 [FE] [US4] Distinguish errors from successful empty availability in `src/components/booking/SlotGrid.tsx` and `src/components/booking/ReschedulePicker.tsx`; test 404, 429, network error and empty 200 (FR-020-12).
- [X] T022 [FE] [US4] Handle rejected fetch with visible retry in `src/components/forms/CreateAccountForm/index.tsx` and `src/components/forms/ForgotPasswordForm/index.tsx`; test both forms (FR-020-13).
- [X] T023 [FE] [US4] Localize cancellation/reschedule views and errors under `src/app/[locale]/booking/`, `src/components/booking/` and `src/i18n/`; test `ru` and `en` states (FR-020-14).

## Cross-cutting verification and release preparation

- [~] T024 [DB] Validate expand, active email dual-write with legacy reads, checkpointed backfill, read-switch and separately approved contract strategy for `src/migrations/`; verify reader compatibility, sender drain/queue handoff, paired transaction recovery, mixed-version workers and safe rollback (NFR-020-03). Blocked by T010/T016/T019.
- [~] T025 [E2E] Run isolated cross-domain regressions for `specs/020-whole-repo-review/qa/test-cases.md`; capture fail-before/pass-after evidence for F-01–F-15 (SC-020-01/02). Blocked by implementation and isolated DB.
- [~] T026 [SEC] Verify identity, evidence audit, logging redaction and dependencies against `specs/020-whole-repo-review/checklists/readiness.md`; record findings, no active testing outside authorized isolation. Blocked by implementation dependencies.
- [~] T027 [PERF] Execute 1,000 successful sample benchmark and threshold in `specs/020-whole-repo-review/spec.md` NFR-020-04; record raw samples and reproducibility details. Blocked by T003/T004/T005/T006/T021.
- [~] T028 [OPS] Establish named owners, live-data status, backups, rollback/forward recovery and notification runbook in `specs/020-whole-repo-review/checklists/readiness.md` before any release. Blocked by T014/T024.
- [~] T029 [QA] Perform real UAT and sign-off on the implementation revision using `specs/020-whole-repo-review/qa/uat-scenarios.md`; attach evidence and disposition residual risks. Blocked by verification dependencies.

## Dependency graph

Each line has one join and one arrow; no implicit ordering between lines.

T001 + T002 → T003
T001 + T002 → T004
T004 → T005
T004 + T005 → T006
T006 → T007
T001 + T002 → T008
T001 + T002 → T009
T009 → T010
T010 → T011
T001 + T002 → T012
T001 + T002 → T013
T001 + T002 → T014
T001 + T002 → T015
T015 → T016
T013 + T016 → T017
T017 → T018
T018 → T019
T019 → T020
T001 → T021
T001 → T022
T001 → T023
T010 + T016 + T019 → T024
T004 + T005 + T006 + T007 + T008 + T011 + T012 + T013 + T014 + T017 + T018 + T019 + T020 + T021 + T022 + T023 + T024 → T025
T011 + T012 + T017 + T018 + T019 + T020 → T026
T003 + T004 + T005 + T006 + T021 → T027
T014 + T024 → T028
T025 + T026 + T027 + T028 → T029

## Parallel lanes and dispatch

Same-file tasks are **serialized** even if their dependency graph permits
concurrency. In particular T004–T007 share booking files; T017–T020 share email
contracts and are sequenced by the email owner. Shared interface decisions are
owned by T001 and T016, not competing agents. No actual delegation occurred.

| Lane | Task IDs | Specialist / skills / inputs |
|---|---|---|
| Foundation | T001–T003 | orchestrator / architecture, testing-patterns, performance-profiling / spec, 017 and RTM |
| Booking | T004–T007 | backend-specialist / api-patterns, typescript-expert / US1 and contract |
| Benefits and evidence | T008–T012 | backend-specialist + database-architect / database-design, security / US2 and research |
| Operations and delivery | T013–T020 | backend-specialist + database-architect / nodejs-best-practices, database-design / US3 and email states |
| Storefront | T021–T023 | frontend-specialist / react-patterns, i18n-localization / US4 and UI contract |
| Verification | T024–T029 | database-architect, test-engineer, security-auditor, performance-optimizer, devops-engineer / QA artifacts and checklist |

| Agent tag | Task count | Start condition |
|---|---:|---|
| SETUP | 2 | Now, subject to safe branch/workspace |
| BE | 14 | T001/T002 and listed dependencies |
| DB | 4 | Listed research and isolation dependencies |
| FE | 3 | T001 |
| PERF | 2 | T001/T002; final run after booking/UI |
| E2E | 1 | All implementation tasks and compatibility |
| SEC | 1 | Relevant implementation tasks |
| OPS | 1 | Rollback and compatibility verification |
| QA | 1 | All verification and real authorized participant |

Critical chain by dependency depth: T001/T002 → T015 → T016 → T017 → T018 →
T019 → T024 → T025 → T029. Actual duration is not estimated. US1 is an independently
testable first slice, not permission to skip remaining P1 fixes.
