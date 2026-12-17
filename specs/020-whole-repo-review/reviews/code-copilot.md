# Whole-repository code review — 020

**Reviewer**: Copilot, four parallel domain reviews  
**Reviewed at**: 2026-12-16  
**Baseline**: `main`, `2413244fe8d6f8ab9070ea1f05c0c3633253fda8`  
**Mode**: independent repository audit, not a feature sign-off or diff-only review

## Scope and limitations

The review applied the relevant SpecKit code-review, backend, database, security,
frontend, UX, SEO, operations, performance and testing lenses from
`repos/UndeRoute/.claude/commands`. Four reviewers examined booking and payments;
data, access and migrations; frontend; and jobs and integrations. Searches
covered the repository, but not every one of its 484 tracked `src` files was
read line by line. See the findings below for inspected paths. Absence of a
finding is not evidence that the remaining code is defect-free.

Findings are static analysis unless otherwise stated. The timezone conversion
in **X-01** was exercised as an isolated pure function; integration tests,
database migrations, browser checks, external services and builds were not run.
No credentials or `.env` files were read. The integration fixtures can mutate a
database, and an isolated scratch database was not established.

The `speckit.code-review` command requires an approved feature QA sign-off.
This is an inventory audit requested across the whole repository, **not** an
approved implementation review: 017 and 019 have no `qa/signoff-report.md`.
No gate has been passed or overridden, and the parallel Copilot reviewers do
not constitute independent external AI providers.

## Findings in scope for 020

Severity is impact, not proof of actual production usage. Each scenario requires
a fail-before/pass-after regression test in an isolated environment.

### [F-01] [CRITICAL] External PostgreSQL requirement can be bypassed

- **Evidence**: `src/lib/db/pglitePg.ts:46`, `src/lib/db/pglitePg.ts:400`,
  `src/payload.config.ts:76`; confidence 98/100.
- **Scenario**: embedded-database selection precedes
  `REQUIRE_EXTERNAL_POSTGRES`. A URL with host `localhost`, `127.0.0.1` or
  `postgres`, absent an explicit external override, can select PGlite even
  when the external-PostgreSQL requirement is enabled. If a resilient pool
  was selected and the requirement is not enabled, an initial connection
  failure can also trigger fallback. Correctly selected external PostgreSQL
  with `REQUIRE_EXTERNAL_POSTGRES=true` does propagate connection errors.
- **Impact**: requests may target a different database; the actual deployment
  configuration and successful production boot after fallback were not tested.
- **Required check**: production configuration matrix, external DB unavailable,
  assert explicit failure and no embedded or in-memory database.

### [F-02] [HIGH] Concurrent booking ignores existing booking's buffers

- **Evidence**: `src/lib/booking/bookingService.ts:390`,
  `src/migrations/20261107_003147_booking_gist.ts:1611`; confidence 96/100.
- **Scenario**: two requests pass availability before either commits. A is
  10:00–11:00 with a 30-minute post-buffer; B is 11:00–12:00 with no buffer.
  The under-lock check uses B's buffers for the existing interval, while GiST
  excludes only actual time ranges. Both can be accepted.
- **Required check**: concurrent requests with asymmetric before/after buffers;
  one conflict, no overlapping protected intervals.

### [F-03] [HIGH] UTC date is used instead of the shop's calendar date

- **Evidence**: `src/lib/booking/intentService.ts:204`,
  `src/app/api/booking/route.ts:163`, `src/lib/booking/bookingService.ts:1585`;
  confidence 99/100.
- **Scenario**: a slot at `2026-12-15T21:30Z` is on December 16 in Moscow.
  Availability returns it for the 16th, but booking/rescheduling asks for the
  UTC day and rejects the offered slot.
- **Required check**: OTP, trusted-customer and reschedule paths around UTC
  midnight, with shop timezones on both sides of UTC.

### [F-04] [MEDIUM] Reschedule treats its own booking as occupied

- **Evidence**: `src/lib/booking/bookingService.ts:1555`,
  `src/lib/booking/bookingService.ts:1585`,
  `src/lib/availability/resolver.ts:116`; confidence 96/100.
- **Scenario**: moving 10:00–11:00 to 10:30–11:30 is rejected by availability,
  although the separate conflict check excludes the original reservation.
- **Required check**: a partial overlap with the original succeeds; overlap
  with another reservation still fails.

### [F-05] [HIGH] Verified customer is not associated with the booking order

- **Evidence**: `src/lib/booking/bookingService.ts:421`,
  `src/lib/booking/bookingService.ts:494`, `src/lib/kernel/visitClose.ts:59`,
  `src/lib/reviews/service.ts:44`, `src/lib/referrals/service.ts:262`;
  confidence 98/100.
- **Scenario**: the booking flow resolves a user for settlement but does not
  persist the order's customer relationship. Visit closure consequently has
  no customer ID, blocking review eligibility and referral vesting.
- **Required check**: verified customer booking → visit closure → review and
  referral eligibility; an unauthenticated or unverified caller cannot attach
  an arbitrary account.

### [F-06] [HIGH] Referral rewards can be lost after vesting

- **Evidence**: `src/lib/referrals/service.ts:271`,
  `src/lib/referrals/service.ts:312`, `src/lib/kernel/visitClose.ts:54`,
  `src/lib/kernel/visitClose.ts:93`; confidence 97/100.
- **Scenario**: referral state becomes `VESTED` before separate reward writes.
  Failure between writes leaves one or both rewards missing; subsequent
  visit-closure sweeps do not revisit the already closed visit.
- **Required check**: inject failures before and between reward writes; recovery
  eventually grants each eligible reward exactly once.

### [F-07] [MEDIUM] Repeat Apple Wallet download loses update credentials

- **Evidence**: `src/lib/walletPasses/apple.ts:74`,
  `src/lib/walletPasses/apple.ts:261`,
  `src/app/api/wallet/[platform]/[serialNumber]/route.ts:58`; confidence 98/100.
- **Scenario**: the first issuance stores only a token hash. Reissuing the same
  pass omits the update-service URL and authentication token, so the newly
  downloaded pass cannot register for updates.
- **Required check**: issue twice and exercise registration/update of the
  reissued pass without exposing stored token material.

### [F-08] [MEDIUM] Evidence read can bypass its audit event

- **Evidence**: `src/collections/ConsentRetentionExemption.ts:13`,
  `src/collections/ConsentRetentionExemption.ts:38`,
  `src/app/api/admin/dispute-evidence/[reservationId]/route.ts:19`;
  confidence 98/100.
- **Scenario**: an authorized OWNER reads evidence hashes via the ordinary
  Payload collection API instead of the dedicated audited endpoint.
- **Required check**: direct API read either fails or records the required
  evidence-read audit event. This is an auditability issue, not a claim that
  an unauthenticated actor can read the evidence.

### [F-09] [HIGH] Down migrations can discard populated data

- **Evidence**: `src/migrations/20261209_000001_018_expand.ts:317`,
  `src/migrations/20261212_000001_019_catalog_import_expand.ts:100`;
  confidence 98/100.
- **Scenario**: a rollback after writes drops populated 018/019 objects
  without first rejecting the operation. This is conditional on an operator
  executing `down`; it does not mean an automatic rollback occurred.
- **Required check**: on isolated scratch databases, populate each affected
  data category and verify refusal before the first destructive DDL.

### [F-10] [HIGH] Order-access email reports success without delivery

- **Evidence**: `src/payload.config.ts:214`,
  `src/components/forms/FindOrderForm/sendOrderAccessEmail.ts:54`;
  confidence 99/100.
- **Scenario**: the default Payload configuration lacks a delivery adapter;
  the order-access action reports success even if sending throws. A customer
  can be told an access link was sent without receiving it.
- **Required check**: configured transport success, absent transport and
  transport failure; never expose tokens or addresses in logs.

### [F-11] [HIGH] Email-only rebooking and review invitations are not sent

- **Evidence**: `src/jobs/rebookSweep.ts:180`,
  `src/jobs/reviewRequestSweep.ts:55`; confidence 99/100.
- **Scenario**: the rebook email branch records delivery without calling a
  sender; the review job marks a request sent despite sending only through
  Telegram. Email-only customers receive neither invitation.
- **Required check**: email-only consent, successful send, provider failure,
  retry and idempotent final delivery; no success marker before delivery.

### [F-12] [MEDIUM] Availability errors appear as an empty schedule

- **Evidence**: `src/components/booking/SlotGrid.tsx:90`,
  `src/components/booking/SlotGrid.tsx:229`,
  `src/components/booking/ReschedulePicker.tsx:29`,
  `src/app/api/availability/route.ts:27`; confidence 98/100.
- **Scenario**: JSON error responses such as 429 or 404 resolve `fetch`, and
  absent `slots` becomes an empty list. Booking offers a waitlist and
  rescheduling reports no slots instead of a recoverable error.
- **Required check**: 429, 404, transport failure and a genuine empty 200 must
  produce distinguishable states.

### [F-13] [MEDIUM] Registration and password reset lose network errors

- **Evidence**: `src/components/forms/CreateAccountForm/index.tsx:42`,
  `src/components/forms/ForgotPasswordForm/index.tsx:27`; confidence 94/100.
- **Scenario**: rejection of the creation or reset `fetch` occurs outside the
  respective error handling, leaving no useful error feedback.
- **Required check**: network failure yields visible retryable error and does
  not leave submission permanently disabled.

### [F-14] [MEDIUM] Russian cancellation and rescheduling flows use English

- **Evidence**: `src/app/[locale]/booking/cancel/page.tsx:18`,
  `src/app/[locale]/booking/reschedule/page.tsx:18`,
  `src/components/booking/ConfirmCancelForm.tsx:75`,
  `src/components/booking/ReschedulePicker.tsx:35`; confidence 97/100.
- **Scenario**: `/ru` users receive English instructions and errors during
  cancellation or rescheduling.
- **Required check**: valid and error states in Russian and English without
  changing token or cancellation semantics.

### [F-15] [HIGH] Ambiguous email timeout can cause duplicate delivery

- **Evidence**: `src/lib/email/resendAdapter.ts:12`,
  `src/lib/email/resendAdapter.ts:50`, `src/collections/EmailDeliveryLog.ts:22`,
  `src/jobs/bookingEmail.ts:97`, `src/jobs/bookingEmail.ts:178`;
  confidence 96/100.
- **Scenario**: the sender times out after the provider accepts a request but
  before the response reaches the application. The local log records failure,
  and a job retry or released reminder claim permits another send. The current
  request does not supply an idempotency key.
- **Required check**: simulate provider acceptance followed by a lost response;
  verify the chosen reconciliation or provider-idempotency contract before
  claiming exactly-once delivery. Provider capabilities were not researched.

## Existing or overlapping work — not new 020 findings

- **017 F-04 / T050**: Telegram outbox action-name mismatch remains open.
- **017 F-08 / TC-017-097 / T047**: cancellation of a fully visit-paid order
  can fail because the order is `completed`, while cancellation expects
  `processing`.
- **017 FR-1709 / T028 / TC-017-363**: chained restore after package refund can
  lose lot provenance. The reviewer observed a mismatch even though T028 is
  checked; the end-to-end chain needs verification.
- **017 F-18 / FR-1708 / T022, T026**: unknown refund job outcomes may be
  marked successful and not reconciled. These tasks remain open.
- **017 TC-017-030 / T017**: refund after the visit starts can leave the order
  status unchanged; the current test expects that behavior although T017 is
  checked.
- **017 F-21 / FR-1715 / T032, T034**: settlement computes a discount but the
  payable amount may omit it; checked task marks are not execution evidence.
- **017 F-10 / T039, T048**: current membership version purchase has a
  relationship-depth issue; T039 is checked, T048 is pending.
- **017 F-17 / T037, T038, T048**: old plan versions and internal fields are
  accessible via standard collection APIs; `updatePlan` references `plan`
  where the migration defines `plan_id`. The latter has no confirmed active
  caller. Relevant tasks are partly checked, with verification pending.
- **017 F-16 / FR-1723 / T077, T082**: retention gaps for non-closed bookings
  and related data are already in the privacy remediation contour.
- **017 F-15 / T051**: Telegram webhook errors return 200 and can lose an
  update; durable admission and failure response are already planned.
- **017 F-23 / T043, T044, T067**: membership locale/login issues remain open.
- **017 F-25 / T089, T097**: email timezone formatting is already planned.
- **X-01, 017 T085 overlap**: `src/lib/availability/tz.ts:13` and `:39`
  use a single noon offset for the day. An isolated call for New York
  `2026-03-08 01:30` returned `05:30Z` (00:30 local), not the intended
  `06:30Z`. Include DST transition regression in 017 T085; do not duplicate
  its correction here without deciding ownership.
- Waitlist send failures may consume campaigns (`src/lib/waitlist/waitlistService.ts:230`,
  `:309`, `src/jobs/waitlistJobs.ts:109`). Coordinate with the existing 017
  waitlist/email contour before assigning a separate fix.

## Unconfirmed observations

- Root `robots.txt` and `sitemap.xml` appear unserved in static routing
  inspection; no current HTTP response was measured.
- A 44×44 CSS-pixel touch target is a UX recommendation/AAA enhanced target,
  not proof of WCAG 2.2 AA noncompliance. Actual target geometry was not
  measured.

## Verdict

**REWORK REQUIRED** for the listed scenarios; this is not a release or QA
verdict. Review results must be revalidated against the eventual implementation
baseline. External SpecKit review and QA gates remain outstanding.
