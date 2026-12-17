# Requirements and Risk Traceability Matrix — 020

**Status**: DRAFT; links below are planned coverage, not executed or fully
specified test evidence. PRs, commits and defects are `[PENDING]` for every
row. Scores are estimates from [preliminary RTM](./preliminary-rtm.md).

| Requirement | Risk | Task | Planned test | PR / defect |
|---|---:|---|---|---|
| FR-020-01 | 20 | T013 | TC-020-001 | PENDING |
| FR-020-02 | 20 | T004 | TC-020-002 | PENDING |
| FR-020-03 | 16 | T005 | TC-020-003 | PENDING |
| FR-020-04 | 12 | T006 | TC-020-004 | PENDING |
| FR-020-05 | 20 | T007 | TC-020-005 | PENDING |
| FR-020-06 | 20 | T008 | TC-020-006 | PENDING |
| FR-020-07 | 12 | T009–T011 | TC-020-007 | PENDING |
| FR-020-08 | 16 | T012 | TC-020-008 | PENDING |
| FR-020-09 | 20 | T014 | TC-020-009 | PENDING |
| FR-020-10 | 16 | T016, T017, T020 | TC-020-010 | PENDING |
| FR-020-11 | 16 | T016, T018 | TC-020-011 | PENDING |
| FR-020-12 | 12 | T021 | TC-020-012 | PENDING |
| FR-020-13 | 9 | T022 | TC-020-013 | PENDING |
| FR-020-14 | 9 | T023 | TC-020-014 | PENDING |
| FR-020-15 | 16 | T015, T016, T019 | TC-020-015 | PENDING |
| NFR-020-01 | 20 | T004, T008, T025 | TC-020-016 | PENDING |
| NFR-020-02 | 16 | T019, T020 | TC-020-017 | PENDING |
| NFR-020-03 | 15 | T024 | TC-020-018 | PENDING |
| NFR-020-04 | 12 | T003, T027 | TC-020-019 | PENDING |

## NFR traceability and Level 1 evidence

| NFR | Method / instrument | Threshold | Raw evidence | Status |
|---|---|---|---|---|
| 01 | Concurrent and fault-injection integration / Vitest + isolated PG | Zero protected-interval conflicts and zero missing/duplicate eligible rewards in specified cases | PENDING | PENDING |
| 02 | Simulated provider failures and operator inspection | Every specified failure observable; unknown held without resend; event within 60 seconds when DB available | PENDING | PENDING |
| 03 | Old/new reader and worker compatibility; scratch migration | No public contract regression or premature unsafe activation in specified version combinations | PENDING | PENDING |
| 04 | Sequential HTTP samples / existing project tooling or documented script | p95 < 50 ms; exactly 1,000 successful samples under spec profile | PENDING | PENDING |

## Risk ≥20 technique trace

The decision (`DT`), state-transition (`ST`) and exploratory (`EX`) IDs below
are specified in [test cases](./test-cases.md#critical-risk-decision-and-transition-coverage);
UAT IDs are in [UAT scenarios](./uat-scenarios.md). This is planned design
coverage, not a passing test result or signed UAT.

| Requirement | Decision cases | State transitions | Charter | UAT |
|---|---|---|---|---|
| FR-020-01 | DT-01-A–E | ST-01-A–B | EX-01 | UAT-020-01 |
| FR-020-02 | DT-02-A–D | ST-02-A–B | EX-02 | UAT-020-02 |
| FR-020-05 | DT-05-A–D | ST-05-A–B | EX-05 | UAT-020-03 |
| FR-020-06 | DT-06-A–D | ST-06-A–B | EX-06 | UAT-020-03 |
| FR-020-09 | DT-09-A–D | ST-09-A–C | EX-09 | UAT-020-04 |
| NFR-020-01 | DT-02-A–D, DT-06-A–D | ST-02-A–B, ST-06-A–B | EX-02, EX-06 | UAT-020-02, UAT-020-03 |

Migration version, interruption and recovery design cases are
TC-020-018-A–J. Fixture code, exact runner adapters, applicable numeric
boundaries beyond the explicitly enumerated cases, actual execution and
independent review remain pending. Do not mark ISO coverage, environment
safety or QA sign-off complete from these tables. Never run the existing
broad-reset/cleanup helpers on shared data.
