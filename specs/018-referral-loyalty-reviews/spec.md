# Feature Specification: Referral + Loyalty Program + Reviews (018)

> "В чём сила, кодер? Сила в бэкапах." — _Брат_

## Clarifications

### Session 2026-11-30
- Q: Referral program reward structure → A: Both sides receive a fixed credit amount (1 visit / fixed value) added to CreditLedger (016); anti-abuse via grant_ref dedup and self-referral block.
- Q: Gift card validity/refund policy → A: No hard expiry (legal max, default 5y), non-refundable for cash, transferable; validity window seller-configurable within legal bounds.
- Q: Consent/evidence retention → A: 370 days (covers Visa CE 3.0 120–365d + buffer), lawful basis legitimate interest (fraud/dispute defence), documented in privacy policy.
- Q: Wallet passes → A: Apple Wallet + Google Wallet passes with pass-update push on booking change/cancellation; no native app.
- Q: Intake forms authoring/storage → A: OWNER-only authoring; form schema stored as JSON in Products (one form per service/product); responses stored on Booking.

**Feature Branch**: `specs/018-referral-loyalty-reviews` (Planning phase — Constitution Principle IX) → `018-referral-loyalty-reviews` (Implementation phase)
**Repository**: `UnderUndre/undreseller` · **Baseline**: post-017 + 016 (CreditLedger, ConsentRecords)
**Created**: 2026-11-30
**Status**: Draft (clarify pending)
**Source Research**: `undreplans/docs/projects/undreseller/researches/undreseller-018.md`

## Business Problem & Baseline

017 BLOCKER/CRITICAL remediation and 016 subscriptions (CreditLedger, ConsentRecords, MembershipPlans) are hard prerequisites. On top of that foundation, undreseller needs 6 feature groups: mobile payment friction removal (Stripe Express Checkout Element), dispute/evidence protection under Visa CE 3.0, EAA/WCAG 2.2 AA compliance, rebooking/referral/loyalty loop, Telegram Mini App storefront + payment-link tips, and embed widget + intake forms + dashboard + Stripe Tax. Critical defect to resolve: 90-day gdprPurge conflicts with 120–365 day Visa CE 3.0 evidence window.

## Scope

**In Scope (P0)**:
- Express Checkout Element (Apple/Google Pay, Link, LPMs, Klarna) in DepositPayment + stripeGateway
- Consent snapshot (version/hash of cancellation policy) + retain Stripe Customer ID + IP/email hash ≥370 days (exempt from 90-day gdprPurge)
- EAA/WCAG 2.2 AA: SC 3.3.8 (paste/autofill OTP), 2.5.8 (24×24 px targets), Accessibility Statement page

**In Scope (P1)**:
- Rebooking Loop (`rebookIntervalDays` in Products + sweep job via TelegramOutbox/Resend)
- Cancel Intercept (cancel intercept flow)
- Gift Cards (digital certificates on top of CreditLedger 016)
- Wallet Passes (.pkpass + Google Wallet JWT)
- Referral (bidirectional credit on both sides)
- Telegram Mini App storefront (initData HMAC verification) + Payment Link tips (fiat allowed for offline services only)

**In Scope (P2)**:
- Embed Widget (CSP `frame-ancestors` for `/book`)
- Intake Forms (JSON constructor in Products instead of single `customerNotes`)
- Operator Dashboard (utilization + rebook-rate over SlotReservations)
- Stripe Tax

**Out of Scope**: native mobile app, 011 multitenant, two-way Google Calendar (005 frozen), voice AI secretary, new payment providers.

## User Scenarios & Testing

### User Story 1 — Express Checkout at Booking (P0)
Customer on mobile sees Apple/Google Pay/Link/LPMs/Klarna at top of checkout; conversion lift per Stripe $1.4T experiment (2x CR early Apple Pay, +7.4% LPM, +14% Link). Transparent total on first screen.

### User Story 2 — Dispute Evidence Protection (P0)
Consent snapshot of cancellation policy stored at booking; Stripe Customer ID + IP/email hash retained ≥370 days (legitimate interest) while free-text notes purged at 90 days. Enables Visa CE 3.0 (2 prior unchallenged tx 120–365d, ≥2 matching identifiers).

### User Story 3 — EAA/WCAG 2.2 AA (P0)
OTP field allows paste/autofill (`autocomplete="one-time-code"`); interactive targets ≥24×24 CSS px; Accessibility Statement page published. Protects against EAA fines (up to €100k DE).

### User Story 4 — Rebooking + Referral + Loyalty Loop (P1)
`rebookIntervalDays` on Products triggers sweep job; referral grants bidirectional credit via CreditLedger; gift cards issued on CreditLedger; wallet passes (.pkpass/Google JWT) without native app.

### User Story 5 — Telegram Mini App Storefront (P1)
`/book` wrapped with Telegram initData HMAC verification on backend; payment links for tips/add-ons via staffBot at `Complete` status. Fiat allowed for offline services; digital goods require Stars adapter.

### User Story 6 — Embed Widget + Intake Forms + Dashboard (P2)
Configurable CSP `frame-ancestors` for `/book`; JSON field constructor in Products; SQL report of utilization and rebook-rate in `/admin`; Stripe Tax integration.

## Functional Requirements

### P0 — Payment & Compliance
- **FR-018-01**: Replace raw card form in `DepositPayment.tsx` / `stripeGateway.ts` with Stripe Express Checkout Element (Apple Pay, Google Pay, Link, LPMs, Klarna) rendered at top of checkout; show total (with taxes/deposit) on first screen.
- **FR-018-02**: Store consent snapshot (version, SHA-256 hash, AND effective policy text snippet with policy URL) on `ConsentRecords` (016) at booking time.
- **FR-018-03**: Retain tokenized Stripe Customer ID + IP/email hash on paid bookings for ≥370 days (legitimate interest), exempt from 90-day gdprPurge. Retention mechanics: dedicated `ConsentRetentionExemption` table (booking_id, retained_until, reason, policy_version); the retention exemption index on `ConsentRecords` covers paid bookings only; the hash is purged together with the booking when the dispute window closes. Free-text notes/BookingIntents/TelegramOutbox purged at 30–90 days.
- **FR-018-04**: OTP field MUST allow paste/autofill (`autocomplete="one-time-code"`); interactive targets ≥24×24 CSS px; publish Accessibility Statement page.

### P1 — Retention & Storefront
- **FR-018-05**: Add `rebookIntervalDays` to Products; sweep job via TelegramOutbox/Resend sends rebooking prompt at interval.
- **FR-018-06**: Cancel intercept flow: on customer cancel, offer reschedule before finalizing.
- **FR-018-07**: Gift cards as digital certificates on CreditLedger (016); no hard expiry (legal max, default 5y), non-refundable for cash, transferable; validity window seller-configurable within legal bounds; state machine: ISSUED → ACTIVE → REDEEMED (partial redemption allowed, balance decreases) → EXPIRED/CLAWBACK (zero balance, no further redemption); reissued cards are new records; refund path for bookings paid with a gift card refunds to the same card, not cash.

- **FR-018-08**: Referral grants bidirectional fixed credit (1 visit / fixed value) to both referrer and referee via CreditLedger; anti-abuse via grant_ref dedup + self-referral block (email-hash match); credit vesting: immediate for referrer, on referee's first booking for referee; double-grant guard on the same booking; expiry follows GiftCard rules (≥ legal max, seller-configurable).
- **FR-018-09**: Wallet passes (.pkpass + Google Wallet JWT) with push updates on booking change/cancellation; no native app.
- **FR-018-10**: Telegram Mini App storefront: verify initData HMAC on backend; payment links for tips/add-ons via staffBot at `Complete` status. Payment Link API endpoint `/api/staff/payment-links` (staffBot) issues a token-bound link per order; fiat allowed for offline services only; digital goods via Stars adapter.

### P2 — Embed & Ops
- **FR-018-11**: Embed widget via configurable CSP `frame-ancestors` for `/book`.
- **FR-018-12**: Intake forms: OWNER-only authoring; schema stored as JSON in Products (one form per service/product); responses stored on Booking.
- **FR-018-13**: Operator dashboard: SQL report of utilization + rebook-rate over SlotReservations in `/admin`.
- **FR-018-14**: Stripe Tax integration.
- **FR-018-15**: Off-chain PII handling: IP/email hashing — SHA-256 with per-project salt, stored hash only (no raw values); hash exposure is restricted to the dispute window (≥370d). Secrets — staffBot token, Telegram initData secret, Stripe webhook signing secret, payment-link API key, .pkpass signing key, Google JWT key: key-per-instance storage (env/vault), documented rotation window, none in version control.
- **FR-018-16**: Stripe Tax + jurisdictions: tax Regions configurable per merchant (tax_regions list); Stripe Tax applied on Express Checkout Element totals (included, not added); CJS/OSS regions supported; RSU/EDT regions excluded (Stripe unavailable in RU). GDPR: ConsentRecords/hash access audit trail documented; retention review cadence (6 months) recorded in the instance's privacy documentation.

## Non-Functional Requirements
- **NFR-018-01**: All DB migrations complete in ≤30s on empty DB; zero downtime (Expand/Contract, no destructive drops in one step). Migration count derived from data model (column groups + new tables): Products (2 cols), Bookings (2 cols), CreditLedger (grantType), GiftCards, ReferralCodes, WalletPasses → minimum 6 migrations; target ≤30s per named migration on a fresh empty DB.
- **NFR-018-02**: Idempotency: duplicate webhook/event processing yields ≤0.01% duplicate credit grants (dedup via grant_ref).
- **NFR-018-03**: EAA compliance: Lighthouse a11y score ≥90, zero axe-core critical violations, WCAG 2.2 AA.
- **NFR-018-04**: Telegram fiat policy: 100% of fiat attempts for digital goods rejected; 0 false rejections for offline services.
- **NFR-018-05**: Express Checkout Element renders in ≤200ms p95 on 3G; conversion uplift ≥2x for Apple Pay early placement.
- **NFR-018-06**: Consent retention query p95 ≤50ms; retention job processes 10k records in ≤5min.

## Business Outcomes & Ownership
- **KPI**: Mobile checkout conversion +20% (Before: 2.8% → After: ≥3.4%); retention to 2nd visit 27d median → 3rd visit return >80% — these are heuristic targets (Research: Rewardly L3 correlations, [HEURISTIC], unverified without live pilot); the pilot (14 days, real payments) is the gate for updating the baseline.
- **Owner**: Product lead (undreseller) + engineering lead.
- **External close signal**: First live merchant pilot with real payments within 14 days post-ship.

## Fallback Strategies
- Stripe unavailable: queue payment intent retry via outbox; show "payment pending" UI.
- Telegram bot down: fall back to Resend email for rebooking prompts.
- Wallet pass push failure: log + retry 3x; degrade to static pass.

## Edge Cases
- gdprPurge conflict: retain tokenized Stripe Customer ID + IP/email hash + consent snapshot ≥370 days for paid bookings; purge free-text notes/BookingIntents/TelegramOutbox at 30–90 days.
- Telegram: fiat only for offline services; digital features via Stars adapter.
- Expand/Contract for 5 migrations (Principle X).
- N=0: empty product list → show "no services" state; N=1: single product renders without composite UI; N=MAX (6 items): reject 7th with 422 COMPOSITE_TOO_LONG.
- Referral codes: opaque, unguessable, generated from 128 bits of cryptographically random data; code UNIQUE; one-referral-per-referee pairing enforced; codes are only assignable (not transferable) and expire per GiftCard rules.
- EAA measurement: interactive targets are measured with the virtual keyboard open (mobile) and with focus states — targets must be ≥24×24 CSS px in the focused state, not only at rest.
- Race conditions: idempotency keys on all money/credit mutations; CAS on refund_attempt_id.
