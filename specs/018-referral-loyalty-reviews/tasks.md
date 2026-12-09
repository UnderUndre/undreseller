# Tasks: 018-referral-loyalty-reviews

Format: `Txxx [AGENT…] [Px] [Wave] description — files · test · deps`. One wave = one implementation branch/PR (Constitution IX); max 2 branches in flight (Principle XIII). Paths are the intended targets and may move during implementation if the code disagrees; tests may not be dropped. Verification per task: `pnpm validate` + the named test file green.

Shared-file ownership (serial chains, see Dependency Graph): `src/lib/payments/stripeGateway.ts` T007 → T024 → T028 · `src/payload.config.ts` T004 → T009 → T013 → T022 · `src/middleware.ts` T023 → T025 · `src/jobs/gdprPurge.ts` T026 only · `src/lib/memberships/creditLedger.ts` T018 only.

## Wave A (P0)

- T001 [DB] [P0] [A] Migrations MIG-01…MIG-05 expand DDL (products / slot_reservations / users / credit_ledger nullable columns incl. `visitClosedAt`; `booking_consent_snapshots`, `consent_retention_exemptions`; concurrent indexes; FKs `NOT VALID`) — files: `src/migrations/<ts>_0000NN_018_expand_a.ts`, `src/migrations/index.ts` · test: `tests/int/migration-018.int.spec.ts` (≤30 s on empty + 100k-seeded DB; N−1 code runs on schema N), `tests/int/schema-parity.int.spec.ts` · deps: —
- T002 [SETUP] [P0] [A] New dependencies, pinned exact, license-checked: `axe-core` (MPL-2.0), `passkit-generator` (MIT, Apple .pkpass), `google-auth-library` (Apache-2.0, Google Wallet REST) — licenses to be re-verified from the installed package at task time; abort if copyleft (constitution quality gate) — files: `package.json`, `pnpm-lock.yaml` · test: `tests/int/deps-license.int.spec.ts` (reads lockfile, fails on AGPL/GPL) · deps: —
- T003 [SETUP] [P0] [A] Secrets layout + `PII_HASH_SALT`, log scrubbing for IP/email/codes/tokens — files: `.env.example`, `src/lib/security/piiHash.ts`, `src/lib/security/logRedact.ts` · test: `tests/int/log-hygiene.int.spec.ts` (NFR-018-07) · deps: —
- T004 [DB] [BE] [P0] [A] `BookingConsentSnapshots` collection + `consentSnapshot.ts` service: policy text from `cancellationCutoffHours` + locale, SHA-256, written in the reservation transaction — files: `src/collections/BookingConsentSnapshots.ts`, `src/lib/booking/consentSnapshot.ts`, `src/lib/booking/bookingService.ts`, `src/payload.config.ts`, `src/payload-types.ts` (generate) · test: `tests/int/consent-snapshot.int.spec.ts` · deps: T001
- T005 [BE] [P0] [A] Dispute evidence: Stripe Customer per payer, `ConsentRetentionExemption` row written in the payment transaction (ipHash/emailHash via `piiHash.ts`, retainedUntilTs = paid + 370 d) — files: `src/collections/ConsentRetentionExemption.ts`, `src/lib/payments/disputeEvidence.ts`, `src/lib/payments/webhooks.ts` · test: `tests/int/dispute-evidence.int.spec.ts` (webhook replay → 1 row; salted ≠ unsalted; raw values absent from DB; retention query p95 ≤50 ms asserted on 1 M seeded rows — NFR-018-06) · deps: T001, T003
- T006 [BE] [P0] [A] `disputeEvidencePurge` job (nightly after `gdpr-purge`): null hash/Stripe columns past `retainedUntilTs`; hold rows with an open dispute; admin-only evidence read endpoint with `AuditEvents` write — files: `src/jobs/disputeEvidencePurge.ts`, `src/app/api/admin/dispute-evidence/[reservationId]/route.ts`, `src/payload.config.ts` · test: `tests/int/dispute-evidence.int.spec.ts` (BVA ±1 day; open-dispute hold; non-admin 403; audit row) · deps: T005
- T007 [FE] [BE] [P0] [A] Express Checkout Element at top of checkout, total on first screen, PaymentElement fallback when `available=false`; gateway accepts wallet methods — files: `src/components/booking/ExpressCheckout.tsx`, `src/components/booking/DepositPayment.tsx`, `src/lib/payments/stripeGateway.ts` · test: `tests/int/deposit-flow.int.spec.ts` (update), `tests/e2e/checkout-express.spec.ts` (wallet mocked, fallback, mount budget ≤300 ms p95 asserted — NFR-018-05) · deps: —
- T008 [E2E] [P0] [A] EAA/WCAG 2.2 AA: OTP `autocomplete="one-time-code"`, targets ≥24×24 CSS px focused + keyboard-open, Accessibility Statement page — files: `src/components/booking/DepositPayment.tsx`, `src/components/forms/*`, `src/app/[locale]/(frontend)/accessibility/page.tsx` · test: `tests/e2e/a11y.spec.ts` (axe-core zero critical, Lighthouse ≥90, target-size assertions) · deps: T002, T007
- T009 [BE] [P0] [A] **Completed Visit** marker: `visitCloseSweep` job sets `slot_reservations.visitClosedAt` for `BOOKED` reservations whose end time has passed, linked order paid, no refund attempt; emits one domain event per reservation — files: `src/jobs/visitCloseSweep.ts`, `src/lib/kernel/visitClose.ts`, `src/payload.config.ts` · test: `tests/int/visit-close.int.spec.ts` (BVA on end time ±1 min; cancelled/refunded/RELEASED never closed; rerun → no second event) · deps: T001
- T010 [DB] [BE] [FE] [P0] [A] Messaging consent: `users.messagingConsent` (`none|email|telegram|both`), opt-in checkbox at booking, Telegram `/subscribe` + `/stop`, email unsubscribe link (reuses waitlist-unsubscribe pattern) — files: `src/collections/Users/index.ts`, `src/lib/consent/messaging.ts`, `src/components/booking/ConsentCheckbox.tsx`, `src/lib/telegram/client.ts`, `src/app/[locale]/unsubscribe/page.tsx` · test: `tests/int/messaging-consent.int.spec.ts` (opt-in recorded; opt-out removes; default `none`) · deps: T001
- T011 [OPS] [P0] [A] Telemetry: structured events + counters on payment, dispute-evidence, sweep paths (event name, `reservationId`, duration; no PII) through the project's existing logging path; job last-run + counters in `/api/ops/health` — files: `src/lib/ops/telemetry.ts`, `src/app/api/ops/health/route.ts`, call sites in T005/T006/T009 modules · test: `tests/int/ops-health.int.spec.ts`, `tests/int/log-hygiene.int.spec.ts` · deps: T003, T006, T009
- T012 [DOC] [P0] [A] Legitimate Interest Assessment for the 370-day evidence retention, privacy-policy paragraph, runbook entries (retention exemption, feature flags, salt rotation, Apple cert expiry) — files: `docs/ops-runbook.md`, `docs/legal/lia-dispute-evidence.md`, privacy page content · test: none (reviewed in PR; existence check in `tests/int/ops-health.int.spec.ts`) · deps: T006

## Wave B1 (P1 — stored value)

- T013 [DB] [P1] [B1] `FeatureSettings` global (flags OFF by default, caps, reward kind, paymentLinkMaxMinor, embedAllowedOrigins, taxRegions, quiet hours) + MIG-09 — files: `src/globals/FeatureSettings.ts`, `src/payload.config.ts`, `src/payload-types.ts` · test: `tests/int/feature-settings.int.spec.ts` (OWNER-only write; origin allowlist rejects `http:`, `*`, >20 entries) · deps: T009
- T014 [DB] [P1] [B1] MIG-06: `gift_cards`, `gift_card_transactions`, constraints, concurrent indexes — files: `src/migrations/<ts>_0000NN_018_expand_b1.ts`, `src/migrations/index.ts` · test: `tests/int/migration-018.int.spec.ts`, `tests/int/schema-parity.int.spec.ts` · deps: T001
- T015 [BE] [P1] [B1] Gift card service: issue (purchased/compensation/referral), claim by code, apply on payment, refund-to-card, clawback, expiry sweep; advisory lock per card; code stored hashed — files: `src/collections/GiftCards.ts`, `src/collections/GiftCardTransactions.ts`, `src/lib/giftCards/service.ts`, `src/jobs/giftCardExpiry.ts`, `src/lib/refunds/*`, `src/payload.config.ts` · test: `tests/int/gift-cards.int.spec.ts` (transition table; concurrent last-balance redemption; replay → 1 journal row; refund after clawback → cash path; 10/h/IP rate limit; purchase flag OFF → 403) · deps: T013, T014
- T016 [BE] [FE] [P1] [B1] Gift card purchase path behind the flag: OWNER marks the jurisdiction check as recorded in `FeatureSettings.giftCardJurisdictionCheckAt`; buyer purchases a gift-card order through the existing Stripe order flow; code delivered once via email — files: `src/app/api/gift-cards/purchase/route.ts`, `src/components/giftcards/GiftCardCheckout.tsx`, `src/lib/giftCards/purchase.ts` · test: `tests/int/gift-cards.int.spec.ts` (flag OFF or check unset → 403 `GIFT_CARDS_DISABLED`; purchase + webhook replay → 1 card) · deps: T015, T007
- T017 [DB] [P1] [B1] MIG-07: `referral_codes`, `referral_redemptions` (+ partial unique index for one active code per referrer) and backfill `credit_ledger.grant_type = 'standard'` — files: `src/migrations/<ts>_0000NN_018_expand_b1b.ts`, `src/migrations/index.ts` · test: `tests/int/migration-018.int.spec.ts`, `tests/int/schema-parity.int.spec.ts` · deps: T001
- T018 [BE] [P1] [B1] Referral service: code issue, redeem (self-referral, already-referred, caps), vesting on the Completed Visit event (T009), reward routed to `creditLedger.ts` (`grantType='referral'`, `sourceRef=referral:<codeId>:<side>`) or `giftCards` (kind=money), post-vesting refund → compensation clawback — files: `src/collections/ReferralCodes.ts`, `src/collections/ReferralRedemptions.ts`, `src/lib/referrals/service.ts`, `src/lib/memberships/creditLedger.ts` (grantType param only), `src/app/api/referral/redeem/route.ts`, `src/payload.config.ts` · test: `tests/int/referrals.int.spec.ts` (duplicate close event → exactly 2 grants; guest cannot pair; refund before close → 0 grants; `REFERRAL_CAP_REACHED`; monthly cap) · deps: T009, T015, T017

## Wave B2 (P1 — loyalty, retention, storefront)

- T019 [FE] [P1] [B2] "My referral code" page in the account area with copy/share — files: `src/components/AccountNav/*`, `src/app/[locale]/account/referral/page.tsx` · test: `tests/e2e/referral.spec.ts` (code visible only to owner) · deps: T018
- T020 [BE] [P1] [B2] `rebookSweep`: last Completed Visit older than `rebookIntervalDays`, no future booking, consent on file for the channel, frequency caps, quiet hours, lease 30 s + heartbeat, requeue once → triage list; Telegram down → Resend — files: `src/jobs/rebookSweep.ts`, `src/lib/telegram/outbox.ts`, `src/lib/email/*`, `src/payload.config.ts` · test: `tests/int/rebook-sweep.int.spec.ts` (predicate decision table; lease expiry → no duplicate send; no consent → no send; 100k rows ≤5 min) · deps: T009, T010, T013
- T021 [FE] [P1] [B2] Cancel intercept step before the existing cancel token flow; "cancel anyway" proceeds — files: `src/app/[locale]/book/[slug]/cancel/*`, `src/components/booking/*` · test: `tests/e2e/cancel-intercept.spec.ts`, `tests/int/booking-fsm.int.spec.ts` (FSM unchanged) · deps: —
- T022 [DB] [BE] [P1] [B2] MIG-08 (`wallet_passes`, `reviews`) + wallet passes: `.pkpass` (minimal PII), Google Wallet JWT, Apple web service routes, push on booking change/cancel with retry 3× → static pass, "Add to wallet" button on the confirmation page — files: `src/migrations/<ts>_0000NN_018_expand_b2.ts`, `src/collections/WalletPasses.ts`, `src/lib/walletPasses/apple.ts`, `src/lib/walletPasses/google.ts`, `src/app/api/wallet/v1/devices/[deviceId]/registrations/[passTypeId]/route.ts`, `src/app/api/wallet/v1/passes/[passTypeId]/[serialNumber]/route.ts`, `src/app/api/wallet/v1/logs/route.ts`, `src/components/booking/AddToWallet.tsx`, `src/payload.config.ts` · test: `tests/int/wallet-passes.int.spec.ts` (auth token required; unregister clears updateToken; push failure → 3 retries then static; pass payload contains no phone/email) · deps: T002, T003, T013
- T023 [BE] [P1] [B2] Telegram Mini App: `initData` HMAC-SHA-256 verification in `src/middleware.ts` for `/book` (constant-time, `auth_date` ≤ 24 h, user binding); plain browser path unchanged — files: `src/lib/telegram/miniApp.ts`, `src/middleware.ts`, `src/app/[locale]/book/page.tsx` · test: `tests/int/telegram-miniapp.int.spec.ts` (bad signature / `auth_date` +25 h / other user → 401; no initData → normal page) · deps: T003
- T024 [BE] [P1] [B2] Payment links `POST /api/staff/payment-links` (STAFF+, instance scope, audit event, TTL 24 h, max amount, `UNIQUE(orderId, kind)`, offline-only fiat classifier) — files: `src/app/api/staff/payment-links/route.ts`, `src/lib/payments/stripeGateway.ts`, `src/lib/telegram/staffBot.ts` · test: `tests/int/payment-links.int.spec.ts` (403 customer; 422 over limit; digital → `FIAT_NOT_ALLOWED_FOR_DIGITAL`; replay → same link; audit row) · deps: T007, T013

## Wave C (P2)

- T025 [BE] [P2] [C] Embed widget: runtime per-path `frame-ancestors` from the allowlist, XFO omitted on `/book/*`, "open in new tab" fallback — files: `next.config.ts`, `src/middleware.ts` · test: `tests/e2e/embed-widget.spec.ts` (allowed origin frames; disallowed blocked; other paths keep `SAMEORIGIN`) · deps: T013, T023
- T026 [FE] [BE] [P2] [C] Intake forms: OWNER-only JSON constructor (max 20 fields, whitelisted types), render at booking, responses on reservation; `gdprPurge` nulls `intakeResponses` at 90 d — files: `src/collections/Products/index.ts`, `src/components/booking/IntakeForm.tsx`, `src/jobs/gdprPurge.ts` · test: `tests/int/intake-forms.int.spec.ts` (non-OWNER write 403; disallowed type 422; purge 90±1 d), `tests/int/local-ai-triage.int.spec.ts` · deps: T004
- T027 [BE] [FE] [P2] [C] Operator dashboard: utilization + rebook-rate SQL report in `/admin`, OWNER+, p95 ≤2 s @100k — files: `src/app/(payload)/admin/reports/ops/page.tsx`, `src/app/api/admin/reports/ops/route.ts` · test: `tests/int/ops-report.int.spec.ts` (access + timing evidence) · deps: T009, T020
- T028 [BE] [P2] [C] Stripe Tax: `taxRegions`, tax-inclusive totals, unregistered-region notice — files: `src/lib/payments/stripeGateway.ts`, `src/components/booking/ExpressCheckout.tsx` · test: `tests/int/stripe-tax.int.spec.ts` (RU/EDT excluded; unregistered → notice; displayed total = charged total) · deps: T024, T013
- T029 [BE] [FE] [P2] [C] Reviews: request sweep 24 h after Completed Visit (consent-gated), verified-visit submission, OWNER moderation, plain-text display, author delete — files: `src/collections/Reviews.ts`, `src/lib/reviews/service.ts`, `src/jobs/reviewRequestSweep.ts`, `src/app/api/reviews/route.ts`, `src/app/[locale]/products/[slug]/page.tsx`, `src/payload.config.ts` · test: `tests/int/reviews.int.spec.ts` (non-customer submit 403; one per reservation; XSS payload rendered as text; rejected deleted at 180 d), `tests/e2e/reviews.spec.ts` · deps: T009, T010, T022
- T030 [DB] [P0] [C] Contract phase (separate release, after 2-week observation): `credit_ledger.grant_type` backfill completion + `NOT NULL DEFAULT 'standard'`; N/N−1 parity evidence; rollback rehearsal — files: `src/migrations/<ts>_0000NN_018_contract.ts` · test: `tests/int/migration-018.int.spec.ts` · deps: T018, T029

## Dependency Graph

```text
T001 → T004
T001 → T005
T001 → T009
T001 → T010
T001 → T014
T001 → T017
T003 → T005
T003 → T011
T003 → T022
T003 → T023
T002 → T008
T002 → T022
T004 → T026
T005 → T006
T006 → T011
T006 → T012
T007 → T008
T007 → T016
T007 → T024
T009 → T011
T009 → T013
T009 → T018
T009 → T020
T009 → T027
T009 → T029
T010 → T020
T010 → T029
T013 → T015
T013 → T020
T013 → T022
T013 → T024
T013 → T025
T013 → T028
T014 → T015
T015 → T016
T015 → T018
T017 → T018
T018 → T019
T018 → T030
T020 → T027
T022 → T029
T023 → T025
T024 → T028
T029 → T030
T015 + T017
T009 + T010
```

Serial chains on shared files (implied by the edges above): `stripeGateway.ts` T007 → T024 → T028 · `payload.config.ts` T004 → T009 → T013 → T022 · `middleware.ts` T023 → T025 · `giftCards` T015 → T018. No cycles (verified by topological order T001, T002, T003 → … → T030).

## Parallel Lanes

| Lane | Agent tag | Tasks |
| --- | --- | --- |
| Setup / security plumbing | `[SETUP]` | T002, T003 |
| Schema & migrations | `[DB]` | T001, T004, T013, T014, T017, T022, T030 |
| Services / API | `[BE]` | T005, T006, T009, T015, T016, T018, T020, T023, T024, T025, T028, T029 |
| UI | `[FE]` | T007, T010, T019, T021, T026 |
| End-to-end / a11y | `[E2E]` | T008 |
| Ops / docs | `[OPS]` `[DOC]` | T011, T012 |

Tasks with two tags sit in the lane of their first tag: T004, T013, T022 (DB), T015, T016, T018, T020, T023, T024, T025, T028, T029 (BE), T007, T010, T026 (FE).

## Agent Summary

| Agent | Count | Task IDs |
| --- | --- | --- |
| `[SETUP]` | 2 | T002, T003 |
| `[DB]` | 7 | T001, T004, T013, T014, T017, T022, T030 |
| `[BE]` | 16 | T005, T006, T009, T015, T016, T018, T020, T023, T024, T025, T028, T029 (+ T004, T010, T026, T029 carry BE as a secondary tag) |
| `[FE]` | 8 | T007, T010, T019, T021, T026 (+ T008, T016, T027, T029 carry FE as a secondary tag) |
| `[E2E]` | 1 | T008 |
| `[OPS]` | 1 | T011 |
| `[DOC]` | 1 | T012 |

Total: 30 tasks. Tasks without an agent tag: 0.

## Not in tasks (governance, owner)

- Re-run `/speckit.requirements-audit` (RTM rows for FR-018-15, FR-018-17, NFR-018-05/06/07 appended on 2026-12-06; formal audit still pending) and `/speckit.analyze`.
- `/speckit.test-design` after tasks are accepted (Risk ≥20: FR-018-03, FR-018-07, FR-018-08, FR-018-10, NFR-018-02 need Decision Table + State Transition + Exploratory Charter + UAT).
- Two external PASS reviews from enumerated providers (Principle VI).
- Owner confirmation that Reviews stay in scope (FR-018-17).
