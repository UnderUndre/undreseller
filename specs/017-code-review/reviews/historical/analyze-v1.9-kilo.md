# SpecKit Analyze: 017-code-review v1.9

**Reviewer**: kilo (independent analyze-method re-run on v1.9; supersedes analyze v1.8 for the analyze gate only)  
**Reviewed at**: 2026-11-28T08:30:00Z  
**Commit**: `814a55bf06830dfd77c227bdb84da95db3392577` (base commit; feature artifacts remain working-copy and are not yet SHA-bound)  
**Artifacts**: `spec.md` v1.9, `plan.md` v1.5, `tasks.md` T001–T098, `data-model.md` v1.9, `contracts/remediation-contracts.md` v1.9, `research.md` D1–D38, `quickstart.md` v1.9, `requirements-audit.md` run #11 PASS, QA inventory/RTM/UAT/regression artifacts, `business-plan-waiver.md` v1.9, `checklists/requirements.md` v1.9, `.specify/memory/constitution.md` v1.10.1, prior `reviews/analyze.md` v1.8 and `reviews/qoder.md` v1.8 (lineage)  
**Current input fingerprints (v1.9)**: `spec.md` `f8788e8cd03402aef486180c0a1e2d2934be99486232a38ffa56306da87fd245`; `plan.md` `9e242fad77b36d95bc21b9008414c8f16714fe2b454f0f4d75eaec58623b72f7`; `tasks.md` `2887d4c8a518b38a3c1baa8c6ede9eb7b8c375bfd8a9a96c4ff1d34a018b87a4`; `data-model.md` `a9a112d77e86ec0632b8a348c257473fb6937dfe5f784cdd1eeab71e736c8c02`; `requirements-audit.md` (run #11); `qa/test-cases.md` (Agent C inventory, 386 TC)  
**Prerequisite deviation**: `.specify/scripts/powershell/check-prerequisites.ps1` is absent; `FEATURE_DIR` was resolved from the user's explicit path. Machine revalidation confirmed **35 requirements / 50 acceptance scenarios / 34 Edge Cases / 386 TC / 98 tasks / 157 unique edges**, with **0 cycles, 0 undefined references and 0 orphans**. No source/test file, feature artifact other than this report, git ref, tag, migration, provider, staging environment or UAT result was changed or executed. Only this review file is written.  
**Status note**: the v1.8 `analyze PENDING`/`PASS` labels in the read-only artifacts describe their pre-v1.9 state. This report supersedes the analyze gate for v1.9 only; it does not grant T098 governance, external-review, execution or UAT approval, and it is not Qoder self-consistency nor recognized-external evidence.

## Findings

**0 findings.**

| ID | Category | Severity | Location(s) | Summary | Recommendation |
|---|---|---|---|---|---|

## v1.9 re-run (kilo) — findings

**0 findings.** Independent `kilo` re-run of the analyze method on the v1.9 working copy (post K1–K7). Cross-artifact consistency, requirement→task coverage, constitution alignment and metrics re-validated; counts unchanged (386 TC / 50 AC / 34 Edge Cases / 98 tasks / 157 edges; 0 cycles / 0 undefined / 0 orphans). K1–K7 are folded into existing FRs/EDGEs/tasks (no new AC/Edge/Task), so the coverage table below is unchanged.

| ID | Category | Severity | Location(s) | Summary | Status |
|---|---|---|---|---|---|
| K1 | Ops/finality | closed | FR-1728, data-model §7.3, T057/T061 | Stuck-refund aging + `refund-stuck` alert | closed |
| K2 | DoS | closed | FR-1721, research D12, T010/T064/T066 | Eviction must not reset live windows | closed |
| K3 | Spoofing | closed | FR-1721, EDGE-20, research D25, T066/T073 | proxy-mode XFF overwrite precondition | closed |
| K4 | DR/N-1 | closed | EDGE-29, research D28, T070 | N-1 behavioral parity test | closed |
| K5 | Consistency | closed | FR-1725, data-model §8 | `MAX_COMPOSITE_MIN = 480` defined | closed |
| K6 | Edge | closed | FR-1708, data-model §5.2, T026 | approve from terminal = ALREADY_RESOLVED | closed |
| K7 | Schema | closed | data-model §1.5 | order-refund label permanent-additive | closed |

This kilo re-run is independent content analysis; it is not Qoder self-consistency and not recognized-external gate PASS evidence.

## Prior Finding Closure

“Closed” below means design/QA closure only, not implementation, test execution, staging/UAT or governance approval.

### Requirements-audit run #9 — 14/14 closed

| Finding | Current evidence | Result |
|---|---|---|
| V01 | FR-1717, EDGE-16, contracts §3/§4, TC-017-375, EC-08, UAT-003 | Closed |
| V02 | FR-1708 finality table, EDGE-33, data-model §5.3, TC-017-376, EC-10 | Closed |
| C03 | US3-AC4, FR-1709, SC-003, TC-017-078/098/357/362/363 | Closed |
| C04 | US4-AC5, EDGE-18, SC-004, TC-017-214/215/371/381 | Closed |
| F01 | FR-1708, EDGE-34, research D35, TC-017-377, EC-10 | Closed |
| F02 | Shared refund lock, expected-attempt CAS, TC-017-378 | Closed |
| F03 | US2-AC1, FR-1704, EDGE-10, TC-017-379 | Closed |
| F05 | `admittedAt < start_time`, EDGE-07, TC-017-380, EC-09 | Closed |
| F06 | Actor + slot/version binding, EDGE-18, TC-017-371/381 | Closed |
| F07 | One SAVEPOINT, EDGE-14, TC-017-382, EC-09 | Closed |
| F08 | EDGE-31, TC-017-383, EC-12, UAT-005 | Closed |
| U01 | FR-1718, EDGE-30, TC-017-384, EC-11 | Closed |
| U02 | FR-1728, EDGE-26, TC-017-385 | Closed |
| U03 | FR-1718, EDGE-15, TC-017-386, EC-11 | Closed |

### Analyze v1.7 — 9/9 closed

| Finding | Current evidence | Result |
|---|---|---|
| D1 | `package_refund_markers`; no `payment_events` DDL; TC-017-001/367/368 | Closed |
| D2 | RTM §3.1 maps all 13 Risk ≥20 requirements to DT+ST+EC+UAT | Closed structurally; execution remains T096/T097 |
| F1 | TC-017-066 separates durable admission/reject from worker outcome | Closed |
| F3 | TC-017-358 actor key; TC-017-371→US4-AC6; TC-017-372→V16-R4 | Closed |
| F5 | TC-017-003 has separate fresh/push/aligned fixtures | Closed |
| F6 | US3-AC4 live/revoked/cutoff branches | Closed |
| G1 | T025 no longer owns post-revoke assertions; T047 follows T028/T033 | Closed |
| C1 | TC-017-008/009/013 compare both full enum-label sets and one-label negative | Closed |
| E1 | FR-1717→EDGE-16, FR-1725→EDGE-19, TC-371→AC6, TC-372→V16-R4 | Closed |

### Analyze v1.8 pre-final findings — 9/9 closed

| Finding | Current evidence | Result |
|---|---|---|
| I1 | Explicit invalid / valid-partial / exact-full amount classes in `data-model.md:297`, contracts §3 and TC-017-369/372 | Closed |
| I2 | T012 registers `order-refund` and its handler before T013; Phase 2 is a sync barrier; graph phase barriers add ordering dependencies | Closed |
| C1 | T005 uses `ecommercePlugin.orders.ordersCollectionOverride`; `plan.md:120` names `src/plugins/index.ts (ordersCollectionOverride)`; nullable `refundAttemptId` is Payload `text`, `maxLength: 36`, UUID-validated and matches DB `varchar(36)`; type generation precedes T013 | Closed |
| I3 | Canonical outbox finish/fail/heartbeat status is `sending` in tasks, data-model, contracts, research D23 and TC-017-343 | Closed |
| G1 | Requirements-audit run #10 fingerprints exactly match the current spec/plan/tasks files listed above | Closed |
| A1 | Only destructive Reject/Blacklist require two presses; Approve/Complete require one valid press across spec, contracts, TC and UAT-003 | Closed |
| A2 | Retention is inclusive at `now >= deadline`: TC-017-280/333 at `T0−365d−1s` have deadline `T0−1s` and anonymize; TC-017-282 at `T0−365d+1s` retains; TC-017-281/332 anonymize exact 365/90-day caps; TC-017-212 physically deletes exact 7d while admission stays strict `created_at > now−7d`; FR-1718, research D10/D18, data-model §12 and UAT-005 agree | Closed |
| I4 | RTM technique mappings are pre-analyze; execution evidence is assigned only to T096/T097 in FR-1726, plan Risk Focus and research D37 | Closed |
| L1 | T057 and `OwnerAlertType` include `package-pi-missing`, `refund-past-service` and `refund-released-booking`; TC-017-379 has the canonical released-booking notice | Closed |

### Qoder v1.8 recheck — 2/2 closed

| Finding | Current evidence | Result |
|---|---|---|
| F1 HIGH | TC-017-332 exact 90d is anonymized inclusively; TC-017-333 and TC-017-280 at 365d−1s pre-deadline fixtures now anonymize because their inclusive deadlines are `T0−1s`; TC-017-282 retains at 365d+1s; TC-017-281 anonymizes exact 365d | Closed |
| F2 LOW | TC-017-212 now physically deletes at exact 7d; FR-1718, research D10/D18 and data-model §12 explicitly use inclusive physical purge `created_at <= now−7d`; strict admission remains unchanged | Closed |

The current qoder v1.8 self-consistency PASS and the historical MEDIUM verdict are review lineage only; neither is recognized external gate PASS evidence.

## Coverage Summary

| Requirement Key | Has Task? | Task IDs | Notes |
|---|---|---|---|
| FR-1701 | Yes | T006, T007, T013, T014 |  |
| FR-1702 | Yes | T005, T006, T013, T032 |  |
| FR-1703 | Yes | T004, T006, T013, T046, T070 |  |
| FR-1704 | Yes | T015–T017, T020, T024–T026, T033, T047 |  |
| FR-1705 | Yes | T016, T020, T025, T047 |  |
| FR-1706 | Yes | T021, T023, T026, T045 |  |
| FR-1707 | Yes | T018, T019, T047 |  |
| FR-1708 | Yes | T012, T017, T021, T022, T026, T051, T059, T070 |  |
| FR-1709 | Yes | T027–T033, T046, T047, T051 |  |
| FR-1710 | Yes | T031, T047 |  |
| FR-1711 | Yes | T011, T034–T036, T047 |  |
| FR-1712 | Yes | T027, T029, T030, T046 |  |
| FR-1713 | Yes | T039–T042, T048, T049 |  |
| FR-1714 | Yes | T006, T037, T038, T048 |  |
| FR-1715 | Yes | T031, T032, T034 |  |
| FR-1716 | Yes | T043, T044, T049, T067 |  |
| FR-1717 | Yes | T050, T057, T058, T072 |  |
| FR-1718 | Yes | T012, T022, T051, T053, T059, T077 |  |
| FR-1719 | Yes | T052–T054, T059, T072 |  |
| FR-1720 | Yes | T055, T056, T060 |  |
| FR-1721 | Yes | T062–T066, T073, T096 |  |
| FR-1722 | Yes | T074–T076, T081 |  |
| FR-1723 | Yes | T017, T022, T057, T077, T082, T096 |  |
| FR-1724 | Yes | T078–T080, T083 |  |
| FR-1725 | Yes | T084–T086 |  |
| FR-1726 | Yes | T001, T002, T008, T009, T012, T013, T045, T071, T073, T094, T096, T097 |  |
| FR-1727 | Yes | T001, T088–T091 |  |
| FR-1728 | Yes | T026, T057, T058, T061 |  |
| NFR-1701 | Yes | T084, T085, T087 |  |
| NFR-1702 | Yes | T010, T064, T066, T086 |  |
| NFR-1703 | Yes | T007, T013, T014, T070, T073, T096 |  |
| NFR-1704 | Yes | T024–T026, T046–T049, T068, T071, T081–T083, T092, T094 |  |
| NFR-1705 | Yes | T001, T003 |  |
| NFR-1706 | Yes | T069, T093, T096–T098 |  |
| NFR-1707 | Yes | T012, T018, T022, T028, T033, T047, T051, T053, T059 |  |

## Constitution Alignment Issues

None. Principle X is design-compliant: additive nullable columns/new tables, no blocking `payment_events` DDL, and guarded scratch-only `down()`. Principle XII structural coverage is complete; execution remains separate. Principles VI/VII/IX governance remains PENDING under T098 and is not represented as a design violation or a PASS here.

## Commercial / Business Plan Alignment

- Plan files loaded: feature `business-plan-waiver.md`; no applicable local business-plan file was found.
- Focus/hard laws checked: zero commercial delta; no new SKU, price, packaging, provider, brand surface or runtime dependency.
- Findings: none. **Business plan: unchanged.**

## Unmapped Tasks

None identified. T003/T010/T012/T068/T069/T087/T092/T093/T095/T098 map through NFR, QA, security, operations or governance obligations.

## Metrics

- Total Requirements: **35** (28 FR + 7 NFR)
- Total Tasks: **98** (T001–T098)
- Structural requirement coverage: **100% (35/35)**
- Acceptance scenarios: **50/50**
- Edge Cases: **34/34**
- QA inventory: **386 unique contiguous TC**; tiers 36/164/170/16; priorities 147/158/71/10; types 95/131/104/45/7/4
- Critical technique sets: **13/13**
- Dependency Graph: **157 unique edges, 0 cycles, 0 undefined refs, 0 orphans**
- Ambiguity count: **0**
- Duplication count: **0**
- CRITICAL count: **0**
- HIGH count: **0**
- MEDIUM count: **0**
- LOW count: **0**

## Subsequent Governance — PENDING Separately

| Gate | Owner / task | Status |
|---|---|---|
| Planning commit, immutable snapshot/stage tags and SHA binding | T098 | PENDING |
| At least 2 recognized external reviewer PASS reports on the bound SHA | T098 | PENDING |
| Wave A staging UAT/evidence and `qa/signoff-report.md` | T096 | PENDING |
| Wave B staging UAT-007/evidence and signoff | T097 | PENDING |
| N-1 compatibility image/rollback, Restic restore/prune and applicable origin-lock probe | T070/T073 | PENDING |

## VERDICT

```yaml
verdict: PASS
reviewer: kilo (analyze-method re-run)
reviewed_at: 2026-11-28T08:30:00Z
commit: 814a55bf06830dfd77c227bdb84da95db3392577
critical_count: 0
high_count: 0
medium_count: 0
low_count: 0
```

**Next**: content analysis is **PASS with 0 findings** on v1.9 (kilo re-run; supersedes analyze v1.8 for the analyze gate). T098 must still bind the current v1.9 artifacts to an immutable planning SHA and obtain at least two distinct recognized external reviewer PASS verdicts on that SHA before `/speckit.implement`. T096/T097 execution and UAT remain later, separate gates.
