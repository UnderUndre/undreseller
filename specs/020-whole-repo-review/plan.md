# Implementation Plan: 020 — Whole-Repository Review Remediation

**Status**: draft, implementation blocked; [requirements audit](./requirements-audit.md)
passed after clarification. Formal automation and stage snapshots have not run.
Planning branch and immutable artifact SHA are absent. Review baseline is in
[spec.md](./spec.md); revalidate it before implementation.

## Context and scope

Existing modular monolith: Next.js/Payload/TypeScript, PostgreSQL, Vitest and
Playwright. No new dependency or service is assumed. The 15 findings are a
technical-hardening scope, not a feature or price change. 017 owns its
previously reported findings and DST conversion; coordinate shared files and
finish baseline reconciliation before editing. See [research](./research.md),
[data model](./data-model.md), [contracts](./contracts/remediation.md),
[tasks](./tasks.md), and [test design](./qa/rtm-matrix.md).

## Constitution check

| Gate | Decision / status |
|---|---|
| Safety, data integrity, personal data | Parameterized queries; no plaintext tokens, addresses or provider secrets in logs; isolated synthetic data only in tests. |
| Requirements audit | PASS for requirement quality; no tests or latency measurement implied. |
| Two-phase branch flow | **BLOCKED**: current shared branch is `main`; create the required `specs/020-whole-repo-review` planning branch only with authorized safe workflow. No branch switch performed. |
| Stage versioning | **BLOCKED**: artifacts are uncommitted; tags on current HEAD would not capture them. Do not tag until committed on the correct branch. |
| Cross-AI review | **PENDING**: analyze plus two independent external providers. The code review and this plan share a provider and are not independent reviews. |
| Test design and QA | Planned, all tests and real QA/UAT sign-off pending. No release without actual evidence. |
| Migration and rollout | Expand → dual-write and rate-limited backfill → monitored cutover → separately approved contract. Per-entity execution, stop conditions and verification are in [data model](./data-model.md#per-entity-expandcontract-runbook); no migration or repair is authorized by this plan. |
| Accessibility, i18n, API, performance | Applicable; dedicated checks below and in QA. |
| Regulatory / operations | Owner to identify jurisdiction, live-data status, named operators and approve recovery plan before deployment; no claim of compliance or RTO/RPO. |
| Research / spike governance | Open provider and Wallet questions are implementation blockers, not resolved facts. See research. |

### Applicable stage checklists

The user-specified UndeRoute templates were reviewed and are selected as
follows. Applying a checklist is not proof of completion; target-repository
policies and actual surface determine N/A items.

| Checklist | Applicability / outstanding work |
|---|---|
| Accessibility | Applicable: touched form/booking errors; screen-reader/browser matrix and executable criteria pending. |
| API contract | Applicable: existing consumers and status/body schemas must be inventoried and compatibility-tested. |
| Data migration | Applicable: per-entity phase and recovery contracts are specified in the data model; physical DDL, actual runner behavior, isolation and rehearsal evidence remain pending. |
| i18n | Applicable: ru/en, message keys, fallback and localized errors pending verification. |
| Operational readiness | Applicable and mandatory: named owners, alerting, recovery bounds, restore verification and runbooks pending. |
| Performance | Applicable: synthetic regression profile is specified; other production SLOs and baseline are not established. |
| Regulatory compliance | Applicable: personal data, consent, financial data and retention; jurisdiction and owner assessment pending. |
| Security | Applicable: identity, token lifecycle, permissions, audit and trust boundaries; detailed role matrix pending. |
| Spike governance | Applicable: Wallet/provider investigations; measurable protocol criteria and clean-room disposal required before implementation. |

## Design and execution

1. Establish isolated PostgreSQL test infrastructure and reconcile 017
   ownership; inventory migration-018/019 objects and saved data. Capture
   fail-before behavior for each finding without accessing shared data.
   The existing booking reset uses `TRUNCATE ... CASCADE` and the E2E fixture
   has an email-pattern-wide cleanup: do not use either on shared data.
   Implement case-scoped cleanup and verify the full harness and DB target
   before any authorized execution.
2. Harden database selection, booking conflict checks and local calendar date,
   verified identity association, and referral state/reward atomicity or
   recoverability. Database invariants, not client-side checks, own conflicts.
3. Design wallet reissue with old and new credentials both valid, subject to
   protocol and revocation tests; audit or deny every evidence-read path.
   Refuse populated rollback before any destructive DDL under an appropriate
   lock/transaction. Do not assume a check-then-drop without writer exclusion
   is race-safe.
4. Introduce explicit email outcome handling across **all** relevant senders:
   accepted / definitive failure / unknown. Block resend on unknown, including
   claim-release and worker replay paths. Admin-only durable event is the
   operator signal; staff outbox is supplemental when configured. The public
   order-access response remains indistinguishable.
5. Preserve API semantics while fixing error/empty UI distinction, rejected
   form requests and `ru`/`en` booking-management text. Accessibility and
   genuine empty results receive explicit regression checks.
6. Run targeted tests, full project gates when isolated DB is available,
   synthetic performance profile, reviews and actual QA. Deploy only after
   named ownership, privacy review, backup/recovery and environment approval.

## Compatibility, rollback and operations

New schema starts additive, with old readers still functional. New columns on
existing tables start nullable; constraints on new tables do not change old
rows. Apply the per-entity procedure in the
[data model](./data-model.md#per-entity-expandcontract-runbook), including
nontransactional concurrent index creation and a checkpointed, rate-limited
backfill. Stop if the migration runner cannot safely support these requirements.
Expand the legacy email log with truthful `dispatching`/`unknown` states and
deploy compatible readers before activating the N bridge. Drain all old senders
and retry workers with a tested, lossless queue handoff, then run live dual-write
and backfill while reads remain on the expanded legacy log. Each operation and
its linked log row are committed together before dispatch and on each outcome;
never encode unknown as sent or failed. Cut over reads only after parity and
recovery verification. No old worker may claim or replay new states.
Wallet registration writes must likewise be drained from old versions before
backfill, with multi-device behavior disabled until all active writers and
push readers are compatible. N/N-1 tests must verify the old behavior while
new features are gated; they do not prove compatibility after activating
features an old binary cannot represent.
Backfill must preserve existing wallet hashes and never reconstruct tokens.
Contract/drop is a separate approved later phase, not a prerequisite for this
fix. If safe mixed-version behavior cannot be demonstrated, do not roll out.

Rollback before activation uses old code and leaves additive data intact.
After activation, do not restart an old email worker against uncertain rows;
pause workers and follow an owner-approved forward-recovery plan. Never execute
destructive down migration against populated data. Test all paths on isolated
scratch databases first.

Structured alerts use opaque identifiers and sanitized error classes only.
Track failed/unknown counts, oldest held age, outbox enqueue failures and
booking conflict outcomes without personal data. Escalation thresholds,
monitoring backend and named owners are release dependencies, not existing
measured SLOs. No recovery time/point objectives are asserted.

## STRIDE review

| Threat | Control to validate |
|---|---|
| Spoofing / elevation | Derive booking identity server-side; validate pass credentials and permissions. |
| Tampering | Transactions/locks protect reservations and reward state; unknown outcome cannot be rewritten as accepted. |
| Repudiation | Authorized evidence reads fail closed or produce attributable audit events. |
| Disclosure | Same public order-access response; minimize audit, log and Telegram data; no plaintext credentials at rest. |
| Denial of service | Existing rate limits, bounded retries and lock/claim behavior remain in force. |

## Verification gates

FR/NFR → task → test mapping is in [RTM](./qa/rtm-matrix.md). Validate
`pnpm validate`, `pnpm lint`, targeted integration/component tests and
`pnpm build` as applicable; run full integration and E2E only with explicitly
isolated test resources. The performance test follows NFR-020-04, including
rate-limit compliance and 1000 successful samples. All are **PENDING**.
Applicable security, migration, API, accessibility, i18n, performance,
regulatory and operations readiness checks are in [checklist](./checklists/readiness.md).
