# Feature Specification: Referral + Loyalty Program + Reviews (018)

> "В чём сила, кодер? Сила в бэкапах." — _Брат_

## Clarifications

### Session 2026-11-30
- Q: Referral program reward structure → A: Both sides receive a fixed credit amount (1 visit / fixed value) added to CreditLedger (016); anti-abuse via grant_ref dedup and self-referral block.
- Q: Gift card validity/refund policy → A: No hard expiry (legal max, default 5y), non-refundable for cash, transferable; validity window seller-configurable within legal bounds.
- Q: Consent/evidence retention → A: 370 days (covers Visa CE 3.0 120–365d + buffer), lawful basis legitimate interest (fraud/dispute defence), documented in privacy policy.
- Q: Wallet passes → A: Apple Wallet + Google Wallet passes with pass-update push on booking change/cancellation; no native app.
- Q: Intake forms authoring/storage → A: OWNER-only authoring; form schema stored as JSON in Products (one form per service/product); responses stored on Booking.

### Session 2026-12-06 (zcode review remediation)
- Clarified: the 2026-11-30 referral answer is corrected — referral reward of kind `visit` goes to CreditLedger (visits); kind `money` and all gift cards never touch CreditLedger (it is visits-only by 016 invariant). Dedup is by `sourceRef`, not `grantRef`.
- Clarified: "Bookings" in this spec = `slot_reservations` (the project has no `bookings` table).
- Clarified: consent snapshot lives in a new `BookingConsentSnapshots` table, not on 016 `ConsentRecords` (subscription-only).
- Open (owner to confirm): Reviews are kept in scope as a minimal P2 loop (FR-018-17). If not wanted, rename the feature instead.

### Session 2026-12-09 (Gemini codebase-grounded review remediation)
- Fixed: All new collection PKs and FKs use `serial`/`integer` (matching Payload `postgresAdapter` default) rather than `uuid`.
- Fixed: Client IP is not available in Stripe webhook requests — salted `ipHash`/`emailHash` are captured at booking creation (`POST /api/booking`) and finalized with `stripeCustomerId` + `retainedUntilTs = paidAt + 370d` in `payment_intent.succeeded`; added `disputeClosedAt` to `ConsentRetentionExemption`.
- Fixed: Personal referral codes are reusable up to `referralPerUserCap` (`UNIQUE(codeId, refereeUserId)` + `UNIQUE(refereeUserId)` instead of `UNIQUE(codeId)`), and `credit_ledger.source_ref` uses `referral:<redemptionId>:<side>`.
- Fixed: `gdprPurge` extended to anonymize completed `BOOKED` visits past 90 days (`visitClosedAt < now() - 90d`) in addition to `RELEASED` reservations, including nulling `intakeResponses`.
- Fixed: Added `PaymentLinks` table (`UNIQUE(orderId, kind)`), `SlotReservations.reviewRequestSentAt`, cancel-intercept `POST /api/booking/[id]/reschedule-token` endpoint, Apple PassKit `[serialNumber]` route, and mapped `STAFF+` to codebase role `OPERATOR+` (`OWNER`/`OPERATOR`).

**Feature Branch**: `specs/018-referral-loyalty-reviews` (Planning phase — Constitution Principle IX) → `018-referral-loyalty-reviews` (Implementation phase)
**Repository**: `UnderUndre/undreseller` · **Baseline**: post-017 + 016 (CreditLedger, ConsentRecords)
**Created**: 2026-11-30 · **Last updated**: 2026-12-09
**Status**: Reviewed & Patched (zcode + analyze + gemini codebase review remediated 2026-12-09)
**Source Research**: `undreplans/docs/projects/undreseller/researches/undreseller-018.md`

## Definitions
- **Completed Visit**: a `slot_reservations` row with status `BOOKED` whose end time (`startTime + totalDurationMin`) has passed, linked order paid, no refund attempt. Reservations have no `COMPLETED` status; the nightly `visitCloseSweep` job materialises the fact as `slot_reservations.visitClosedAt` and emits one domain event. Every "after the visit" trigger in this spec (referral vesting, rebooking prompt, review request, dashboard rebook-rate) keys on `visitClosedAt`, never on `orders.status` (which is set to `completed` at payment time, `bookingService.ts:479`).
- **Messaging consent**: `users.messagingConsent` in {none, email, telegram, both}, default `none`, set only by explicit opt-in (checkbox at booking, Telegram `/subscribe`) and cleared by opt-out (`/stop`, unsubscribe link). "Consent on file for the channel" in FR-018-05/17 means this field allows that channel.
- **Settings**: all instance-level configuration lives in one OWNER-only global, `FeatureSettings`.

## Business Problem & Baseline

017 BLOCKER/CRITICAL remediation and 016 subscriptions (CreditLedger, ConsentRecords, MembershipPlans) are hard prerequisites; Wave A of 017 must be merged before implementation of 018 starts (017 is in progress at the time of writing). On top of that foundation, undreseller needs 6 feature groups: mobile payment friction removal (Stripe Express Checkout Element), dispute/evidence protection under Visa CE 3.0, EAA/WCAG 2.2 AA compliance, rebooking/referral/loyalty loop, Telegram Mini App storefront + payment-link tips, and embed widget + intake forms + dashboard + Stripe Tax. Critical defect to resolve: 90-day gdprPurge anonymizes `orders.customer_email` and conflicts with the 120–365 day Visa CE 3.0 evidence window.

## Scope

**In Scope (P0)**:
- Express Checkout Element (Apple/Google Pay, Link, LPMs, Klarna) in DepositPayment + stripeGateway
- Consent snapshot of the cancellation policy at booking (`BookingConsentSnapshots`) + dispute evidence (Stripe Customer ID, IP/email hash) retained ≥370 days in `ConsentRetentionExemption`; raw PII purge at 90 days unchanged
- EAA/WCAG 2.2 AA: SC 3.3.8 (paste/autofill OTP), 2.5.8 (24×24 px targets), Accessibility Statement page

**In Scope (P1)**:
- Rebooking Loop (`rebookIntervalDays` in Products + sweep job via TelegramOutbox/Resend)
- Cancel Intercept (cancel intercept flow)
- Gift Cards (closed-loop stored value: `GiftCards` + `GiftCardTransactions`; money, not visits)
- Wallet Passes (.pkpass + Google Wallet JWT)
- Referral (bidirectional credit on both sides; visits → CreditLedger, money → GiftCards with `origin='referral'`)
- Telegram Mini App storefront (initData HMAC verification) + Payment Link tips (fiat allowed for offline services only)

**In Scope (P2)**:
- Embed Widget (runtime CSP `frame-ancestors` for `/book`)
- Intake Forms (JSON constructor in Products instead of single `customerNotes`)
- Operator Dashboard (utilization + rebook-rate over SlotReservations)
- Stripe Tax (single requirement: FR-018-14)
- Reviews (post-visit request, OWNER moderation, display) — FR-018-17

**Out of Scope**: native mobile app, 011 multitenant, two-way Google Calendar (005 frozen), voice AI secretary, new payment providers (including a Telegram Stars adapter — future spec).

## User Scenarios & Testing

### User Story 1 — Express Checkout at Booking (P0)
Customer on mobile sees Apple/Google Pay/Link/LPMs/Klarna at top of checkout. Conversion lift figures from Stripe ($1.4T experiment: 2x CR early Apple Pay, +7.4% LPM, +14% Link) are `[HEURISTIC]` `[UNRELIABLE: LEVEL 3]` vendor-blog priors, not targets we commit to. Transparent total on first screen.

### User Story 2 — Dispute Evidence Protection (P0)
Consent snapshot of the cancellation policy text shown at booking is stored on `BookingConsentSnapshots`; Stripe Customer ID + IP/email hash retained ≥370 days (legitimate interest) while raw PII is anonymized at 90 days. Enables Visa CE 3.0 prior-transaction evidence (2 unchallenged tx 120–365d, ≥2 matching identifiers).

### User Story 3 — EAA/WCAG 2.2 AA (P0)
OTP field allows paste/autofill (`autocomplete="one-time-code"`); interactive targets ≥24×24 CSS px; Accessibility Statement page published. EAA fine figures (e.g. up to €100k DE) are `[HEURISTIC]` Level-3 estimates.

### User Story 4 — Rebooking + Referral + Gift Cards + Wallet Passes (P1)
`rebookIntervalDays` on Products triggers a consent-gated sweep job; referral grants bidirectional credit (visits or money, per instance setting); gift cards are issued/redeemed/refunded through an append-only transaction journal; wallet passes (.pkpass/Google JWT) update on booking change without a native app.

### User Story 5 — Telegram Mini App Storefront (P1)
`/book` wrapped with Telegram initData HMAC verification on backend; payment links for tips/add-ons via staffBot after the **Completed Visit**. Fiat allowed for offline services only.

### User Story 6 — Embed Widget + Intake Forms + Dashboard + Reviews (P2)
Configurable runtime CSP `frame-ancestors` for `/book`; JSON field constructor in Products; SQL report of utilization and rebook-rate in `/admin`; Stripe Tax; review request after completed visit, OWNER moderation, display on product page.

## Functional Requirements

### P0 — Payment & Compliance

- **FR-018-01**: Replace the raw card form in `DepositPayment.tsx` / `stripeGateway.ts` with Stripe Express Checkout Element (Apple Pay, Google Pay, Link, LPMs, Klarna) rendered at top of checkout; show total (with taxes/deposit) on the first screen. Existing PaymentElement remains as fallback when Express Checkout reports `available = false` (no wallet / unsupported browser). The "ready" state is reached when Stripe's `onReady`/`available` callback fires.
- **FR-018-02**: At booking time, in the same DB transaction as the reservation write, store a consent snapshot row in **`BookingConsentSnapshots`**: `reservationId`, `policyVersion` (cancellation-policy config version), `policyHash` (SHA-256 of the rendered text), `policyText` (the exact snippet shown), `policyUrl`, `acceptedAt`, `channel` (`web` | `telegram` | `embed`), `locale`. The policy text is rendered from the product's `cancellationCutoffHours` + the instance cancellation-policy template. `ConsentRecords` (016) is NOT used — it is subscription-only (`planVersion` required).
- **FR-018-03**: Retain dispute evidence for paid reservations ≥370 days in **`ConsentRetentionExemption`**: `reservationId` (UNIQUE), `stripeCustomerId`, `ipHash`, `emailHash`, `retainedUntilTs` (= paid-at + 370 days), `reason` (`visa_ce3_0` | `legal`), `policyVersion`, `disputeOpenedAt`, `disputeClosedAt`, `purgedAt`. Salted `ipHash` and `emailHash` (normalized lowercase email + client IP, SHA-256 with per-instance `PII_HASH_SALT`) are captured at booking creation (`POST /api/booking`, where client IP is available) and finalized with `stripeCustomerId` and `retainedUntilTs = paidAt + 370d` in the payment transaction (`payment_intent.succeeded`) before the 90-day raw-PII purge. The raw-PII 90-day purge (`gdprPurge`) is NOT exempt and anonymizes both `RELEASED` reservations and completed `BOOKED` visits (`visitClosedAt < now() - 90d`) — only `ConsentRetentionExemption` and `BookingConsentSnapshots` outlive it. A nightly `disputeEvidencePurge` job sets `stripeCustomerId/ipHash/emailHash = NULL, purgedAt = now()` for rows past `retainedUntilTs` while no open dispute exists; rows with an open dispute (`disputeOpenedAt IS NOT NULL AND disputeClosedAt IS NULL`) are held until `disputeClosedAt + 370d`. Reads of hash columns are admin-only via a dedicated endpoint that writes an `AuditEvents` row (who, when, reservation, reason). Lawful basis: GDPR Art. 6(1)(f) legitimate interest (dispute defence), documented in a Legitimate Interest Assessment referenced from the privacy policy. Free-text notes / BookingIntents / TelegramOutbox purged at 30–90 days as today.
- **FR-018-04**: OTP field MUST allow paste/autofill (`autocomplete="one-time-code"`); interactive targets ≥24×24 CSS px measured in the focused state and with the virtual keyboard open; publish an Accessibility Statement page at `/accessibility` (all locales).

### P1 — Retention, Stored Value & Storefront

- **FR-018-05**: Add `rebookIntervalDays` to Products (null/0 = disabled). Sweep job `rebookSweep` selects customers whose last **Completed Visit** is older than `rebookIntervalDays` days, who have no future booking, and whose `messagingConsent` allows the channel. Per-customer prompt frequency cap: at most one prompt per `rebookIntervalDays` and at most one in 30 days (`SlotReservations.rebookPromptSentAt` on the latest reservation). Quiet hours per instance timezone. Lease 30 s + heartbeat; expired lease → row requeued once, then dropped to a manual-triage list (no second send). Telegram unavailable → fall back to Resend email for that customer if email consent exists.
- **FR-018-06**: Cancel intercept flow: on customer cancel, offer reschedule (minting a fresh reschedule token via `POST /api/booking/[id]/reschedule-token` authenticated by the valid unconsumed `cancelToken`, redirecting to the existing reschedule flow) before finalizing the cancellation. One intercept per cancel attempt; "cancel anyway" proceeds immediately.
- **FR-018-07**: Gift cards = closed-loop, non-reloadable merchant store credit in **money** (`amountMinor` bigint + ISO `currency`), held by a `users` account. They are NOT written to `CreditLedger` (visits-only, 016 invariant).
  - **Issue**: purchased via an order (Stripe payment) or issued by OWNER/staff as compensation (`origin`: `purchased` | `compensation` | `referral`). Card `code` is 128-bit random, stored only as `codeHash` (same pattern as `cancelTokenHash`); shown once to the buyer, redeemed by code.
  - **State machine**: `ISSUED → ACTIVE` (on redeem-by-code / claim), `ACTIVE → REDEEMED` (balance reaches 0; partial redemption keeps `ACTIVE` with balance decreasing), `REDEEMED → ACTIVE` (refund restores balance), `ACTIVE|REDEEMED → EXPIRED` (expiry sweep; balance forfeited), `ISSUED|ACTIVE → CLAWBACK` (OWNER only, fraud/chargeback; balance 0, no further redemption). Reissued cards are new records.
  - **Journal**: every balance change is an append-only `GiftCardTransactions` row (`issue` | `redeem` | `refund` | `clawback` | `expire`), `UNIQUE(giftCardId, type, sourceRef)` for idempotency, `balanceMinor` ≥ 0 enforced in the same transaction under `pg_advisory_xact_lock(hashtext('giftcard:' || id))`. API writes to both collections are locked (`create/update/delete: () => false`).
  - **Refund path**: a reservation paid with a gift card refunds to the same card (`refund` row); if the card is `CLAWBACK`/`EXPIRED`, the refund goes to the original cash payment method instead.
  - **Transferable**: yes — anyone presenting the code can redeem it until claimed; after claim the card is bound to one `users` account. Recipient email hash (if the buyer names a recipient) is stored as restricted pseudonymous data and never used as a uniqueness key.
  - **Validity**: default 5 years, seller-configurable within legal bounds of the merchant's jurisdiction (never shorter than the law allows); no hard expiry where the law forbids it. No cash-out.
  - **Purchase of gift cards is feature-flagged OFF by default** until the OWNER records the merchant's jurisdiction check for stored-value/e-money rules (`FeatureSettings.giftCardJurisdictionCheckAt`). No jurisdiction table is shipped; the waiver is the only source of this rule.
- **FR-018-08**: Referral. A `users` account holder owns one active `ReferralCodes` code (128-bit random, UNIQUE, opaque, reusable up to `referralPerUserCap`). Pairing happens when the referee — a **different** `users` account — redeems the code; `ReferralRedemptions` enforces `UNIQUE(refereeUserId)` (one referral per referee, ever) and `UNIQUE(codeId, refereeUserId)`. Self-referral block: `referrerUserId ≠ refereeUserId` AND `referrerEmailHash ≠ refereeEmailHash` (hash of normalized email). Guest bookings cannot pair: the referee must activate an email-verified account before the first paid booking completes. Vesting: referrer credit on the referee's first **Completed Visit**; referee credit on the same event. Booking cancelled/refunded/no-show before that → no grant. Refund after vesting → compensation clawback row on the next refund (no negative balance). Reward kind per instance setting: `visit` → `CreditLedger` grant, integer credits, `sourceRef = referral:<redemptionId>:referrer` / `:referee` (idempotent on the existing `UNIQUE(client_id, source_ref, type)`), `grantType='referral'`, `expiresAt` per setting; `money` → `GiftCards` row with `origin='referral'` + `issue` transaction. Caps: per-referrer cap N redemptions, per-instance monthly liability cap (setting, default OFF until set); exceeding the cap → pairing rejected with `REFERRAL_CAP_REACHED`. Code expiry per instance setting (`referralExpiryDays`, default `null` = no expiry); the vested credit lot expires per the same setting — there is no link to gift-card validity.
- **FR-018-09**: Wallet passes (.pkpass + Google Wallet JWT) for a reservation: serialNumber unique per platform, minimal PII on the pass face (service title, date/time, resource name — no phone/email). Push updates on booking change/cancellation through an Apple PassKit web service (register/unregister/update endpoints including `[serialNumber]`, `updateToken` stored on `WalletPasses`) and the Google Wallet API. Failure: log + retry 3× then degrade to a static pass (no push). Signing keys: Apple pass certificate + Google service account, per instance, expiry monitored (runbook item).
- **FR-018-10**: Telegram Mini App storefront: verify `initData` HMAC-SHA-256 on backend with constant-time compare, `auth_date` not older than 24 h, bind `telegram_user_id` to the booking session; `/book` keeps working in a normal browser (no Telegram → no initData → no TMA features). Payment links for tips/add-ons via staffBot once the reservation is a **Completed Visit**: `POST /api/staff/payment-links` (role `OPERATOR`+, i.e. `OPERATOR`/`OWNER`, instance-scoped, audit event, persisted in `PaymentLinks`), body `{ orderId, kind: tip|add_on, amountMinor, currency }`, `amountMinor ≤ paymentLinkMaxMinor` (instance setting), link TTL 24 h, idempotent on `UNIQUE(orderId, kind)`, the merchant's usual Stripe fee applies, no pass-through setting. Fiat allowed for offline services only (`bookable` product with physical presence; digital products → rejected `FIAT_NOT_ALLOWED_FOR_DIGITAL`).

### Cross-cutting: FR-018-15 · P2 — Embed, Ops & Reviews: FR-018-11–14, FR-018-17

- **FR-018-11**: Embed widget: runtime per-path CSP header `frame-ancestors` for `/book/*` built from an instance setting `embedAllowedOrigins` (https origins only, validated, no wildcards, max 20); `X-Frame-Options` omitted on that path. All other paths keep the static `frame-ancestors 'self'` + `X-Frame-Options: SAMEORIGIN` in production. Known limitation documented: embedded checkout in Safari/Firefox may block Apple Pay (third-party cookie/IFrame restrictions) — "open in new tab" fallback link shown.
- **FR-018-12**: Intake forms: OWNER-only authoring; schema stored as `intakeFormSchema` JSON in Products (one form per service/product, max 20 fields, whitelisted field types only — no file upload in this scope); responses stored on `SlotReservations.intakeResponses`. Responses may contain sensitive data: they are anonymized (set to NULL) by `gdprPurge` at 90 days (both `RELEASED` reservations and completed visits past `visitClosedAt + 90d`) with the rest of the reservation PII; access admin-only.
- **FR-018-13**: Operator dashboard: SQL report of utilization + rebook-rate keyed on Completed Visits (API `/api/admin/reports/ops` + UI dashboard), OWNER+ only, read-only, p95 ≤2 s at 100k reservations.
- **FR-018-14**: Stripe Tax: `tax_regions` list configured per merchant instance; Stripe Tax calculation on Express Checkout totals (tax included, not added); supported: CJ/OSS regions; RSU/EDT regions excluded (Stripe unavailable in RU). No Stripe Tax registration in a region → prices shown tax-inclusive with a notice.
- **FR-018-15**: PII hashing and secrets. IP/email hashing = SHA-256 with per-instance salt (env `PII_HASH_SALT`), hash stored only, never logged. Secrets — staffBot token, Telegram bot token + initData secret, Stripe webhook signing secret, payment-link API key, Apple pass signing key/cert, Google Wallet service-account key: key-per-instance storage (env/vault), documented rotation window, none in version control. Structured logs/telemetry never contain raw IP, email, codes, or tokens (constitution quality gate). Retention review cadence (6 months) for the dispute-evidence hashes is recorded in the instance's privacy documentation.
- **FR-018-16**: *(reserved — was a duplicate of FR-018-14; merged on 2026-12-06. Do not reuse the number.)*
- **FR-018-17**: Reviews: 24 h after a **Completed Visit**, a review request is sent via the customer's messaging channel (same consent rule as FR-018-05, one request per reservation tracked via `SlotReservations.reviewRequestSentAt`). Submission: 1–5 stars + free text (max 1000 chars), linked to the reservation (verified visit), by the booking customer only. Moderation: reviews are `PENDING` until OWNER publishes (`PUBLISHED` | `REJECTED`); rejection requires no reason stored beyond an internal note. Display: published reviews on the product page (average + list), no reviewer contact data, free text rendered as plain text. Published review text is public content: the author can delete their review at any time; rejected reviews are deleted after 180 days; reviewer contact data is never stored on the review row (identity = `users` relationship, admin-only).

## Non-Functional Requirements
- **NFR-018-01**: All DB migrations complete in ≤30 s each on an empty DB and ≤30 s each on a 100k-reservation DB; zero downtime (Expand/Contract, no destructive drops in one step). Migration count is derived from `migrations.md` (MIG-01…MIG-09), not asserted in this line.
- **NFR-018-02**: Idempotency: duplicate webhook/event/sweep processing yields **exactly 0** duplicate credit grants, gift-card transactions, referral pairings, or payment links (enforced by UNIQUE constraints, verified by replay tests).
- **NFR-018-03**: EAA compliance: Lighthouse a11y score ≥90 on `/book`, zero axe-core critical violations, WCAG 2.2 AA.
- **NFR-018-04**: Telegram fiat policy: 100% of fiat attempts for digital goods rejected; 0 false rejections for offline services.
- **NFR-018-05**: Our mount path (page load → Express Checkout element mounted and `onReady` fired, Stripe.js loaded) adds ≤300 ms p95 server-side/own-JS budget on a mid-range Android profile; the Stripe-hosted wallet button render time and conversion uplift are outside our control and tracked as KPI, not as an NFR.
- **NFR-018-06**: Retention query p95 ≤50 ms at 1M `ConsentRetentionExemption` rows (index on `retainedUntilTs`); `disputeEvidencePurge` processes 10k expired rows in ≤5 min; `rebookSweep` 100k reservations in ≤5 min.
- **NFR-018-07**: No raw IP, email, gift-card code, referral code, or secret appears in logs or telemetry (log-scan test).

## Business Outcomes & Ownership
- **KPI 1** `[HEURISTIC]`: Mobile checkout conversion +20% (Before: 2.8% → After: ≥3.4%). **KPI 2** `[HEURISTIC]`: 2nd-visit retention within 27 days improves vs. pre-018 baseline (baseline to be measured in pilot). Both are priors from research (Rewardly L3 correlations, `[UNRELIABLE: LEVEL 3]`); the 14-day live pilot with real payments is the gate for updating the baseline.
- **Owner**: Product lead (undreseller) + engineering lead.
- **External close signal**: First live merchant pilot with real payments within 14 days post-ship.

## Fallback Strategies
- Stripe unavailable: queue payment intent retry via outbox; show "payment pending" UI. Express Checkout unavailable (no wallet) → PaymentElement fallback.
- Telegram bot down: fall back to Resend email for rebooking prompts / review requests (only if email consent exists).
- Wallet pass push failure: log + retry 3×; degrade to static pass.
- Apple/Google pass web-service endpoint failure: pass stays valid; update is retried on next outbox dispatch.

## Edge Cases
- gdprPurge conflict: raw PII (name/phone/email/notes/intake responses) is anonymized at 90 days as today; `BookingConsentSnapshots` (policy text — no customer PII) and `ConsentRetentionExemption` (hashes + Stripe Customer ID) are the only records kept ≥370 days, then purged by `disputeEvidencePurge`.
- Telegram: fiat only for offline services; digital features → rejected (Stars adapter is a future spec).
- Expand/Contract for all migrations (Principle X) — see `migrations.md`.
- N=0: empty product list → "no services" state; N=1: single product renders without composite UI; N=MAX (6 items): reject 7th with 422 `COMPOSITE_TOO_LONG`.
- Referral codes: opaque, unguessable, generated from 128 bits of cryptographically random data; code UNIQUE; one-referral-per-referee pairing enforced by `UNIQUE(refereeUserId)`; codes are only assignable (not transferable) and expire per instance setting.
- Gift card: concurrent redemption of the last balance by two sessions → serialized by advisory lock; second gets `INSUFFICIENT_GIFT_CARD_BALANCE`. Replay of a redeem request → no-op on the `UNIQUE` constraint. Code brute force → rate-limited (10 attempts / hour / IP) + 128-bit space.
- Referral: same account redeems own code → 422 `SELF_REFERRAL`; already-referred referee → 422 `ALREADY_REFERRED`; refund of the vesting booking before it becomes a Completed Visit → no grant; refund after vesting → clawback compensation row.
- EAA measurement: interactive targets are measured with the virtual keyboard open (mobile) and with focus states — targets must be ≥24×24 CSS px in the focused state, not only at rest.
- Race conditions: idempotency keys on all money/credit mutations; CAS on `refund_attempt_id`; advisory locks per client / per gift card.
- Dispute open at `retainedUntilTs` → evidence row retained until `disputeClosedAt + 370d`.
- Embed: allowlist empty → `/book` behaves as today (no framing).

## Money Semantics (summary)
| Instrument | Unit | Storage | Idempotency | Balance guard |
| --- | --- | --- | --- | --- |
| Visit credit (016) | integer visits | `credit_ledger` | `UNIQUE(client_id, source_ref, type)` | lot accounting |
| Referral reward, kind `visit` | integer visits | `credit_ledger`, `grantType='referral'` | same, `sourceRef=referral:<redemptionId>:<side>` | lot accounting |
| Gift card / referral reward, kind `money` | `amountMinor` + currency | `gift_cards` + `gift_card_transactions` | `UNIQUE(giftCardId, type, sourceRef)` | advisory lock + `balanceMinor ≥ 0` |
