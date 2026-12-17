# Test Case Design — 020

**DRAFT / NOT EXECUTED**. All cases require an explicitly isolated synthetic
environment. Each case seeds its own data and cleans up only its own fixtures;
never clean or mutate a shared database. Use fake transports and accounts.
`T` refers to [tasks](../tasks.md). The critical-risk tables below specify
decision, transition and exploratory cases with test oracles. They are
designs, not runnable tests: seed/API schemas, runner adapters, applicable
numeric limits and non-critical locale/contract details still require
implementation and review.

| ID / trace | Tier; technique | Data and action | Expected result |
|---|---|---|---|
| TC-020-001 / FR-01 / T013 | Smoke; decision table | External-required on/off × local, remote, malformed and unreachable DB configuration in isolated harness. | Required external mode never selects embedded; unreachable connection is surfaced; allowed local mode remains available. |
| TC-020-002 / FR-02 / T004 | Regression; state/concurrency | Resource A: booking 10:00–11:00 with 30m after-buffer; competitor 11:00–12:00 with zero buffer. Start concurrently. | At most one commits; no overlapping protected intervals. Reverse submission order and repeat. |
| TC-020-003 / FR-03 / T005 | Regression; boundary | Shop Europe/Moscow; offered start `2026-12-15T21:30:00Z`, local Dec 16. Book and reschedule through each supported path. | Date lookup uses Dec 16; the offered slot is not rejected merely due to UTC day. |
| TC-020-004 / FR-04 / T006 | Regression; EP | Move 10:00–11:00 to 10:30–11:30; run separately with and without a competing 11:00–12:00 booking. | Own overlap allowed when target otherwise free; competing overlap denied. |
| TC-020-005 / FR-05 / T007 | Regression; decision table | Verified user A books; guest claims user B separately; close synthetic visit. | A's order references A; guest cannot bind B; eligible downstream flows resolve A. |
| TC-020-006 / FR-06 / T008 | Regression; state/failure | Inject failure before first reward, between rewards and after both, then replay closure twice. | Each eligible party has exactly one reward; no eligible reward missing; no duplicate. |
| TC-020-007 / FR-07 / T009–T011 | Regression; negative | Issue old pass, reissue; authenticate/register on multiple devices and update each at least twice; revoke and retry. | Both authorized versions keep their tokens across updates before revocation; revocation works; plaintext absent from persistent data. Device/protocol behavior needs explicit fixture. |
| TC-020-008 / FR-08 / T012 | Regression; decision table | Authorized OWNER requests direct collection and dedicated endpoint; repeat with audit storage failing and unauthenticated caller. | Each protected read audited or denied; audit failure does not leak evidence; unauthorized read denied. |
| TC-020-009 / FR-09 / T014 | Regression; decision table | Populate each 018/019 migration-owned category separately in scratch DB; attempt down; add concurrent writer case. | Refuses before first destructive DDL and preserves data; writer cannot race check/drop. Empty case verified separately. |
| TC-020-010 / FR-10 / T016/T017/T020 | Regression; decision table | Order absent, accepted, definitive failure and unknown; compare public response; inspect admin log and configured/unconfigured Telegram. | Public response same; non-success event appears within 60s when DB available; configured outbox enqueue; no address/token in log/alert. |
| TC-020-011 / FR-11 / T016/T018 | Regression; state/failure | Email-only consent for rebook and review; fake transport accepts, fails definitively and times out. | Accepted only after provider acknowledgment; definitive failure visible; timeout follows unknown hold. |
| TC-020-012 / FR-12 / T021 | Sanity; EP | Mock 200 empty, 404, 429 and rejected fetch. | Only 200 empty produces empty/waitlist state; errors show retry, never empty result. |
| TC-020-013 / FR-13 / T022 | Sanity; negative | Reject registration and reset fetch independently. | Visible accessible error; retry available and submit not stuck. |
| TC-020-014 / FR-14 / T023 | Sanity; EP | Run cancellation and rescheduling success/error under `ru` and `en`. | Instructions, confirmation and error match selected locale. |
| TC-020-015 / FR-15 / T015/T016/T019 | Regression; state/failure | Fake provider accepts but drops response; run same job twice. | Unknown remains held; send count stays one until reconciled or verified idempotency makes retry safe. |
| TC-020-016 / NFR-01 / T004/T008/T025 | Regression; concurrency | Run TC-020-002 and TC-020-006 with synchronized workers and repeated fault points. | Zero double bookings and zero duplicate/missing eligible rewards for specified runs. |
| TC-020-017 / NFR-02 / T019/T020 | Regression; state | Fake timeout, no provider reconciliation and repeated worker execution. | Operator-visible unknown persists indefinitely; no retry or false accepted result. |
| TC-020-018 / NFR-03 / T024 | Extended; version matrix | Old/new app and worker versions against expanded scratch schema; before and after activation. | Old and new data remain readable; unknown handling stays disabled until old workers are drained; unsafe rollback refused. |
| TC-020-019 / NFR-04 / T003/T027 | Extended; quantitative | 1,000 synthetic bookings over 90 days; 100 warm-ups then 1,000 sequential 200 responses with one client respecting 60/60s. | 950th sorted HTTP latency <50ms; any non-200 invalidates run; retain raw samples, fixture and machine/cache settings. |

## Critical-risk decision and transition coverage

The following are **acceptance models**, not claims about existing internal
state names. Every table row is an independent case. The runner must record
the case ID, isolated target identity, revision and assertions; a setup error,
timeout or cleanup failure is a failed/inconclusive run, never a pass.

### Shared fixture and isolation contract

Use an explicitly authorized disposable PostgreSQL instance and separate
empty database per case. Prove the endpoint and database identity independently
before seeding; refuse to run if either is shared, production, missing or
ambiguous. Do not load project environment files or use broad-reset helpers.
Create the schema only via a separately approved isolated setup, and do not
run a migration from this design document. Test time is frozen at
`2026-12-15T00:00:00Z`, shop timezone `Europe/Moscow`; use synthetic IDs
generated per case and never real customer data.

Fixture **B**: one active resource R, service A duration 60 minutes with
30-minute after-buffer, service B duration 60 minutes with zero buffer; both
are offered on December 16 at the tested times. A starts 10:00 local, so its
protected interval is `[10:00,11:30)`; B uses its own buffer. When applicable
also create resource R2 with an identical schedule.
Fixture **I**: distinct verified account A, account B, guest and eligible
future booking, with server session mocked independently of submitted fields.
Fixture **V**: one paired referral, one first eligible completed visit and
independently observable referrer/referee reward source references. For fault
tests install exactly one deterministic fault hook per run.
Fixture **D**: separate disposable 018/019 schema, per-object synthetic rows,
an unrelated sentinel and a DDL recorder; run down only after explicit
authorization for that exact scratch target. Use independent worker
connections and a synchronization barrier for concurrency cases.

After each case, stop/await workers, close connections and remove only its
identified rows in FK-safe order, or dispose of its explicitly identified
scratch database under separately granted approval. Record failed cleanup;
never widen it to `TRUNCATE`, wildcard deletion or a shared database.

### Decision tables

| Case / trace | Conditions and action | Expected oracle |
|---|---|---|
| DT-01-A / FR-01 | External required; explicit embedded mode. | Startup/configuration fails; embedded factory calls = 0; no ready state. |
| DT-01-B / FR-01 | External required; remote URL valid; connect succeeds. | External connector called; ready only after connection; embedded factory calls = 0. |
| DT-01-C / FR-01 | External required; remote URL valid; connect refuses. | Failure surfaced; no ready state or embedded selection. |
| DT-01-D / FR-01 | External required; URL missing or malformed, as separate cases. | Both fail visibly before ready; no embedded selection. |
| DT-01-E / FR-01 | External not required; explicitly select local mode. | Local selection remains available; fake external connector not called. |
| DT-02-A / FR-02, NFR-01 | Fixture B; concurrent A 10:00 and B 11:00 on R, no injected faults. Run once per controlled arrival order. | Exactly one commit and one conflict; persisted protected intervals do not intersect. Unexpected infrastructure failure is inconclusive, not success. |
| DT-02-B / FR-02, NFR-01 | Fixture B; A 10:00, B 11:30 on R. | Both commit; intervals are adjacent and do not intersect. |
| DT-02-C / FR-02, NFR-01 | Fixture B; same actual time on R and R2. | Both commit; each remains attached to its own resource. |
| DT-02-D / FR-02, NFR-01 | Fixture B; B starts 11:29, 11:30 and 11:31 in separate pure interval cases. | Conflict at 11:29; no conflict at 11:30 and 11:31. Real booking-grid cases remain separate. |
| DT-05-A / FR-05 | Fixture I; server session is verified A; request claims B. | Persisted order associates A only; B receives no eligibility. |
| DT-05-B / FR-05 | Fixture I; guest supplies B's ID/email. | Booking retains guest behavior; no association or eligibility for B. |
| DT-05-C / FR-05 | Fixture I; server session is absent or unverified, independently. | No verified account association is inferred from submitted identity. |
| DT-05-D / FR-05 | Fixture I; verified A books and an eligible visit closes. | Order associates A; eligible review/referral checks resolve A. |
| DT-06-A / FR-06, NFR-01 | Fixture V; failure before first reward; recover twice. | Until recovery state is observable as non-success; after recovery exactly one eligible reward per side. |
| DT-06-B / FR-06, NFR-01 | Fixture V; fail between first and second reward; recover twice. | Same final oracle; partial state cannot be reported complete before both exist. |
| DT-06-C / FR-06, NFR-01 | Fixture V; fail after both writes before acknowledgement; replay twice. | Exactly one reward per source reference, no duplicate; completion follows successful reconciliation. |
| DT-06-D / FR-06, NFR-01 | Fixture V; two workers start the same eligible closure concurrently. | After both settle/recovery, one eligible reward per side and no duplicate closure effect. |
| DT-09-A / FR-09 | Fixture D; seed each inventoried migration-owned table or meaningful column independently. | Down refuses before first destructive DDL; that data and unrelated sentinel remain unchanged. |
| DT-09-B / FR-09 | Fixture D; no migration-owned data, all dependencies inventoried, no writers; separate explicitly authorized scratch down. | Down completes only on this approved empty target; unrelated sentinel remains; forward restoration is independently checked. |
| DT-09-C / FR-09 | Fixture D; concurrent writer synchronized between preflight and attempted DDL. | Writer exclusion holds through DDL or down refuses before DDL; no committed data lost. |
| DT-09-D / FR-09 | Fixture D; unknown dependency or exclusion cannot be acquired. | Down refuses before DDL; no data or schema loss. |

### State-transition cases

| Case / trace | Initial model state → event → required observable state |
|---|---|
| ST-01-A / FR-01 | boot → successful required external connect → ready on external; no embedded initialization. |
| ST-01-B / FR-01 | boot → invalid configuration or failed external connect → explicit failed startup; never ready/fallback. |
| ST-02-A / FR-02, NFR-01 | free interval → winning contender commits → reserved; competing overlap → conflict without a second reservation. |
| ST-02-B / FR-02, NFR-01 | free adjacent interval → both valid contenders commit → two non-overlapping reservations. |
| ST-05-A / FR-05 | verified session A → booking → eligible visit closed → order/eligibility remains attributed to A. |
| ST-05-B / FR-05 | guest or unverified session → submitted B identifier → booking → no B association; client input cannot elevate identity. |
| ST-06-A / FR-06, NFR-01 | eligible paired referral → failure at either reward write → observable recoverable non-success → recovery → both rewards once. |
| ST-06-B / FR-06, NFR-01 | both rewards committed → lost acknowledgement/replay → complete with the same two rewards, no new grants. |
| ST-09-A / FR-09 | populated or uninspectable schema → preflight → refused; schema and rows unchanged. |
| ST-09-B / FR-09 | verified empty schema with writer exclusion → approved scratch down → completed; unrelated sentinel preserved. |
| ST-09-C / FR-09 | empty preflight with concurrent writer → exclusion retained or refusal → no unprotected check-to-drop interval. |

### Exploratory charters

Each charter uses its named fixture, a bounded 30-minute session, independent
synthetic data, and an observer-supplied seed. Record seed, actions, expected
and actual outcomes, sanitized evidence and unresolved questions. A charter is
not UAT and cannot replace the decision/transition cases.

| Charter | Trace / UAT | Explore and failure oracle |
|---|---|---|
| EX-01 | FR-01; UAT-020-01 | Vary absent, malformed and unreachable external configurations; fail on silent local selection or ready before successful required connection. |
| EX-02 | FR-02, NFR-01; UAT-020-02 | With B, vary both buffer directions, adjacency, resource and synchronized arrival; fail on overlapping persisted protected intervals or spurious conflict for valid adjacency. |
| EX-05 | FR-05; UAT-020-03 | With I, vary guest, unverified and verified sessions and mismatched submitted identities; fail on cross-account association or eligibility. |
| EX-06 | FR-06, NFR-01; UAT-020-03 | With V, interrupt before/between/after reward writes and replay concurrently; fail on false complete, missing eligible reward after recovery or duplicate grant. |
| EX-09 | FR-09; UAT-020-04 | With D, vary populated tables/columns, unknown dependencies and writer ordering; fail if refusal follows destructive DDL or unrelated/owned data disappear. |

UAT requires an actual authorized participant and separate recorded outcome;
the links above specify intended coverage only.

### Critical-risk case matrix

Every row is an independent planned case. Only run after the isolated test
environment is explicitly authorized and independently identified. For DB
cases use an empty, dedicated database and IDs generated for that case; record
the exact generated IDs, freeze time, reset fake transports and clocks, await
all workers, then remove only those IDs in foreign-key order. Capture assertion
results without tokens, addresses or raw customer information. A failed
cleanup is a failed run, not a reason to run a broader delete.

| Case / trace | Setup and action | Observable oracle |
|---|---|---|
| TC-020-001-A / FR-01 | In a process-isolated configuration test require external PostgreSQL, set explicit embedded mode, and call startup/selection with a fake connection factory. | Explicit configuration failure; neither embedded creation nor request serving occurs. |
| TC-020-001-B / FR-01 | Require external mode with a syntactically valid synthetic remote URL; fake the initial connection as `ECONNREFUSED`. | Startup fails with a surfaced connection error; no embedded fallback is created. |
| TC-020-001-C / FR-01 | Require external mode with missing and malformed URLs in separate process-isolated cases. | Both fail visibly, without embedded fallback or ready/serving state. |
| TC-020-001-D / FR-01 | Disable the external requirement and explicitly select local embedded mode in a fake/local-only test. | Existing intentional local selection remains supported. No external connection or shared persistent PGlite directory is touched. |
| TC-020-002-A / FR-02 | Seed resource R, service A 60 min with 30 min after-buffer, service B 60 min with zero buffer; freeze before future date. Synchronize contenders after availability, then submit A at 10:00 and B at 11:00. | At most one commits; inspect R's active reservations and their own protected intervals. Repeat with contender order reversed and distinct operation keys. |
| TC-020-002-B / FR-02 | Same fixture but submit B at 11:30, at the end of A's protected interval; no other reservations or injected faults. | Both commit. Verify neither actual nor protected intervals overlap. |
| TC-020-002-C / FR-02 | Same actual time on two different active resources with valid schedules. | The other resource does not become an artificial conflict. Inspect resource associations. |
| TC-020-005-A / FR-05 | Seed verified A and eligible paired referral; create booking through verified server session and close visit. | The persisted order customer relationship equals A's ID; downstream eligibility resolves A. Never infer identity from submitted email alone. |
| TC-020-005-B / FR-05 | Submit otherwise valid guest booking while supplying B's account ID in an untrusted request field. | Persisted order is not associated with B; no B reward or review eligibility is created. |
| TC-020-006-A / FR-06 | Seed one PAIRED referral and its first eligible closed visit; inject failure before first reward write; restart recovery twice. | Exactly one reward per eligible side by `referral:<redemptionId>:referrer` and `:referee`; no duplicates. |
| TC-020-006-B / FR-06 | Same seed; inject failure after first reward and before second, then recover twice. | Both sourceRefs have exactly one corresponding reward after recovery. Assert visit/referral state remains recoverable before recovery completes. |
| TC-020-006-C / FR-06 | Same seed; interrupt after both reward writes but before final acknowledgement; replay twice. | Still exactly one reward per sourceRef; no duplicate ledger or gift-card grants. Run separately for configured credit and money reward kinds. |
| TC-020-009-A / FR-09 | Isolated scratch schema with one migration-owned table row, one case per inventoried table; attempt that migration's down. | Refusal precedes any destructive DDL; schema, row count and synthetic content remain unchanged. |
| TC-020-009-B / FR-09 | For each inventoried migration-owned column, seed an otherwise populated parent row with a meaningful synthetic value; attempt down. | Refusal before DDL and that value remains intact. For secrets assert only presence/equality inside the harness, never print the value. |
| TC-020-009-C / FR-09 | Hold an isolated transaction attempting a writer concurrent with the preflight/down boundary; instrument ordering. | The writer cannot create populated data between an accepted check and destructive DDL; otherwise down refuses. Preserve all committed synthetic data. |
| TC-020-009-D / FR-09 | Empty scratch schema with independently verified dependencies and an approved isolated migration rehearsal. | Only then may down complete; unrelated data/schema remain intact and forward migration is rechecked. This is not authorization to run migration here. |

The existing `tests/int/helpers/reset003.ts` uses `TRUNCATE ... CASCADE`, and
`tests/helpers/seed-booking.ts` has email-pattern-wide cleanup. Neither is
case-scoped; **do not use either cleanup against shared or real data**, even
when synthetic fixture IDs are used. Build or adapt case-scoped cleanup and
review the entire test harness before running any suite. Existing setup also
loads environment files and the integration glob includes scratch DB
create/drop tests; isolation and explicit permission remain prerequisites.

### API, UI and role cases

All HTTP statuses and shapes are the static baseline in
[remediation contracts](../contracts/remediation.md). Use one independent fake
IP/cache key per case, and fake network/account boundaries; no real messages.

| Case / trace | Action | Observable oracle |
|---|---|---|
| TC-020-008-A / FR-08 | Authenticated OWNER reads seeded evidence via the dedicated endpoint. | 200, `Cache-Control: no-store`, exact seeded evidence; one attributable `dispute_evidence.read` audit event, with sanitized metadata. |
| TC-020-008-B / FR-08 | Repeat as OPERATOR, PERFORMER, customer and anonymous; inspect both direct collection read and dedicated endpoint. | No protected evidence is returned; dedicated endpoint returns 403. No success-shaped audit bypass is accepted. |
| TC-020-008-C / FR-08 | Force audit insert to fail on OWNER read; separately read nonexistent reservation as OWNER. | Audit failure never returns protected evidence; missing record returns 404 only after the missing-record audit succeeds. |
| TC-020-010-A / FR-10 | Invoke order-access action separately with absent order, successful fake acceptance, known failure and response-lost/unknown. | Same public `{ success: true }`; internal non-success recorded within 60 seconds after classification while DB is available; no raw address/token in log or alert. |
| TC-020-011-A / FR-11 | Use separate rebook and review fixtures with email-only consent; fake accepted, definite pre-dispatch failure and lost response. | Accepted is recorded only on acknowledgement; known failure remains visible; unknown is held and no second send follows sweep replay. |
| TC-020-012-A / FR-12 | For each booking grid and reschedule picker, mock availability 200 with `{ slots: [] }`, then separately 404, 429 and rejected fetch. | Only the 200-empty case shows genuine empty/waitlist UI. All failures show recoverable error and never empty/waitlist UI. |
| TC-020-012-B / FR-12 | Start with visible slots; select another date and return 429 or rejected fetch. Then retry with 200 and a different slot. | Stale slots cannot be selected as if valid for the failed date; retry displays only the new slot and clears the error. |
| TC-020-013-A / FR-13 | In registration and reset independently, submit valid synthetic input, reject fetch, then retry with a successful stub. | Accessible error is visible after rejection; submit remains usable; a successful retry clears error and follows the existing success flow. |
| TC-020-014-A / FR-14 | Run cancel/reschedule invalid link, expired token, empty slots, failed request and success under both locales. | Visible instructions, errors and confirmations match that locale's dictionary and interpolations; no raw translation key. GET does not consume tokens. |

These are reviewed test-design targets, not implemented tests or a claim that
all fixtures and decision tables across all 19 groups are complete.

## Atomic email and Wallet verification cases

These are designed cases, not executed tests; exact harness paths and fixture
schema still require implementation and review. For every case use a dedicated
synthetic operation and fake provider, reset counters and fake clock before the
case, and delete only that case's records after workers have stopped. Never
use a shared database, real recipient, production credentials or real provider.
Assert the persisted state through a separate connection after any simulated
restart. No case authorizes a database test in the current shared environment.

| Case | Setup / action | Independent expected observation |
|---|---|---|
| TC-020-015-A | Same operation key, two workers synchronized before claim; fake provider accepts. | One claim and one send; accepted persisted once; both workers finish without creating a second operation. |
| TC-020-015-B | Claim transaction fails before commit. | Zero network calls; no accepted or sent record; failure surfaced. |
| TC-020-015-C | Claim committed; kill worker before the fake provider is invoked; expire claim and restart. | Zero sends before crash, but state becomes unknown/hold; restart makes zero sends because absence of dispatch cannot be proven from persisted state. |
| TC-020-015-D | Fake provider accepts once then drops its response; restart worker and advance beyond lease and 24 hours. | Total send count remains one; unknown remains visible and held, not accepted or automatically retried. |
| TC-020-015-E | Fake provider accepts; fail result persistence after network dispatch, then restore DB and run recovery. | Original committed claim survives; no second send; recovery marks unknown and emits operator event after DB is available. |
| TC-020-015-F | Two distinct logical notification generations for the same reservation, each otherwise eligible. | Independent operation keys; one send per generation; replay of the first does not suppress the second. |
| TC-020-007-A | Use synthetic signing credentials and required test assets; build a pass and inspect the manifest and detached signature. | All source files appear with correct hashes; detached PKCS #7 signature validates against the test signing certificate. No real signing keys in fixtures or evidence. |
| TC-020-007-B | In an authorized simulator/device with valid test certificate, install two passes issued for the same reservation with distinct serials; register both and request two updates. | Both install and update independently with their original per-pass tokens; retain only sanitized pass IDs and observed results as evidence. |
| TC-020-007-C | Register two devices for one pass, update reservation and unregister one device. | Both receive the initial update; the remaining device still receives a subsequent update. Assert revoked credentials are denied on registration and update. |

Case C and the device/signature cases are protocol acceptance criteria; they
cannot be marked passing by a fake transport or a mocked zip signature alone.

The bounded exploratory charters and their risk/UAT trace appear above. Exact
seven-point values for other numeric bounds must come from actual enforced
constraints; do not invent maximums.

## Concrete fixtures and boundary partitions

- **Clock**: freeze the application clock at `2026-12-15T00:00:00.000Z` for
  TC-020-003 so the Dec 16 Moscow slot is future rather than a past-slot test.
  DST conversion itself remains 017 T085.
- **Identity**: independently seed synthetic OWNER, verified A, verified B and
  a guest; mock the verified session/trust boundary. Assert persisted order
  relationship by ID, never by client-supplied identity alone. Admin-only
  delivery logs are OWNER-readable under the current access guard.
- **Overlap seven-point table**: pure protected-interval checks with A ending
  11:00 plus 30 minutes after-buffer, B's before-buffer zero and starts
  `10:59`, `11:00`, `11:01`, `11:15`, `11:29`, `11:30`, `11:31`.
  First five conflict; last two are adjacent or later and do not conflict
  with A. Run grid-independent checks separately from the real 30-minute
  booking-grid integration cases.
- **Availability composite count**: baseline `MAX_ITEMS = 6`. For a valid
  service and valid synthetic product fixtures, test `items` counts
  `0, 1, 2, 3, 5, 6, 7`; the seventh is HTTP 422 with
  `COMPOSITE_TOO_LONG`. A count of zero uses the `service` fallback; other
  cases must satisfy existing add-on/payment rules before checking count.
- **Outcome decision table**: preflight missing key → known not dispatched;
  transport timeout or crash after dispatch → unknown/hold; acknowledged
  provider acceptance → accepted; 2xx malformed body, 5xx and 409 must be
  classified using the verified adapter/provider contract, not assumed
  definitely unsent. Run each as an independent seeded test.
- **Crash and retry**: inject process failure immediately before dispatch,
  after provider acceptance but before persistence, and after persistence;
  restart with the same operation ID. A potentially dispatched operation must
  never result in an automatic second send absent verified safe idempotency.
- **Rollback**: seed each object/column listed in
  [data-model.md](../data-model.md) separately, including columns on otherwise
  populated parent tables and `CASCADE` dependencies. Snapshot counts/schema,
  attempt guarded down under an isolated concurrent writer and verify no
  destructive DDL or data loss. Never log API key values.

These cases are not a claim that executable fixtures, every applicable
seven-point boundary, provider/device behavior or localized strings have been
implemented or verified.

## Migration compatibility and recovery cases

These are planned cases for T024 and the runbook in
[data-model.md](../data-model.md#per-entity-expandcontract-runbook). Use the
shared isolation contract; apply migrations only under separate authorization.

| Case | Setup / action | Required oracle |
|---|---|---|
| TC-020-018-A | N-1 and N readers/writers on expanded schema with gates off, legacy single-device and legacy email cases. | Both versions retain old observable behavior; no new state is activated. |
| TC-020-018-B | Interrupt each separately executed concurrent index build; inspect catalog on restart. | Invalid/incomplete index blocks phase progression; name existence alone is not success; no unapproved drop/rebuild. |
| TC-020-018-C | Backfill 101 synthetic registration rows with a 100-row maximum batch; crash before and after the first commit in separate runs. | Checkpoint and rows agree atomically; restart is idempotent and all eligible keys reconcile once. |
| TC-020-018-D | Attempt legacy registration/unregister, revocation and push while drain is incomplete; separately race N unregister with backfill. | Activation is blocked for any legacy writer; no unregistered device is resurrected and legacy/new projections reconcile before cutover. |
| TC-020-018-E | Email gate off with old sender present; drain all old senders using the tested queue handoff, enable the N bridge with reads still on legacy log, inject accepted-but-lost response and restart. | Gate cannot activate before drain; afterwards one send, operation and legacy log both show unknown, and no restart resends or labels unknown sent/failed. |
| TC-020-018-F | Restore an approved isolated application backup after synthetic operations, then inspect schema and opaque-ID relations. | Expected rows, constraints and relations match the recorded pre-backup snapshot; no secrets or raw PII in evidence. Toy-table restore alone is insufficient. |
| TC-020-018-G | After multi-device/email activation try to restart legacy writers/readers or perform populated down. | Restart/cutover is blocked or workers remain stopped; populated down refuses before DDL; new state remains available for forward recovery. |
| TC-020-018-H | During live dual-write and legacy reads, send synthetic accepted and definitively failed messages; separately create a `dispatching` claim and classify a timeout as unknown. | The linked operation/log pairs are respectively accepted/sent, failed/failed, dispatching/dispatching and unknown/unknown; the OWNER legacy reader displays each truthfully before read cutover. |
| TC-020-018-I | Inject a failure after each paired write and before commit, and separately lose the commit acknowledgement after provider acceptance; restart with a separate DB connection. | No partial pair commits. Pre-send transaction failure causes zero sends; post-send failure retains the durable claim and produces unknown/unknown on recovery. A committed accepted/sent pair remains accepted after a lost commit acknowledgement. No case resends. |
| TC-020-018-J | Exercise each legacy reader with expanded statuses and every sender kind; leave an N-1 sender or unresolved historical attempt active during bridge handoff. | Compatibility is proven before new statuses appear; an incompatible reader, bypassing sender, unresolved operation identity or unsafe queue handoff blocks activation and preserves queued work. |
