# Specification Quality Checklist: Whole-Repo Code Review Remediation & Hardening (017)

**Purpose**: полнота и непротиворечивость требований до implementation.  
**Created**: 2026-11-26 · **Updated**: 2026-11-28  
**Feature**: [spec.md](../spec.md) v1.11 · **Plan**: v1.7 · **Tasks**: T001–T098 · **Audit**: run #13 **PENDING** re-validation; run #12 v1.10 PASS является историческим baseline.  
**Current inventory**: **389 TC / 50 AC / 34 Edge Cases / 13 critical technique sets / 98 tasks / 78 edges**.  
> **v1.11 remediation**: F1–F5 plus R1–R9 and N1–N6/A1–A7 are folded into existing FRs/EDGEs/tasks/QA — non-locking Expand completion, Telegram-security N-1 parity, provider write quiescence, immutable aging anchors, per-attempt key, expired-only overflow and both-mode probes. Counts are unchanged; run #13 re-validation and T098 immutable SHA binding remain separate.

## Content Quality

- [x] Focused on user/operational value and concrete system outcomes
- [x] All mandatory specification sections completed
- [x] WHAT/WHY separated from design; defect IDs preserve traceability
- [x] Business Plan Waiver documented (`business-plan-waiver.md`, BP v2.8.0, zero commercial delta)
- [x] Russian QA artifacts preserve `grantRef` / `grant_ref_id` / `grantId` layer distinctions

## Requirement Completeness

- [x] No `[NEEDS CLARIFICATION]` markers remain; approved v1.11 remediation decisions encoded
- [x] **35 requirements**: FR-1701..FR-1728 (28) + NFR-1701..NFR-1707 (7)
- [x] Functional requirements have deterministic pass/fail outcomes; **389 TC** + 13 Exploratory Charters inventoried
- [x] NFR quantified (≥50k latency+EXPLAIN, map caps, ≤60s deploy, RPO ≤24h/RTO ≤4h, lock order)
- [x] STRIDE, both-mode `CLIENT_IP_SOURCE` deploy gate, E2E POST capability and independent owner alerts covered
- [x] GDPR/152-ФЗ, dispute cap ≤365d, `chatRef`, waitlist/tg_links retention and backup purge covered
- [x] SC-001..SC-007 measurable; governance and future execution evidence tracked separately
- [x] All 6 User Stories have independent tests; QA maps **50/50 = 100%** actual scenarios: US1=4, US2=15, US3=9, US4=9, US5=10, US6=3
- [x] QA maps **34/34 = 100%** actual Edge Case bullets, including EDGE-33/34
- [x] Source inventory metadata reconciled to spec v1.11 body: **50 AC / 34 EDGE**
- [x] BL-1701/1702/1703 remain backlog; zero new runtime dependencies/product features

## Approved Decisions Synchronized in QA

- [x] Wave A = US1–US5/FR-1701..1724 + FR-1726/1728 + NFR-1702 Wave A + NFR-1703..1707; Wave B only performance/hygiene; FR-1727(a) Setup
- [x] UAT-005 in Wave A/T096; T097 owns only Wave B UAT-007
- [x] Full refund future-active → `RELEASED`+restore+`refunded`; future already `RELEASED` → dispute event/no double effect; past service history+alert
- [x] All-lot package revoke covers grant and standalone restore; post-revoke restore+expire net zero; cutoff-ineligible no restore
- [x] Factual FIFO `membership_id` preserved by SQL/result/consume/snapshot; A/B isolation (TC-017-363)
- [x] Initial refund key is `refund-<orderId>:<attemptId>`; unknown/pending reconciles same attempt/job/key; definitive failed/canceled + fully paginated terminal absence + authorized provider write-quiescence change-record creates new generation/attempt/job/key; old history immutable (TC-017-335/370/377)
- [x] Registered money-resolution aging sweep every 15m covers `refund_requested`/`refund_failed`/`paid_requires_resolution`, uses immutable anchors/high-water mark, detects crash/exhausted/lost/pre-job cases and alerts without money mutation (TC-017-374/387)
- [x] `setBounded` uses expired-only eviction; full live map makes rateLimiter fail closed and slotCache/cooldowns fail closed/bypass without reset; active windows never reset (TC-017-257/258/307)
- [x] Both `cloudflare` and `proxy` modes require versioned config + external probe; proxy accepts only single overwritten XFF, ignores client headers and blocks append/pass-through (TC-017-242/244/346)
- [x] N vs N-1 compatibility image runs the same money + Telegram-security fixture matrix with normalized ledger/marker/attempt/job/Stripe-effect/barrier/lease-token parity, including retry generation/key, same-ID replay, cross-actor presses, reschedule and stale-token writes (TC-017-364)
- [x] Existing-table Expand uses nullable columns + `NOT VALID` FK, then non-transactional `CREATE INDEX CONCURRENTLY`/`VALIDATE CONSTRAINT` with bounded timeouts, invalid-index resume and readiness gate (FR-1701, T006/T009/T013)
- [x] Client webhook atomically commits claim/domain/restore/shared registered `order-refund` job/outbox; durable attempt precedes network (TC-017-365/370/384)
- [x] Marker lives only in migration-only `package_refund_markers` with `UNIQUE(provider,provider_ref)` + `ON CONFLICT`; full-tuple lookup; no `payment_events` partial index/DDL (TC-017-367)
- [x] `down()` guards all 8 tables, `orders.refund_attempt_id`, added columns and 5 rel columns before first drop (TC-017-368)
- [x] Empty migrate, push parity and aligned-ledger rerun are separate fixtures; historical migrations are not assumed idempotent (TC-017-003)
- [x] Full `pg_enum` label parity for `payload_jobs`/`payload_jobs_log`; negative fixture differs by one non-`order-refund` label (TC-017-008/009/013)
- [x] Amount BVA: safe integers, `charge>0`, `0≤refunded≤charge`, equality-only full (TC-017-369/372)
- [x] Refund finality/aged-key/stale-worker oracles are explicit (TC-017-376/377/378)
- [x] Actor-scoped barrier key `telegram_confirm:<staffChatRef>:<staffActorRef>:<action>:<reservationId>`; slot/version binding and atomic reschedule invalidation (TC-017-358/371/381)
- [x] Two presses apply only to destructive Reject/Blacklist; Approve/Complete use one valid press
- [x] Outbox finish/fail/heartbeat CAS canonically uses persisted `status='sending'` plus `lease_token` (TC-017-343)
- [x] T012 registers `order-refund`/handler before T013 under the Phase 2 sync barrier; execution evidence is owned by T096/T097, not analyze
- [x] Migration-only allowlist includes confirmation table, lease token and `package_refund_markers`; T005 wires `ecommercePlugin.orders.ordersCollectionOverride` with `refundAttemptId` (`text`, `maxLength: 36`, UUID validation) and DB `varchar(36)`; `plan.md:127` names the same override
- [x] Valid partial refund receives committed ACK + alert with no marker/domain mutation; TC-017-372 maps V16-R4
- [x] Alert taxonomy includes `package-pi-missing`, `refund-past-service`, `refund-released-booking` and `refund-stuck`
- [x] Inclusive retention `now >= deadline` is synchronized across spec/data-model/TC/UAT; exact 90/365-day purge and exact 7-day physical Telegram purge remain closed
- [x] Durable generation, keyset expiry, UTC-aligned atomic throttle, origin-lock and N-1 drill covered
- [x] E2E seam only protected `POST /api/e2e/memberships/fulfill`; GET never mutates
- [x] Backup 35d nightly+prune and isolated post-restore GDPR purge explicit
- [x] `chatRef` algorithm/fail-closed secret/linked+unlinked retention explicit

## QA and Regression Readiness — v1.11 / run #13 PENDING

- [x] Every FR/NFR has ≥1 TC; all **50/50 = 100%** actual AC and **34/34 = 100%** actual Edge bullets have mappings
- [x] Full Principle XII technique set is mapped for all 13 Risk ≥20 requirements: DT + ST + EC + UAT **13/13**; execution evidence remains PENDING
- [x] EC-09..EC-13 map to FR-1707, FR-1708, FR-1718, FR-1723, NFR-1703
- [x] Negative+Boundary+Security = **280/387 = 72.4%** (threshold ≥60%)
- [x] Actual counts: Smoke 36 · Sanity 164 · Regression 171 · Extended 16; P0 148 · P1 158 · P2 71 · P3 10
- [x] Types: Negative 131 · Boundary 104 · Functional 96 · Security 45 · UI-UX 7 · Performance 4
- [x] TC-017-001…387 unique and contiguous; parser errors 0
- [x] 98 unique tasks / 157 unique dependency edges; 0 cycles, undefined references or orphans
- [x] TC-017-066 separates durable admission/reject from post-commit worker outcome
- [x] Post-revoke restore assertions are traced to T047/TC-017-357/362/363, not T025
- [x] T096/T097 signoff and T098 governance represented in RTM/UAT/regression gates
- [x] Quickstart-related filters cover schema, money, ledger, Telegram/privacy/alerts, E2E, perf/hygiene

## Current Findings — v1.11

- [x] **F1 High — CLOSED in design/QA**: retry uses a new attempt/key only after definitive failure + terminal absence; unknown outcome keeps the same attempt/key; old history is immutable.
- [x] **F2 High — CLOSED in design/QA**: refund aging sweep is implemented/registered/scheduled in T057, with exact anchors and TC-017-387 for crash/exhausted/lost jobs.
- [x] **F3 High — CLOSED in design/QA**: expired-only map eviction and explicit overflow behavior preserve live windows; TC-017-257 no longer expects live eviction.
- [x] **F4 Medium — CLOSED in design/QA**: both-mode deploy probes and proxy overwrite/pass-through negative are mapped through AC/EDGE/Kill/SC/TC/UAT.
- [x] **F5 Medium — CLOSED in design/QA**: TC-017-364/UAT-001/RTM compare N vs N-1 normalized outcomes on a shared fixture matrix.
- [x] **R1 Critical — CLOSED in design/QA**: existing-table indexes/FKs use non-transactional concurrent/validation completion with readiness gate.
- [x] **R2 Critical — CLOSED in design/QA**: N-1 backport/parity includes durable Telegram barrier and outbox lease CAS; missing parity blocks rollback.
- [x] **R3–R5 High — CLOSED in design/QA**: primary refund-key, slotCache/cooldown overflow and proxy-XFF oracles now match normative contracts.
- [x] **R6 High — CLOSED in design/QA**: retry absence requires full pagination, metadata match, fresh cutoff and server-verified `changeRecordId` with provider-verified exclusion of all other refund writers; otherwise manual-only.
- [x] **R7 High / R8 Medium — CLOSED in design/QA**: registered sweep covers pre-job `paid_requires_resolution`; immutable anchors/high-water mark replace mutable `updated_at`.
- [x] **R9 Medium / analyze findings — CLOSED in design/QA**: current governance oracle, status metadata and preliminary RTM line evidence are synchronized.
- [x] **N1 High — CLOSED in design/QA**: paid web cancellation shares durable `origin:'web-cancel'` attempt/job/key, immutable post-cutoff anchor, crash-after-Stripe recovery and N-1 parity (TC-017-365/364).
- [x] **N2 High — CLOSED in design/QA**: quiescence uses staff `changeRecordId` → server-loaded durable audit record with issuer/key-id/signature, provider audit evidence, provider-verified exclusion of Dashboard/other-key writers, scope and TTL ≤5 min; restricted key alone is not proof, stale/forged/wrong-scope is manual-only (TC-017-377).
- [x] **N3–N5 Medium — CLOSED in design/QA**: migration ALTER timeouts + T070 readiness wiring, explicit aging precedence and current v1.11 metadata/line references are synchronized.
- [x] **N6 Medium — CLOSED in design/QA**: hierarchical timing-wheel with non-empty bitmasks/cursor jump and sparse-TTL/long-idle oracle preserves O(1) amortized behavior (TC-017-259).
- [x] **A1–A7 — CLOSED in design/QA**: finalization lock order, outbox `fail` CAS, exact snapshot/job/deploy oracles, T009 `[DB]` routing and TC-017-387 forward/reverse RTM trace are corrected.
- [x] **RV-01/RV-02 High — CLOSED in design/QA**: typed staff route accepts `changeRecordId`, server loads/validates durable proof, provider evidence excludes all other refund writers; restricted key alone is insufficient.
- [x] **RV-03 Medium — CLOSED in design/QA**: both `paid_requires_resolution → refund_requested` and retry `refund_failed → refund_requested` write immutable state-entry audit; TC-017-335/374 assert it.
- [x] **RV-04 / analyze M1 Low–Medium — CLOSED in design/QA**: EDGE-10/12/13/20/21/23/24/28 forward/reverse annotations are synchronized.
- [x] **Analyze C1 Critical / M2 Medium — CLOSED in design/QA**: TC-017-352/364/373 carry explicit ST/DT/DT+ST techniques for NFR-1703; data-model origin union includes `web-cancel`.
- [x] **F1 High — CLOSED in design/QA**: protected ops request/verify/status endpoints, two-person Stripe control evidence, issuer bootstrap/rotation and staff `changeRecordId` lookup define the quiescence control-plane; absent evidence keeps retry manual-only.
- [x] **F2 Medium — CLOSED in design/QA**: outbox `to_chat_id` stores AES-256-GCM sealed ciphertext, dispatch decrypts in memory, historical plaintext is encrypted/purged and rows are physically deleted at 30 days.
- [x] **F3 Medium — CLOSED in design/QA**: initial paid web/Telegram cancellation writes `order.refund_requested.entered` with admission; TC-017-365/370 assert it.
- [x] **F4 Medium — CLOSED in design/QA**: refund-admitting approve/retry return `202 RefundAdmissionAccepted`; reject/terminal no-op return exact `200` shapes.
- [x] **Analyze gate A1–A3 — CLOSED in design/QA**: T076 is final `bookingService.ts` owner and T077 owns only `gdprPurge.ts`; AC forward links and FR-1707/NFR-1703 technique anchors are synchronized without changing 98 tasks/78 edges.
- [x] **H1 High — CLOSED in design/QA**: ops auth is OWNER session + `INSTANCE_DEVOPS_USER_IDS` + trusted-ops signer using dedicated `INSTANCE_DEVOPS_PROOF_SECRET`/`_NEXT` with one-time nonce; requester/verifier actor IDs must differ and both are audited; same-actor/invalid proof negatives are explicit.
- [x] **H2 High — CLOSED in design/QA**: T052 owns `redaction.ts`; staff card-bound auth uses keyed `meta_json.toChatRef` from stable `TELEGRAM_OUTBOX_LOOKUP_KEY`, redaction uses `enqueueFromStored` pass-through, enqueue seals once with `TELEGRAM_OUTBOX_KEY`, and all fixtures/tests use the sealed contract.
- [x] **M1 Medium — CLOSED in design/QA**: T050 owns `scripts/rotate-telegram-outbox-key.ts`; it quiesces workers and performs resumable bounded `TELEGRAM_OUTBOX_KEY`→`TELEGRAM_OUTBOX_KEY_NEXT` re-encrypt+verify, zero undecryptable live rows, key switch and old-key retirement without rotating lookup/global Payload secrets; TC-017-348 covers it.
- [x] **IA1 High — CLOSED in design/QA**: per-origin admission CAS and atomic state-entry audit are explicit for staff, paid-resolution, web and Telegram paths; TC-017-365 asserts `completed → refund_requested`.
- [x] **IA2 Medium — CLOSED in design/QA**: UAT-003 executes card-bound/plaintext/redaction checks; UAT-005 executes rotation quiesce/resume/counts/zero-failure/key-switch checks.
- [x] **IA3 Low — CLOSED in design/QA**: current plan/spec/TC line references are synchronized; historical reviews remain lineage only.
- [x] **NR1 High — CLOSED in design/QA**: every initial refund create requires an account-scoped single-writer grant plus fresh paginated absence reconciliation; external refund/delayed webhook/missing grant yields zero create.
- [x] **NR2 Medium — CLOSED in design/QA**: non-matching Dashboard refund is ambiguity/barrier/manual, never terminal success or absence evidence; EDGE-34, FR, data-model and TC-377 agree.
- [x] **NR3 Medium — CLOSED in design/QA**: transactional `enqueue`/`enqueueFromStored` accept caller `trx`, use `trx.execute` and throw; domain-critical outbox failure rolls back atomically.
- [x] **NR4 Medium / Q1 — CLOSED in design/QA**: rotation locks all producers, performs final sweep, blocks concurrent enqueue, and corrupt row gives nonzero/no-switch/resumable evidence; TC-348/UAT-005 cover failure and resume.
- [x] **NR5 Medium / Q2 — CLOSED in design/QA**: issuer current/`_NEXT`/retired/wrong-key oracle is explicit; global `PAYLOAD_SECRET` is not used or exposed to signer/users.
- [x] **Q1/Q2/F1 — CLOSED in design/QA**: rotation failure oracle, issuer rotation oracle and stale global-secret rotation text are corrected.
- [x] K5–K7 remain closed; all earlier audit/analyze/qoder findings retain their closure lineage.

## Subsequent Governance — PENDING, Not Requirement Quality

- [ ] Planning commit, immutable snapshot/stage tags and SHA binding of existing audit/analyze/qoder PASS evidence — T098
- [ ] ≥2 recognized external reviewer PASS reports on that SHA — T098
- [ ] Wave A staging UAT/evidence and `qa/signoff-report.md` — T096
- [ ] Wave B staging UAT-007/evidence and signoff — T097
- [ ] N-1 rollback/parity, Restic restore/prune and both-mode origin/proxy evidence — T070/T073

## Verdict

**run #13 PASS (v1.12 zcode-method re-audit, 2026-11-29).** The QA contour remains synchronized at **35 requirements / 50 acceptance scenarios / 34 Edge Cases / 389 TC / 98 tasks / 78 edges**, with **13/13** critical technique sets and 0 graph cycles/undefined refs/orphans. R1–R9, N1–N6/A1–A7/RV-01–RV-04/C1/M1–M2/gate-F1–F4/A1–A3/H1–H2/M1/INT-F1–F4/IA1–IA3 and analyze v1.10 findings are closed in design/QA; analyze v1.12 PASS (zcode) and run #13 PASS recorded; qoder review v1.11 remains PENDING (external tool). Immutable-SHA governance, qoder v1.11 PASS, execution and UAT remain separately PENDING (zcode PASS @ v1.12 counts as one recognized external); implementation remains blocked.
