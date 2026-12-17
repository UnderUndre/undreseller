# Feature Specification: 020 — Whole-Repository Review Remediation

**Status**: Draft — requirements and independent review pending  
**Planning branch**: not created  
**Created**: 2026-12-16  
**Repository**: `UnderUndre/undreseller`  
**Review baseline**: `2413244fe8d6f8ab9070ea1f05c0c3633253fda8` (`main`)  
**Input**: whole-repository code review, [evidence and findings](./reviews/code-copilot.md)

## Clarifications

### Session 2026-12-16

- **Unknown delivery**: do not automatically resend after an ambiguous provider
  outcome until an operator reconciles it or verified provider idempotency
  makes retry safe. Do not equate an HTTP timeout with definite non-delivery.
- **Order-access response**: retain the same public response whether the order
  exists or delivery fails; record and alert on internal delivery failure
  without exposing an order, address or token to an unauthorized caller.
- **Existing data**: live customer data is **unknown**. Treat it as possible;
  an owner must verify the environment and approve an assessment and recovery
  plan before any deployment or data repair. This is not authorization to
  access production, run migrations or alter existing data.
- **Wallet reissue**: both the previously issued and the newly downloaded Apple
  pass must continue to be eligible for updates; reissue must not revoke the
  old pass. The secure multi-pass or key design remains an engineering task.
- **Availability performance**: retain the existing `p95 < 50 ms` target
  for the synthetic, cache-warmed regression profile in NFR-020-04. This
  profile does not establish a production workload or a cold-cache SLO.
- **Operator visibility**: expose delivery failures and uncertain outcomes in
  the existing admin-only email delivery log within 60 seconds after outcome
  classification, when the database is available. If staff Telegram is
  configured, also enqueue an alert through the existing outbox. The log is
  a pull-based operator signal, not proof that a person saw the alert.
- **Unreconcilable send**: an uncertain outcome may remain on hold indefinitely
  with an operator-visible status; neither automatic nor manual resend is
  permitted until reconciliation or verified provider idempotency makes it safe.

## Business Problem & Baseline

- **Observed pain**: the audit found failures affecting booking, data integrity,
  account association, delivery, auditability and recovery. Each finding is
  supported by a code path and reproducible scenario in the evidence report.
- **Before baseline**: 15 high-confidence static findings in scope; runtime
  integration and browser verification remain unmeasured. Severity reflects
  potential impact, not verified production incidence.
- **Observable completion boundary**: every in-scope finding has an executable
  regression that fails against the relevant pre-fix behavior and passes after
  remediation; required quality and independent review gates pass on the
  implementation revision.
- **Commercial delta**: none intended; no new offer, pricing, payment provider,
  or onboarding product scope. Business outcomes KPI: N/A — technical hardening.

## Scope and dependencies

In scope: F-01–F-15 in the [review](./reviews/code-copilot.md), limited to
correcting the described scenarios and their directly dependent contracts.
Do not silently reimplement 017: its open findings, DST correction and
previously checked tasks requiring revalidation remain owned by 017. Before
implementation, reconcile the 017/020 baseline and allocate any shared files
and invariant to one owner; a checked task is not evidence of a passing test.

Out of scope: new business features, shared-database multitenancy, external
service rollout, unverified SEO/UX hypotheses, destructive production migration
or data reconciliation without a separately approved plan. If live customer
data exists, an operator must assess repair and rollout requirements before
deploying fixes; this spec does not assume the absence of real data.

## User Scenarios & Testing

### US-1 — Reliable booking and identity (P1; F-02–F-05)

A customer books and moves a slot with the shop's local date and protected
buffers preserved. The verified customer is linked to their booking so that
eligible post-visit review and referral flows work.

**Independent test**: in an isolated test database, submit concurrent
asymmetric-buffer bookings, book around a UTC date boundary, reschedule across
the original interval, and complete an eligible verified customer's visit.

1. **Given** two otherwise valid concurrent requests whose protected intervals
   overlap, **when** both are submitted, **then** at most one commits.
2. **Given** an offered local-day slot crossing a UTC date boundary, **when**
   it is booked or rescheduled, **then** the same slot remains valid.
3. **Given** a free target interval overlapping only the reservation being
   moved, **when** its owner reschedules, **then** the move succeeds; another
   reservation's occupied interval still prevents it.
4. **Given** a verified account booking, **when** the visit is closed,
   **then** review and referral eligibility resolve to that account; callers
   cannot claim another customer's identity.

### US-2 — Durable customer benefits and auditable evidence (P1; F-06–F-08)

Eligible referral participants receive each reward once despite partial
failure; repeat wallet downloads remain updatable; evidence access is audited.

**Independent test**: inject reward-write failures, reissue an Apple pass and
exercise update registration, and read evidence through every supported API.

1. **Given** failure before or between referral reward writes, **when**
   recovery executes, **then** every eligible reward exists exactly once.
2. **Given** an existing Apple pass, **when** its holder downloads it again,
   **then** both passes can register for updates without exposing stored
   secrets, revoking the old pass or weakening authorization.
3. **Given** an authorized evidence read, **when** any supported API returns
   protected evidence, **then** the required audit event is recorded; bypass
   paths are denied or audited.

### US-3 — Fail-safe operations and communication (P1; F-01, F-09–F-11, F-15)

An operator can distinguish an unavailable database, unsafe rollback and failed
notification from successful operation; customers receive actionable messages.

**Independent test**: isolated database configuration and migration fixtures,
plus mocked delivery transport success, failure and retry.

1. **Given** production requires external PostgreSQL, **when** configuration
   selects an embedded database or the external DB is unavailable, **then**
   startup fails explicitly without serving requests from another database.
2. **Given** populated 018/019 migration-owned data, **when** a destructive
   rollback is attempted on a scratch database, **then** it refuses before
   destructive DDL and preserves the data.
3. **Given** an order-access, rebook or review email cannot be delivered,
   **when** delivery fails or is unconfigured, **then** it is not represented
   internally as delivered; the public order-access response remains
   indistinguishable from the no-order response and an operator is alerted.
4. **Given** a provider accepts an email but its response is lost, **when**
   the request times out, **then** the system records an uncertain outcome and
   does not automatically retry until reconciliation or verified provider
   idempotency establishes that retry is safe.

### US-4 — Clear, localized recovery in the storefront (P2; F-12–F-14)

A customer can distinguish an unavailable service from a genuinely empty slot
list, recover from network errors and manage a booking in the selected locale.

**Independent test**: mock 200-empty, 404, 429 and rejected requests, then
exercise cancellation and rescheduling in both supported locales.

1. **Given** an availability error, **when** the UI receives it, **then** it
   displays a retryable error rather than an empty schedule or waitlist.
2. **Given** a registration or password-reset network failure, **when** the
   request rejects, **then** the customer sees an error and can retry.
3. **Given** locale `ru` or `en`, **when** a customer opens cancellation or
   rescheduling, **then** instructions, confirmation and errors use that locale.

### Edge Cases

- Production startup with missing, malformed, localhost and service-host DB
  URLs; explicit external mode and initial connection failure.
- Identical, adjacent and asymmetrically buffered concurrent intervals;
  retries after transaction failure; own versus another booking's interval.
- Shop date versus UTC date across midnight and daylight-saving boundaries.
  Transition conversion remains owned by 017 T085.
- Referral failure before either reward, between rewards and after both; replay
  after visit closure; duplicate worker execution.
- Existing pass reissue, revoked credentials and registration retry.
- Empty and populated migration objects; unrelated data; refusal before DDL.
- Email-only consent, Telegram-only consent, missing transport, timeout and
  duplicate job delivery; audit entries must not contain credentials or PII.
- HTTP errors with JSON bodies, rejected requests and genuinely empty results;
  both supported locales and invalid/expired booking tokens.

## Requirements

### Functional Requirements

- **FR-020-01**: Enforce external PostgreSQL in production before any embedded
  selection or fallback when external operation is required. Surface invalid
  configuration and connection failure without silently switching storage.
- **FR-020-02**: Serialize and validate booking against each reservation's
  own effective protected interval, including asymmetric buffers.
- **FR-020-03**: Resolve the availability calendar day from the configured
  shop timezone in all booking and reschedule paths.
- **FR-020-04**: Exclude only the reservation being moved from its own
  availability calculation; preserve all other conflicts.
- **FR-020-05**: Bind eligible bookings and orders to verified customer
  identity using server-verified information and preserve guest behavior.
- **FR-020-06**: Make referral vesting and reward issuance recoverable and
  idempotent across partial failure and replay.
- **FR-020-07**: Preserve authorized Apple pass update capability after
  reissue for both existing and new passes without persisting or logging
  plaintext secrets or revoking the existing pass.
- **FR-020-08**: Require a recorded audit event for every authorized protected
  evidence read, including standard Payload APIs, or deny the bypass.
- **FR-020-09**: Prevent destructive 018/019 rollback when affected data is
  present; check all relevant data before the first destructive operation.
- **FR-020-10**: Deliver order-access emails via a configured transport;
  return the same public response for absent orders and delivery failures;
  record a failure or uncertain result in the admin-only email delivery log
  within 60 seconds of outcome classification while the database is available.
  If staff Telegram is configured, enqueue an additional alert via the existing
  outbox. Never log the access token or raw address. A persistence failure must
  be surfaced internally rather than represented as successful recording.
- **FR-020-11**: Deliver consented rebook and review emails and record sent
  status only after confirmed delivery; definitive failures remain visible and
  retryable, while uncertain outcomes follow FR-020-15.
- **FR-020-12**: Treat unsuccessful availability HTTP responses and network
  failures as errors, distinct from an empty successful result.
- **FR-020-13**: Handle registration and password-reset network failures with
  accessible feedback and an available retry.
- **FR-020-14**: Localize cancellation and rescheduling instructions,
  confirmations and errors for `ru` and `en`.
- **FR-020-15**: Preserve an explicit uncertain delivery outcome when a
  provider response is lost. Block automatic resend until operator
  reconciliation or independently verified provider idempotency makes it safe.

### Non-Functional Requirements

- **NFR-020-01 (Integrity)**: In concurrent/retry tests, no double booking of
  protected intervals and no duplicate or missing eligible referral rewards.
- **NFR-020-02 (Recovery)**: Every injected delivery or reward failure has an
  observable non-success state and a tested operational disposition. A
  delivery that cannot be reconciled may remain on operator-visible hold
  indefinitely; permanent or uncertain failure must not be reported as
  provider acceptance.
- **NFR-020-03 (Compatibility)**: Preserve public API response contracts and
  use additive, N/N-1-compatible data changes. Any migration follows the
  constitution's expand/contract rules; no production migration is executed
  as part of drafting this spec.
- **NFR-020-04 (Performance)**: Availability latency remains `p95 < 50 ms`
  for 1,000 sequential successful `GET /api/availability` requests after 100
  warm-up requests, against 1,000 synthetic bookings deterministically
  distributed over 90 days in an isolated test database. Use one fixed valid
  availability query and one client, starting requests at least 1.1 seconds
  apart to respect the existing 60 requests per 60 seconds limit. Allow normal
  cache expiry; record fixture details, cache configuration, test machine and
  DB configuration. Measure HTTP request latency and compute p95 as the
  950th sorted measured latency. Report non-200 responses separately and
  invalidate the run if any occurs. Neither baseline nor result has been
  measured. This warm-cache regression profile does not establish production
  capacity or cold-cache latency.

### Regulatory & Compliance Screening

The affected paths can process personal data, booking data, financial
entitlements, credentials and evidence hashes. Applicable jurisdiction and
legal obligations require owner confirmation; this spec does not assert legal
compliance. Preserve the existing retention policy and do not put PII or
credentials in logs, test artifacts or audit metadata.

### Security & Threat Mitigation

- **Spoofing / elevation**: account association and pass access use verified
  server-side identity and existing authorization, not caller-supplied identity.
- **Tampering**: booking and reward writes maintain transactional invariants
  under replay and concurrency.
- **Repudiation / disclosure**: protected evidence reads are attributable;
  tokens and customer data are excluded from logs and audit metadata.
- **Denial of service**: failure and retry handling must preserve existing rate
  limits and bounded resource use.

### Operational Governance & Ownership

The deployment operator owns DB configuration and rollback decisions; the
service operator owns failed notification and reward recovery. Specific named
owners, provider delivery semantics and any manual reconciliation procedure
must be established in the implementation plan before release.

### Key Entities

Reservation and protected interval; verified customer and order; referral and
reward; wallet pass; evidence-access audit event; notification delivery;
database and migration-owned data.

## Success Criteria

- **SC-020-01**: Each F-01–F-15 maps to at least one failing-before and
  passing-after automated regression covering the stated scenario.
- **SC-020-02**: Isolated integration tests verify concurrency, retry, migration
  refusal and customer-identity cases without using a shared or production DB.
- **SC-020-03**: No in-scope critical/high finding remains open on the
  implementation revision; any residual risk has an explicit owner and
  approved QA disposition.
- **SC-020-04**: Requirements audit, plan, test design, QA sign-off and
  independent review follow the repository's applicable SpecKit gates. This
  draft and its parallel Copilot audit do not satisfy those gates.

## Assumptions and release dependencies

- Resend documents idempotency with a 24-hour window, but the safety of this
  application's adapter and retry integration has not been verified. Until
  safe retry is established, uncertain deliveries require operator action and
  are not automatically retried; indefinite hold is an availability trade-off.
- Whether live customer data exists is unknown. Environment verification and an
  owner-approved assessment/recovery plan gate deployment, not planning.
- "Confirmed delivery" in this specification means acknowledged acceptance by
  the delivery provider, not proof of delivery to an inbox.
