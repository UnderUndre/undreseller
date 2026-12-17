# Regression Suites — 020

**PENDING**. Durations below are budgets, not measured runtimes. If a suite
exceeds its budget, split or optimize it without silently dropping cases.

| Suite | Budget | Planned tests / gate |
|---|---|---|
| Smoke | ≤15 min | TC-020-001 plus focused 002, 010, 012 and 015 fake-transport checks; failure blocks staging promotion. |
| Sanity | ≤45 min | Relevant 003–008 and 011–014, impacted 017 shared booking/email cases and locale/a11y checks. |
| Full regression | Before release / promotion | All 001–019, critical decision/state tables, 017 overlap, migration version matrix, security and authorized UAT. |

TC-020-019 uses the 60/60s limiter and 1,100 total sequential requests; it
cannot be assumed to fit the 15-minute smoke budget. Schedule it separately,
preserve the limiter and retain the complete raw latency sample.
