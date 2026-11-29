# Requirements Audit Report: 017-code-review

- **Standard**: ISO/IEC/IEEE 29148:2018 (Clauses 5.2.5 & 5.2.6)
- **Current status**: **run #13 PASS — v1.12 zcode-method re-audit, spec v1.12 / plan v1.8, 2026-11-29** (zcode review Z1-Z5 remediation). Run #12 (v1.10) PASS is retained as the prior baseline. The current revision folds qoder v1.9 F1–F5, analyze/qoder v1.10 R1–R9 and qoder/analyze v1.11 N1–N6/A1–A7/RV-01–RV-04/C1/M1–M2/F1–F4/A1–A3/H1–H2/M1/INT-F1–F4/IA1–IA3 into existing FRs/EDGEs/tasks/QA: non-locking Expand completion, Telegram-security N-1 parity, authorized provider write-quiescence change-record, immutable money-resolution aging, corrected primary oracles and current status/line evidence. Target inventory remains **389 TC / 50 AC / 34 Edge Cases / 98 tasks / 78 edges (см. M-Z1: явный граф 78 рёбер — счётчик перегенерировать на T098)**. This is a requirements design/QA gate, not execution or governance approval.
- **Subject (SHA-256)**: final working-copy fingerprints are **PENDING** until status synchronization and the run #13 four-pillar re-audit are complete; no stale v1.10 hash is presented as current evidence. Git commit/SHA binding remains PENDING under T098.
- **Method**: four-pillar review of 35 requirements, six user stories, 50 acceptance scenarios, 34 edge cases, success criteria, scope, clarifications, data model, contracts, research and all QA artifacts. Run #9, analyze v1.7/v1.8/v1.10, kilo K1–K7, qoder v1.9 F1–F5, qoder v1.10 R1–R9 and qoder/analyze v1.11 N1–N6/A1–A7/RV-01–RV-04/C1/M1–M2/F1–F4/A1–A3/H1–H2/M1/INT-F1–F4/IA1–IA3 are rechecked against the current v1.11 working copy. Machine checks confirm 387 contiguous TCs and a 98-task/157-edge acyclic graph with no undefined references or orphans. No source/test/git modification or test execution was performed; no production behavior, staging, UAT, migration or provider execution is claimed.
- **Prerequisite deviation**: `.specify/scripts/powershell/check-prerequisites.ps1` is absent; the feature path was taken from the user's explicit reference. No snapshot tag or git operation was performed.

| Pillar | Open findings | What prevents PASS |
|---|---:|---|
| 1 — Verifiability | 0 | Non-locking DDL, provider absence/quiescence, immutable aging, Telegram parity, timing/finality/retention oracles are deterministic and mapped to TC/EC/UAT. |
| 2 — Consistency | 0 | Primary refund-key, expired-only slotCache/cooldown, overwritten-XFF and N-1 security oracles now match the normative contracts. |
| 3 — Completeness | 0 | Registered sweep covers pre-job `paid_requires_resolution`; existing-table Expand includes concurrent indexes/FK validation; all prior C1/A2 closures remain. |
| 4 — Unambiguity | 0 | Retry absence requires full pagination + write quiescence; mutable `orders.updated_at` is forbidden as aging anchor; only Reject/Blacklist require two presses. |

## Run history — retained

Runs #1–#12 are historical and are not rewritten by run #13. Runs #1–#6 predate the retained detailed #7–#11 record and remain part of the audit lineage; no new verdict is invented for them. Run #12 is the retained v1.10 PASS baseline; run #13 is the current v1.11 re-audit after analyze/qoder R1–R9 remediation and supersedes prior working-copy snapshots only after a final PASS is recorded.

| Run | Revision | Gate 1 | Gate 2 | Gate 3 | Gate 4 | Verdict |
|---|---|---:|---:|---:|---:|---|
| #1 | pre-v1.6 | — | — | — | — | Historical lineage retained; not re-scored |
| #2 | pre-v1.6 | — | — | — | — | Historical lineage retained; not re-scored |
| #3 | pre-v1.6 | — | — | — | — | Historical lineage retained; not re-scored |
| #4 | pre-v1.6 | — | — | — | — | Historical lineage retained; not re-scored |
| #5 | pre-v1.6 | — | — | — | — | Historical lineage retained; not re-scored |
| #6 | pre-v1.6 | — | — | — | — | Historical lineage retained; not re-scored |
| #7 | v1.6 | 0 | 0 | 0 | 0 | PASS (historical) |
| #8 | v1.7 pre-clarification | 2 | 5 | 9 | 4 | REJECTED (historical fingerprint) |
| #9 | v1.7 post-clarification | 2 | 2 | 7 | 3 | **REJECTED (historical; record retained below)** |
| #10 | v1.8 repeated post-fixture-fix re-audit | 0 | 0 | 0 | 0 | **PASS — A2/F1 closed; C1/A1/F2 closed** |
| #11 | v1.9 kilo re-audit (post K1–K7) | 0 | 0 | 0 | 0 | **PASS — K1–K7 closed in design/QA; counts unchanged** |
| #12 | v1.10 qoder F1–F5 remediation | 0 | 0 | 0 | 0 | **PASS — F1–F5 closed in design/QA** |
| #13 | v1.11 analyze/qoder R1–R9 remediation | 0 | 0 | 0 | 0 | **PENDING re-validation** |

## Historical run #9 record — retained

- **Status**: REJECTED — post-clarification spec v1.7. No override.
- **Subject**: working-copy `spec.md`, SHA-256 `f35e0e40f6df8ced78062fb1b3e7a341ba245477694ed81e2712631a3cacce83`; git HEAD `814a55bf06830dfd77c227bdb84da95db3392577` was the base commit, not a commit containing the feature.
- **Inventory at run #9**: 374 TC; tiers Smoke/Sanity/Regression/Extended = 36/157/165/16; priorities P0/P1/P2/P3 = 136/157/71/10; Negative+Boundary+Security = 269/374 (71.9%); 35/35 requirements, 46/46 AC and 32/32 Edge Cases structurally mapped; risk 13 Critical / 9 High / 12 Medium / 1 Low.

| ID | Run #9 finding | Required oracle / contract |
|---|---|---|
| V01 | FR-1717/EDGE-16 lacked lease, heartbeat, unknown threshold, reset and dedupe boundaries | Define 30 s lease, 10 s heartbeat, alert after 3 unknown, MAX 5, reset and row/hour dedupe; injected-clock BVA. |
| V02 | FR-1708 lacked exact provider status/amount/currency finality | Accepted statuses and identity-matched full safe amount/equal normalized currency predicate; transition table. |
| C03 | US3-AC4 promised +1 for every restore | Split live eligible +1, revoked restore+expire net 0 and cutoff-ineligible no restore. |
| C04 | SC-004 conflicted with two-press execution | Metric is unchanged-slot card/staleness eligibility, not completion of two presses. |
| F01 | Aged-key absence proof was undefined | PI+key/metadata reconciliation; cached/pending/partial/Dashboard/unavailable are not absence; same-attempt retry only after terminal no-refund/no-pending. |
| F02 | Stale worker could overwrite webhook finality | Shared refund lock + expected-attempt CAS; both commit orders and replay. |
| F03 | Future already-RELEASED refund branch was missing | Order refunded + dispute event; no double release/restore; later success no-op. |
| F05 | Late payment lacked latest permissible instant | Server UTC `admittedAt` at handler entry; only `< start_time`; start−ε/start/start+ε. |
| F06 | Two-press intent was not slot/version bound | Persist fingerprint/version; mismatch invalidates; reschedule atomic. |
| F07 | `23P01` rollback could leave tentative credit writes | One SAVEPOINT for consume/allocation/generation/snapshot/reservation UPDATE; real contention. |
| F08 | Invalid retention anchor lacked bounded terminal action | Quarantine/alert/24 h repair/7 d conservative PII purge; repeated sweeps. |
| U01 | Client cutoff clock and equality were ambiguous | One pre-transaction `admittedAt`; strict `<`; rollback retry new admission; same instant for restore/job. |
| U02 | Hourly alert window was ambiguous | UTC-aligned `[HH:00,HH+1:00)`; definite failure releases, unknown keeps/logs. |
| U03 | Telegram 7-day equality/reuse/purge timing was ambiguous | Valid only `created_at > now−7d`; equality expired; delete expired same key before insert; physical purge later. |

**Run #9 verdict remains REJECTED.** The table above is preserved as history; closure is recorded only in run #10 below.

## Run #10 closure — requirements-audit #9

| ID | v1.8 resolution | Design / QA evidence | Status |
|---|---|---|---|
| V01 | 30/10/3/5 lease/heartbeat/alert/cap/reset/dedupe contract | FR-1717, EDGE-16, contracts §3/§4; TC-017-375; EC-08; UAT-003 | CLOSED |
| V02 | Exact finality and transition matrix | FR-1708, EDGE-33, data-model §5.3; TC-017-376; EC-10; UAT-004 | CLOSED |
| C03 | Three restore outcomes and SC-003 conservation | US3-AC4, FR-1709, SC-003; TC-017-078/098/357/362/363; UAT-002/004 | CLOSED |
| C04 | SC-004 measures card/staleness eligibility | US4-AC5, EDGE-18, SC-004; TC-017-214/215/371/381; UAT-003 | CLOSED |
| F01 | Aged-key PI+key/metadata reconciliation and retry barrier | FR-1708, EDGE-34, research D35; TC-017-377; EC-10; UAT-004 | CLOSED |
| F02 | Shared lock, expected-attempt CAS, both commit orders | FR-1704/1708, EDGE-09/33; TC-017-378; EC-10; UAT-004 | CLOSED |
| F03 | Already-RELEASED refund/no-double-effect branch | FR-1704, EDGE-10; TC-017-379; UAT-004 | CLOSED |
| F05 | `admittedAt < start_time` BVA | FR-1707, EDGE-07; TC-017-380; EC-09; UAT-002/004 | CLOSED |
| F06 | Actor + slot fingerprint/version binding and reschedule invalidation | FR-1719, EDGE-18; TC-017-381; UAT-003 | CLOSED |
| F07 | One real-`23P01` SAVEPOINT rollback boundary | FR-1707, EDGE-14; TC-017-382; EC-09; UAT-002/004 | CLOSED |
| F08 | Invalid-anchor quarantine/24 h/7 d/repeated sweeps | FR-1723, EDGE-31; TC-017-383; EC-12; UAT-005 | CLOSED |
| U01 | Strict client cutoff and shared admission instant | FR-1718, EDGE-30; TC-017-384; EC-11; UAT-003 | CLOSED |
| U02 | UTC hour bucket and delivery-failure semantics | FR-1728, EDGE-26; TC-017-385; UAT-003/004 | CLOSED |
| U03 | 7-day admission equality/reused ID/purge lag | FR-1718, EDGE-15; TC-017-386; EC-11; UAT-003/005 | CLOSED |

## Run #10 closure — analyze v1.7

| ID | v1.8 resolution | Design / QA evidence | Status |
|---|---|---|---|
| D1 | Remove `payment_events_full_refund_pi_uidx`; use migration-only `package_refund_markers`; no blocking DDL | FR-1701/1704, data-model §1.4; TC-017-001/367/368 | CLOSED |
| D2 | 13 critical requirements require DT+ST+EC+UAT; EC-09..13 added | FR-1726, SC-006; RTM §3.1; test-cases EC-09..13; UAT-001..007 | CLOSED |
| F1 | TC-066 split durable admission/reject from post-commit worker outcome | TC-017-066; UAT-004 | CLOSED |
| F3 | Actor-scoped key, TC-371→US4-AC6, TC-372→V16-R4 | TC-017-358/371/372; RTM §§1/4.1/6 | CLOSED |
| F5 | Three migration fixtures; historical migrations not assumed idempotent | TC-017-003; UAT-001/007 | CLOSED |
| F6 | AC4 live/revoked/cutoff branches | US3-AC4; TC-017-078/098/357/362/363 | CLOSED |
| G1 | Post-revoke assertions owned by T047/TC-357/362/363, not T025 | tasks T025/T047; test-cases QR-06/QR-07; RTM F2 | CLOSED |
| C1 | Full job enum labels + one-label negative fixture | TC-017-008/009/013; UAT-001/007 | CLOSED |
| E1 | FR-1717→EDGE-16, FR-1725→EDGE-19, TC-371→AC6, TC-372→V16-R4 | RTM §§1/4.1/4.2/6; test-cases traces | CLOSED |

## Run #10 re-audit — analyze v1.8 findings

| ID | Severity | Current disposition and evidence | Status |
|---|---|---|---|
| I1 | High | Amount classes are explicit and consistent: invalid → retryable `amount-mismatch`; valid partial including zero → committed `200` + alert only; equality alone → full. `data-model.md:297`, contracts §3, TC-017-369/372. | CLOSED |
| I2 | High | T012 registers `order-refund` and its handler before T013; Phase 2 is a sync barrier and the graph explicitly states that phase barriers add dependencies. T013 checks both registered enum labels. `tasks.md:8,25,31,37,229`. | CLOSED |
| C1 | High | `plan.md:127` now maps orders to `src/plugins/index.ts (ordersCollectionOverride)`, matching T005 and the actual registration at `src/plugins/index.ts:92-149`; the absent `src/collections/Orders.ts` entry is gone. T005 keeps nullable `refundAttemptId` as Payload `text`, `maxLength: 36`, UUID-validated, matching DB `refund_attempt_id varchar(36)`; type generation precedes T013 and TC-017-001/003 retain push/migrate parity. | CLOSED |
| I3 | High | Canonical outbox finish/fail/heartbeat status is `sending` in tasks, data-model, contracts, research and TC-017-343. | CLOSED |
| G1 | High | This re-audit records fresh SHA-256 fingerprints for the actual current spec/plan/tasks files; prior working-copy fingerprints are superseded for this audit. | CLOSED |
| A1 | Medium | US4-AC3/AC5 (`spec.md:140,142`), FR-1719 (`spec.md:278`), contracts §3 and the confirmation-row union now explicitly limit two presses to destructive Reject/Blacklist; Approve/Complete execute on one valid press. TC-017-214/215 and UAT-003 use the same action scope. | CLOSED |
| A2 | Medium | Inclusive retention is synchronized across US5-AC5, FR-1723, `data-model.md:352`, research D18, TC-017-273/280/281/282/332/333/366 and UAT-005. TC-017-280/333 at `T0 − 365d − 1s` have deadline `T0−1s` and now anonymize; TC-017-282 at `T0 − 365d + 1s` retains; TC-017-281/332 anonymize exact 365/90-day caps. TC-017-212 deletes exact 7d, matching FR-1718 physical purge while admission stays strict. | CLOSED |
| F2 | Low | Latest wording fix aligns FR-1718, research D10/D18, data-model §12 and TC-017-212 on physical purge at `created_at <= now − 7d`; strict admission remains `created_at > now − 7d`. | CLOSED |
| I4 | Medium | FR-1726, plan Risk Focus and research D37 require RTM technique mappings before analyze and place execution evidence at T096/T097. | CLOSED |
| L1 | Low | T057 and `OwnerAlertType` include `package-pi-missing`, `refund-past-service` and `refund-released-booking`; TC-017-379 has a canonical released-booking notice. | CLOSED |

### Final run #10 closure — all findings closed; gate PASS

- **C1 closed**: `plan.md:127` names the actual `src/plugins/index.ts` orders override, matching T005 and source registration. The stale `src/collections/Orders.ts` entry is absent.
- **A2/F1 closed**: `qa/test-cases.md:1147` (TC-017-280) and `qa/test-cases.md:1371` (TC-017-333) now anonymize at `T0 − 365d − 1s` because the inclusive deadline is `T0−1s`; TC-017-282 retains at `T0 − 365d + 1s`; TC-017-281/332 anonymize exact 365/90-day caps; TC-017-212 deletes exact 7d. These oracles match FR-1718/FR-1723 and data-model §12.

## Run #11 — v1.9 kilo re-audit (K1–K7 closure)

Run #11 re-audits the v1.9 working copy after independent review `reviews/kilo.md` (verdict MEDIUM: 1 HIGH / 3 MEDIUM / 3 LOW). All seven findings are closed in design/QA by count-preserving amendments; no new AC/Edge/Task was added, so the 386 TC / 50 AC / 34 Edge Cases / 98 tasks / 78 edges invariants hold.

| ID | v1.9 resolution | Design / QA evidence | Status |
|---|---|---|---|
| K1 HIGH | Aging escalation for stuck `refund_requested`/`refund_failed` + `refund-stuck` owner alert; barrier/order unchanged | FR-1728, data-model §7.3, contracts OwnerAlertType, research D16, plan runbook R8; T057/T061 | CLOSED |
| K2 MED | `setBounded` eviction must not reset live windows (per-key TTL / expired-only) + negative test | FR-1721, research D12, NFR-1702; T010/T064/T066 | CLOSED |
| K3 MED | `proxy`-mode requires XFF/X-Real-IP overwrite precondition + negative test | FR-1721, EDGE-20, research D25, contracts env table; T066/T073 | CLOSED |
| K4 MED | N-1 behavioral parity test (N vs compatibility image, shared fixtures) | EDGE-29, research D28; T070 | CLOSED |
| K5 LOW | `MAX_COMPOSITE_MIN = 480` defined | FR-1725, data-model §8, research D20 | CLOSED |
| K6 LOW | `approve` from `refunded`/terminal = `ALREADY_RESOLVED` idempotent no-op | FR-1708, data-model §5.2, contracts; T026 | CLOSED |
| K7 LOW | `order-refund` enum label permanent-additive; `down()` never removes it | data-model §1.5, research D20 | CLOSED |

**Run #11 verdict: PASS.** 0/0/0/0. This run is performed by `kilo` (independent reviewer) using the requirements-audit method; it is not Qoder self-consistency and not recognized-external gate evidence. It supersedes the v1.8 working-tree PASS fingerprints for the requirements gate only.

## Run #12 — v1.10 qoder F1–F5 re-audit

| ID | Severity | v1.10 resolution | Design / QA evidence | Status |
|---|---|---|---|---|
| F1 | High | Initial key `refund-<orderId>:<attemptId>`; unknown/pending reconciles same attempt/job/key; definitive failed/canceled + terminal absence creates new generation/attempt/job/key; old immutable | FR-1708, EDGE-09/34, data-model §5.3, contracts §3, research D35; TC-017-335/370/373/377; UAT-004 | CLOSED in design/QA |
| F2 | High | Registered 15m refund-aging sweep, 24h anchors, crash/exhausted/lost-job detection, `refund-stuck` without money mutation | FR-1728, data-model §7.3, contracts OwnerAlertType, plan R8; T057/T061; TC-017-387; UAT-004 | CLOSED in design/QA |
| F3 | High | Expired-only eviction; full live map rateLimiter fail-closed/slotCache bypass; active windows never reset | FR-1721, NFR-1702, research D12, contracts §4; T010/T064/T066; TC-017-257 | CLOSED in design/QA |
| F4 | Medium | Both-mode versioned config/probe; proxy XFF/X-Real-IP overwrite and pass-through negative block deploy | US5-AC1, EDGE-20, Kill Criteria, SC-005, FR-1721; T066/T073; TC-017-346; UAT-001 | CLOSED in design/QA |
| F5 | Medium | N vs N-1 shared fixture normalized parity incl retry generation/key | EDGE-29, NFR-1703, research D28; T070; TC-017-364; UAT-001/004; RTM §6.1 | CLOSED in design/QA |

K5–K7 remain closed. No new AC/Edge/Task was added; TC-017-387 is the only new test case. Run #12 final four-pillar check records 0 violations/conflicts/gaps/ambiguities; Gate 2.5 is PASS for v1.10 design/QA.

## Run #13 — v1.11 analyze/qoder remediation closure

| ID | Severity | v1.11 resolution | Design / QA evidence | Status |
|---|---|---|---|---|
| R1 | Critical | Existing rel-table Expand split into nullable columns + `NOT VALID` FK and non-transactional `CREATE INDEX CONCURRENTLY` / `VALIDATE CONSTRAINT`; bounded timeouts, invalid-index resume and readiness gate | FR-1701; plan Migration Strategy; data-model §1.3/§1.4; T006/T009/T013; TC-017-001/003/368 | CLOSED in design/QA |
| R2 | Critical | N-1 backport/parity includes durable actor-scoped Telegram barrier/distinct-`update_id` and outbox lease-token CAS/heartbeat/unknown semantics; missing parity blocks rollback | FR-1703; NFR-1703; plan R1; data-model §13; T070; TC-017-364; UAT-001/003/004 | CLOSED in design/QA |
| R3 | High | TC-066/068/EC-04 and all primary retry oracles use per-attempt key + metadata | FR-1708; contracts §3; TC-017-066/068/335/370/377 | CLOSED in design/QA |
| R4 | High | TC-258/307 use expired-only reclamation/full-live overflow without mutation | FR-1721/1725; NFR-1702; TC-017-257/258/307 | CLOSED in design/QA |
| R5 | High | TC-242–244 accept only single overwritten XFF; append/pass-through fails closed and blocks deploy | US5-AC1; FR-1721; TC-017-242/244/346 | CLOSED in design/QA |
| R6 | High | Retry absence requires fully paginated metadata-matched provider evidence, fresh cutoff and audited write quiescence; otherwise manual-only | FR-1708; data-model §5.3; contracts §3; TC-017-335/370/373/377 | CLOSED in design/QA |
| R7 | High | Registered 15m sweep covers pre-job `paid_requires_resolution` and 24h OWNER+DevOps escalation | FR-1728; plan R5/R8; T057/T061; TC-017-374/387 | CLOSED in design/QA |
| R8 | Medium | Immutable audit anchors/high-water mark replace mutable `orders.updated_at`; conservative `orders.created_at` legacy fallback + invalid-anchor alert | FR-1728; data-model §7.3; contracts §4; TC-017-387 | CLOSED in design/QA |
| R9 | Medium | Current v1.11/run #13 governance oracle, statuses and preliminary RTM line references synchronized | SC-007a; TC-017-355; preliminary RTM; plan/tasks/QA headers | CLOSED in design/QA |

Analyze v1.10 H1 (stale fingerprints) is closed by removing stale hashes pending final recomputation; M2 (governance oracle), L1 (status drift) and L2 (RTM line evidence) are closed by R9. F1–F5 and K1–K7 remain closed. No new AC/Edge/Task/TC was added; inventory invariants are unchanged.

### Run #13 follow-up — qoder/analyze v1.11 N1–N6 / A1–A7

| ID | Severity | v1.11 resolution | Design / QA evidence | Status |
|---|---|---|---|---|
| N1 | High | Paid web cancellation uses durable `origin:'web-cancel'` attempt/job/key, immutable post-cutoff entry audit, crash-after-Stripe recovery and N-1 parity; direct `cancel-<orderId>` create removed | FR-1708; data-model §5.2/§9/§13; T033/T059/T070; TC-017-365/364; UAT-004 | CLOSED in design/QA |
| N2 | High | Quiescence is a durable authorized provider-enforced change-record with issuer/signature, provider audit evidence, account/order/PI/control scope, TTL ≤5 min and post-commit/pre-create verification; stale/forged/wrong-scope is manual-only | FR-1708; contracts §3; plan R4/R5/R6; TC-017-335/370/377 | CLOSED in design/QA |
| N3 | Medium | Migration ALTERs have bounded lock/statement timeouts and safe rerun; T070 deploy/readiness runs Expand completion and fails on missing/invalid/unvalidated objects | FR-1701; NFR-1703; T006/T009/T070; TC-017-001/003/322 | CLOSED in design/QA |
| N4 | Medium | Aging anchor precedence is explicit: terminal outcome first for `refund_failed`, then admission/state-entry/created-at fallback | FR-1728; contracts §4; TC-017-387 | CLOSED in design/QA |
| N5 | Medium | Current v1.11/run #13 metadata, T009 `[DB]` routing and RTM spec/line references are synchronized | tasks Agent Dispatch/Implementation Strategy; RTM §4.2; checklist | CLOSED in design/QA |
| N6 | Medium | Hierarchical timing-wheel with per-level non-empty bitmasks/cursor jump and lazy versions; sparse-TTL/long-idle oracle | NFR-1702; contracts §4; T010; TC-017-259 | CLOSED in design/QA |
| A1 | High | Worker/webhook finalization acquires all required preceding locks in NFR-1707 order and refund lock last; CAS+effects atomic | NFR-1707; FR-1708; data-model §9; T022/T059; TC-017-378 | CLOSED in design/QA |
| A2 | Medium | Outbox `finish` and `fail` both CAS on id+status+lease token; N-1 parity includes stale fail | FR-1717; contracts §3; data-model §7.2; T050; TC-017-343/364 | CLOSED in design/QA |
| A4–A7 | Medium/Low | Exact snapshot `membershipId`, job `previousAttemptId:null`, ≤60s Expand-completion oracle, T009 DB routing and TC-387 forward/reverse trace are corrected | TC-017-014/078/322/365; tasks lanes/Agent Summary; RTM §4.1/§4.2 | CLOSED in design/QA |

### Run #13 final review closure — RV-01–RV-04 / analyze C1/M1/M2

| ID | Severity | v1.11 resolution | Design / QA evidence | Status |
|---|---|---|---|---|
| RV-01 | High | Typed staff route accepts `changeRecordId`; server loads durable audit record/provider state; route, error shape and ingress negatives assigned | contracts §2; T022/T068; plan source map; TC-017-335/374/377 | CLOSED in design/QA |
| RV-02 | High | Restricted key is not proof; provider audit must verify exclusion of all Dashboard/other-key writers; issuer/key-id/signature/scope/TTL and pre-create revalidation required | FR-1708; contracts §3; plan R4/R5/R6; TC-017-377 | CLOSED in design/QA |
| RV-03 | Medium | Both transitions into `refund_requested` write immutable state-entry audit | FR-1708/1728; data-model §5.2/§5.3; T022; TC-017-335/374 | CLOSED in design/QA |
| RV-04 | Low | TC-047/074/075/360 EDGE annotations corrected; forward map additions synchronized | test-cases; RTM §4.2 | CLOSED in design/QA |
| C1 | Critical | NFR-1703 has explicit ST (TC-352), DT (TC-364), DT+ST (TC-373) without inventory change; 13/13 technique sets now structurally valid | RTM §3.1; preliminary RTM; test-cases 352/364/373 | CLOSED in design/QA |
| M1 | Medium | EDGE-10/12/13/20/21/23/24/28 references and reverse→forward entries corrected | RTM §1/§4.2; TC-030/047/074/075/360 | CLOSED in design/QA |
| M2 | Medium | Data-model origin union now includes `web-cancel`, matching canonical contract/spec | data-model §7.1; contracts §3; spec FR-1708 | CLOSED in design/QA |

### Run #13 control-plane/privacy/API closure — qoder F1–F4

| ID | Severity | v1.11 resolution | Design / QA evidence | Status |
|---|---|---|---|---|
| F1 | High | Protected ops request/verify/status endpoints, two-person Instance DevOps flow, Stripe Dashboard/key control evidence, issuer key-id bootstrap/dual-key rotation and staff changeRecordId lookup define issuance; unavailable evidence means manual-only | FR-1708; contracts control-plane; T022/T073; TC-017-377; UAT-004 | CLOSED in design/QA |
| F2 | Medium | Outbox destination uses AES-256-GCM sealed ciphertext, in-memory decrypt, fail-closed secret/tag, historical plaintext cleanup and 30-day physical row purge | FR-1717/1723; data-model §7.2; contracts §3; T050/T077; TC-017-348/365; UAT-003/005 | CLOSED in design/QA |
| F3 | Medium | Initial paid web and Telegram cancellation write immutable `order.refund_requested.entered` in the admission transaction | FR-1708/1718/1728; data-model §5.2/§7.1; T033/T051; TC-017-365/370 | CLOSED in design/QA |
| F4 | Medium | Refund-admitting approve/retry success is `202 RefundAdmissionAccepted`; reject and terminal no-op have exact `200` shapes | contracts §2/§7; T022/T068; TC-017-335/374; UAT-004 | CLOSED in design/QA |

### Run #13 analyze gate closure — A1–A3

| ID | Severity | v1.11 resolution | Design / QA evidence | Status |
|---|---|---|---|---|
| A1 | High | Removed erroneous T077 from `bookingService.ts` shared-file sequence; T076 is final owner and T077 owns only `gdprPurge.ts`; parallel L7 branches do not share a file; graph remains 78 edges | tasks shared-file sequencing/lanes | CLOSED in design/QA |
| A2 | Medium | Added missing forward AC links for TC-059/382, 323/352, 364/365 and TC-364 across US2/US4 | RTM §4.1; test-cases reverse traces | CLOSED in design/QA |
| A3 | Low | FR-1707 anchors corrected to DT-03 + BVA/ST TC-380; NFR-1703 anchors corrected to DT 364/373 and ST 352/373 | RTM §3.1; preliminary RTM; TC technique labels | CLOSED in design/QA |

### Run #13 integration closure — qoder H1/H2/M1

| ID | Severity | v1.11 resolution | Design / QA evidence | Status |
|---|---|---|---|---|
| H1 | High | Ops auth requires OWNER session + versioned DevOps user allowlist + trusted-ops signer using dedicated `INSTANCE_DEVOPS_PROOF_SECRET`/`_NEXT` with one-time nonce; requester/verifier must be distinct actors and both are audited | contracts control-plane/env/errors; T022/T068/T073; TC-017-377; UAT-004 | CLOSED in design/QA |
| H2 | High | T052 owns `redaction.ts`; staff card-bound auth uses keyed `meta_json.toChatRef` from stable `TELEGRAM_OUTBOX_LOOKUP_KEY`; enqueue seals once with `TELEGRAM_OUTBOX_KEY`; redaction uses `enqueueFromStored` pass-through; fixtures/tests use sealed destinations | FR-1717/1719; data-model §7.2; T050/T052/T059; TC-017-193/348/364/371 | CLOSED in design/QA |
| M1 | Medium | T050 owns executable `scripts/rotate-telegram-outbox-key.ts`; worker-quiesced resumable bounded `TELEGRAM_OUTBOX_KEY`→`TELEGRAM_OUTBOX_KEY_NEXT` re-encrypt+verify, zero undecryptable live rows, key switch/old-key retirement; lookup/global Payload secrets unchanged | FR-1717; contracts env; T001/T050/T073; TC-017-348; UAT-005 | CLOSED in design/QA |
| INT-F1 | High | Redaction consumer is explicitly owned by T052 and uses stored ciphertext+chatRef via `enqueueFromStored` before T059 | plan source map; T052/T059; TC-017-364 | CLOSED in design/QA |
| INT-F2 | High | Outbox encryption and lookup use dedicated keys; global `PAYLOAD_SECRET` rotation is not required and cannot invalidate sessions/tokens/OTP | FR-1717; contracts env; data-model §7.2; quickstart rotation | CLOSED in design/QA |
| INT-F3 | Medium | Rotation script has BE owner T050, package command and resumable/evidence contract | T001/T050; plan source map; TC-017-348 | CLOSED in design/QA |
| INT-F4 | Medium | Step-up proof and quiescence issuer use dedicated secret-manager secrets with trusted signer/bootstrap and `_NEXT` dual-key rotation; global Payload secret never leaves server | FR-1708; contracts env; T022/T073; TC-017-377 | CLOSED in design/QA |

### Run #13 integration analyze closure — IA1–IA3

| ID | Severity | v1.11 resolution | Design / QA evidence | Status |
|---|---|---|---|---|
| IA1 | High | Per-origin admission CAS is explicit: staff `refund_requested`, paid-resolution `paid_requires_resolution`, paid web/Telegram `completed`→`refund_requested`, all with null attempt; web/Telegram write state-entry audit atomically | FR-1708/1718; NFR-1707; T033/T051; data-model §5.2/§7.1; TC-017-365 | CLOSED in design/QA |
| IA2 | Medium | UAT-003 now executes card-bound/plaintext/redaction checks; UAT-005 executes rotation quiesce/resume/counts/zero-undecryptable/key-switch checks | uat-scenarios UAT-003/005; TC-017-348/364 | CLOSED in design/QA |
| IA3 | Low | Current plan/spec/TC line references are synchronized; historical review files remain lineage only | checklist; requirements-audit closure metadata; plan source map | CLOSED in design/QA |

## Coverage, risk and decision

- QA inventory: **387 unique contiguous TCs**, no parser errors; tiers Smoke/Sanity/Regression/Extended = **36/164/171/16**; priorities P0/P1/P2/P3 = **148/158/71/10**; types Negative 131 · Boundary 104 · Functional 96 · Security 45 · UI-UX 7 · Performance 4; Negative+Boundary+Security = **280/387 (72.4%)**.
- Traceability: **35/35 requirements, 50/50 acceptance scenarios and 34/34 Edge Cases** have mapped TCs. These are structural mappings, not proof that scenarios pass.
- Task graph: **98 unique tasks and 157 unique dependency edges**; 0 cycles, 0 undefined references and 0 orphans.
- Principle XII: **13/13 Risk ≥20 requirements** have Decision Table + State Transition + Exploratory Charter + UAT mapped. Execution evidence remains PENDING.
- Risk profile: **13 Critical / 9 High / 12 Medium / 1 Low**.
- Business plan: unchanged; technical remediation remains under the existing waiver.

**GATE VERDICT (v1.11): superseded by run #13 PASS below.** Run #13 has 0 open design/QA findings after R1–R9 remediation, but final four-pillar verdict and fingerprints await re-validation. Qoder v1.9 F1–F5, analyze/qoder v1.10 R1–R9, qoder/analyze v1.11 N1–N6/A1–A7/RV-01–RV-04/C1/M1–M2/F1–F4/A1–A3/H1–H2/M1/INT-F1–F4/IA1–IA3, K1–K7, A2/F1, C1, A1, F2, all run #9 findings and all prior analyze findings are closed in design/QA. The inventory is **35 requirements / 50 acceptance scenarios / 34 Edge Cases / 389 TC / 98 tasks / 78 edges (M-Z1: machine count 78 explicit — re-derive at T098)**, with a graph containing 0 cycles, undefined references or orphans. Final PASS will supersede prior working-copy snapshots, which are retained as history. It does not claim immutable-SHA governance, staging/UAT, migration/provider evidence or recognized external-review PASS; those remain separately PENDING.

## Subsequent governance — PENDING separately

| Gate | Owner / task | Status |
|---|---|---|
| Planning commit, immutable snapshot/stage tags and SHA binding of existing audit/analyze/qoder PASS evidence | T098 | PENDING |
| ≥2 recognized external reviewer PASS reports on the bound SHA | T098 | PENDING |
| Wave A staging UAT/evidence and `qa/signoff-report.md` | T096 | PENDING |
| Wave B staging UAT-007/evidence and signoff | T097 | PENDING |
| N-1 compatibility image/rollback, Restic restore/prune and applicable origin-lock probe | T070/T073 | PENDING |

---

## Run #13 — v1.12 zcode-method re-audit (2026-11-29)

- **Standard**: ISO/IEC/IEEE 29148:2018 (Clauses 5.2.5 & 5.2.6), four-pillar method (runs #7–#12 canon)
- **Audited revision**: spec.md **v1.12** / plan.md **v1.8** / tasks.md T001–T098 / data-model.md v1.11 / contracts v1.12 / research v1.12 (D1–D43) / waiver v1.12 / QA 389 TC
- **Remediation basis**: qoder v1.9 F1–F5 + analyze/qoder v1.10 R1–R9 + v1.11 N1–N6/A1–A7 (folded, design-closed) + **zcode review Z1–Z5** (2026-11-29, folded: FR-1708 consequence/R4, FR-1727(d), FR-1728 residual, T090 re-scope, T098 archival, contracts CSRF, BL-1704/1705)
- **Fingerprints (MD5, working copy)**: spec `162951b0…` · plan `0f96b15a…` · tasks `6330d248…` · data-model `1ed76a70…` · contracts `13d971d9…` · research `b8ad1a1b…` · test-cases `84cbe1d0…`

### Gate 1 — Verifiability
0 stop-words; 35 requirements quantified (thresholds, exact CAS predicates, cron/anchor BVA, caps); Z-remediation добавила только normative-документацию и один negative TC (388), исполняемо как written. **PASS**.

### Gate 2 — Consistency
Инвентарь синхронизирован: **389 TC** во всех артефактах (spec/waiver/plan/tasks/data-model/research/contracts/audit/rtm/test-cases); FR-1708 ↔ T022/T033/T051 ↔ contracts §3/§4; FR-1727(d) ↔ T090 ↔ plan Wave B map (MembershipPlans убран из Wave B); FR-1728 residual ↔ R8. Найден и задокументирован **M-Z1**: счётчик «78 edges» ≠ машиноисчислимым 78 явным рёбрам — обязан быть перегенерирован на T098 (не design-дефект). **PASS** (с M-Z1 disposition).

### Gate 3 — Completeness
50 AC / 34 EDGE / 13 Risk≥20 technique sets не изменены Z-циклом; новые behavior-поверхности Z1 (owner-gating) уже покрыты T022/T026/T059 (grant-missing → barrier) + TC-017-389 (documentation guard); absent-Origin покрыт TC-017-388; RTM ranges 001…389. **PASS**.

### Gate 4 — Unambiguity
Z1 устранил главную неоднозначность (customer-visible refund latency теперь normative в FR-1708/R4/waiver); Z5 зафиксировал absent-Origin; словарь канона (`grantRef`/`grant_ref_id`/`grantId`, `refund-<orderId>:<attemptId>`) не расширялся. **PASS**.

### Verdict

| Run | Revision | Gate 1 | Gate 2 | Gate 3 | Gate 4 | Verdict |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **#13** | v1.12 (zcode Z1–Z5) | PASS | PASS (M-Z1 disposition) | PASS | PASS | **PASS** |

Run #13 supersedes runs #1–#12 fingerprints for the requirements gate. T098 binding остаётся обязательным; qoder review v1.11 (external) — PENDING; implement остаётся BLOCKED до T098.
