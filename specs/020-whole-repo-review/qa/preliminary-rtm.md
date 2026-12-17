# Preliminary Requirements Traceability Matrix — 020

**Status**: draft; requirements audit passed after clarification. This is a test-design input,
not evidence that any test ran. Impact and probability are subjective 1–5
planning estimates, not measured production incident rates. Risk = impact ×
probability. Levels denote proposed verification, not existing tests.

Technique key: **C** = decision table, state transitions, exploratory charter,
UAT; **H** = seven-point boundary-value analysis where numeric boundaries
apply, negative cases and failure simulation (otherwise equivalent relevant
boundary partitions); **M** = equivalence partitions and basic negative cases.

| Req ID | Requirement | Impact | Prob. | Risk | Techniques | Planned verification level |
|---|---|---:|---:|---:|---|---|
| FR-020-01 | External database selection fails closed | 5 | 4 | 20 | C | Configuration matrix, isolated integration |
| FR-020-02 | Concurrent protected booking intervals | 5 | 4 | 20 | C | Concurrent isolated DB integration |
| FR-020-03 | Shop-local booking date | 4 | 4 | 16 | H | Unit and booking/reschedule integration |
| FR-020-04 | Exclude only the moving reservation | 3 | 4 | 12 | M | Isolated DB integration |
| FR-020-05 | Verified customer identity association | 5 | 4 | 20 | C | Auth boundary and visit-close integration |
| FR-020-06 | Recoverable idempotent referral rewards | 5 | 4 | 20 | C | Failure-injection and replay integration |
| FR-020-07 | Existing and reissued passes remain updatable | 4 | 3 | 12 | M | Wallet protocol integration and authorization |
| FR-020-08 | Every protected evidence read audited or denied | 4 | 4 | 16 | H | API access and audit-failure tests |
| FR-020-09 | Populated rollback refuses before DDL | 5 | 4 | 20 | C | Scratch DB migration integration |
| FR-020-10 | Order access email and operator alert | 4 | 4 | 16 | H | Transport integration, public contract, alert observation |
| FR-020-11 | Consented rebook and review emails | 4 | 4 | 16 | H | Job integration and failure injection |
| FR-020-12 | Availability error versus empty result | 3 | 4 | 12 | M | Component and API contract |
| FR-020-13 | Network failures in account forms | 3 | 3 | 9 | M | Component and accessibility |
| FR-020-14 | Russian and English booking-management UI | 3 | 3 | 9 | M | Locale and browser/component |
| FR-020-15 | Uncertain send holds pending reconciliation | 4 | 4 | 16 | H | Delivery state and lost-response integration |
| NFR-020-01 | Zero interval conflicts and reward defects in tests | 5 | 4 | 20 | C | Concurrent and replay integration |
| NFR-020-02 | Observable failure and operational disposition | 4 | 4 | 16 | H | Failure injection, operator workflow and indefinite hold |
| NFR-020-03 | Public contract and N/N-1 data compatibility | 5 | 3 | 15 | H | Contract and old/new version migration tests |
| NFR-020-04 | Availability p95 below 50 ms | 4 | 3 | 12 | M, load measurement | Synthetic warm-cache HTTP regression benchmark |

All verification is **PENDING**. C-level UAT is prospective and requires a
real authorized participant; it must not be manufactured from static review.
Each finding F-01–F-15 corresponds to FR-020-01–FR-020-15 respectively;
these IDs do not imply that the finding has already been reproduced.
