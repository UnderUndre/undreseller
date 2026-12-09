# Plan: Referral + Loyalty Program + Reviews (018)

## Assumptions (explicit)

- Booking entity = `slot_reservations`; there is no `bookings` table. Customer identity for anything that holds value = `users` account (016 pattern: `credit_ledger.client → users`).
- `CreditLedger` is a visits-only journal. Money never enters it; gift cards get their own tables.
- `ConsentRecords` (016) stays subscription-only; booking consents go to `BookingConsentSnapshots`.
- Reservations have no `COMPLETED` status. A **Completed Visit** is materialised by `visitCloseSweep` as `slot_reservations.visitClosedAt`; referral vesting, rebooking and review requests key on it.
- Messaging consent = `users.messagingConsent` (none / email / telegram / both), explicit opt-in only.
- Telemetry: structured events + counters through the project's existing logging path. An OpenTelemetry SDK is not introduced in 018 (single-VPS modular monolith, no trace backend); revisited if a trace backend appears.
- RPO/RTO for the new money table `gift_card_transactions`: same database and backup chain as `orders` — RPO = last backup + WAL, RTO 4 h.
- Wave A of 017 is merged before any 018 implementation branch starts.
- Instance-level settings live in a new OWNER-only global `FeatureSettings` (project already uses globals: `ShopSettings`).
- No synthetic backfill of history: new tables start empty, new columns stay NULL on old rows.
- Gift-card purchase and referral are OFF by default per instance until the owner turns them on.

## Architecture

Modular monolith (Payload + Next.js), no new services. One domain module per feature group under `src/lib/`, raw-SQL writes inside the caller's transaction, collections API-locked.

| Group | Module | Notes |
| --- | --- | --- |
| Express Checkout | `src/components/booking/ExpressCheckout.tsx`, `src/lib/payments/stripeGateway.ts` | Replaces raw card form; PaymentElement fallback when no wallet is available |
| Consent snapshot | `src/lib/booking/consentSnapshot.ts` → `booking_consent_snapshots` | Written in the reservation transaction; policy text rendered from `cancellationCutoffHours` + locale |
| Dispute evidence | `src/lib/payments/disputeEvidence.ts` → `consent_retention_exemptions`; `src/jobs/disputeEvidencePurge.ts` | Salted IP/email hashes captured at booking creation (`POST /api/booking`); finalized with Stripe Customer ID + 370d expiry in `webhookHandlers.ts` |
| EAA | `DepositPayment.tsx`, `BookingFormOTP.tsx`, `src/app/[locale]/accessibility/page.tsx` | WCAG 2.2 AA targets ≥24×24 CSS px, OTP autocomplete, Accessibility Statement |
| Completed Visit | `src/jobs/visitCloseSweep.ts`, `src/lib/kernel/visitClose.ts` → `slot_reservations.visitClosedAt` | Marks BOOKED reservations whose end time has passed |
| Messaging consent | `users.messagingConsent`, `src/lib/consent/messaging.ts`, `src/lib/telegram/clientBot.ts` | Opt-in at booking / `/subscribe`; opt-out `/stop`, unsubscribe link |
| Rebooking | `src/jobs/rebookSweep.ts`, `SlotReservations.rebookPromptSentAt` | Keys on Completed Visit; consent-gated, frequency-capped, lease 30 s + heartbeat, requeue once |
| Cancel intercept | `src/app/[locale]/booking/cancel/page.tsx`, `src/components/booking/ConfirmCancelForm.tsx`, `POST /api/booking/[id]/reschedule-token` | Reschedule intercept before finalizing cancellation |
| Gift cards | `src/lib/giftCards/*.ts` → `gift_cards`, `gift_card_transactions` | Advisory lock per card, append-only journal, `UNIQUE(giftCardId, type, sourceRef)` |
| Referral | `src/lib/referrals/*.ts` → `referral_codes`, `referral_redemptions` | Vesting hook on the Completed Visit event; reward routed to `creditLedger.ts` (visit, `sourceRef=referral:<redemptionId>:<side>`) or `giftCards` (money) |
| Wallet passes | `src/lib/walletPasses/*.ts`, `src/app/api/wallet/...` | Apple web service (register/unregister `[serialNumber]` / updated / pass / logs) + Google Wallet JWT/REST |
| TMA storefront | `src/lib/telegram/miniApp.ts` (initData verify), `src/middleware.ts` on `/book` | `auth_date` ≤ 24 h, constant-time HMAC, user binding |
| Payment links | `src/collections/PaymentLinks.ts`, `src/app/api/staff/payment-links/route.ts` | OPERATOR+ (`OPERATOR`/`OWNER`), instance-scoped, audited, TTL 24 h, max amount, `UNIQUE(orderId, kind)` |
| Embed widget | `next.config.ts` + `src/middleware.ts` → runtime per-path headers for `/book/*` | Allowlist from `FeatureSettings.embedAllowedOrigins` |
| Intake forms | `Products.intakeFormSchema`, `SlotReservations.intakeResponses` | OWNER-only schema editor; responses anonymized at 90 d (both `RELEASED` and completed visits) |
| Dashboard | `src/app/api/admin/reports/ops/route.ts`, `src/app/[locale]/ops-dashboard/page.tsx` | SQL report over `slot_reservations` (OWNER+) |
| Stripe Tax | `stripeGateway.ts` + `FeatureSettings.taxRegions` | Tax-inclusive totals |
| Reviews (P2) | `src/lib/reviews/*.ts` → `reviews` | Verified-visit reviews, OWNER moderation, plain-text render |
| Settings | `src/globals/FeatureSettings.ts` | Caps, flags, origins, regions |

## Data Model Changes

Full detail in `data-model.md`. Summary (all PK/FK `serial`/`integer`):

- Products: +rebookIntervalDays, +intakeFormSchema, +reviewsEnabled
- Users: +messagingConsent
- SlotReservations: +consentSnapshotId, +intakeResponses, +rebookPromptSentAt, +visitClosedAt, +reviewRequestSentAt
- CreditLedger: +grantType ('standard' | 'referral') — visits only
- New tables: BookingConsentSnapshots, ConsentRetentionExemption (+disputeClosedAt), GiftCards, GiftCardTransactions, ReferralCodes, ReferralRedemptions, WalletPasses, PaymentLinks, Reviews
- New global: FeatureSettings

## Dependencies (zero copyleft)

Wallet pass signing (.pkpass ZIP + PKCS#7/manifest signing and Google Wallet RS256 JWT) uses native Node.js `crypto` + `zlib` so no extra runtime dependencies are required; Stripe Tax and Express Checkout use the existing pinned `stripe` / `@stripe/*` packages.

## Contracts

- `POST /api/staff/payment-links` — req `{orderId, kind, amountMinor, currency}`; 201 `{url, expiresAt}`; 403 non-OPERATOR+; 422 `AMOUNT_OVER_LIMIT` | `FIAT_NOT_ALLOWED_FOR_DIGITAL`; 409 replay with different body.
- `GET /api/wallet/[platform]/[serialNumber]` (Apple web service: register `POST /api/wallet/v1/devices/<deviceId>/registrations/<passType>/<serialNumber>`, unregister `DELETE` same path, updated serials `GET /api/wallet/v1/devices/<deviceId>/registrations/<passType>`, latest pass `GET /api/wallet/v1/passes/<passType>/<serialNumber>`, log `POST /api/wallet/v1/logs`).
- `POST /api/referral/redeem` — req `{code}`; 200 `{status:'PAIRED'}`; 422 `SELF_REFERRAL` | `ALREADY_REFERRED` | `REFERRAL_CAP_REACHED` | `CODE_INVALID`; rate-limited.
- `POST /api/gift-cards/redeem` — req `{code}`; 200 `{balanceMinor, currency}`; 404 invalid code; 422 `INSUFFICIENT_GIFT_CARD_BALANCE` on payment apply; rate-limited 10/h/IP.
- `GET /api/admin/dispute-evidence/[reservationId]` — admin-only; writes `AuditEvents` row on every read.
- `POST /api/booking/[id]/reschedule-token` — req `{cancelToken}`; 200 `{rescheduleToken}` for cancel-intercept redirect without consuming cancelToken.
- `GET /api/reviews?product=<id>` — published only; `POST /api/reviews` — author = booking customer, reservation has `visitClosedAt`.

## Delivery Waves

- **Wave A (P0)**: Express Checkout, consent snapshot + dispute evidence + purge job, EAA compliance. One implementation branch/PR.
- **Wave B1 (P1, money)**: gift cards, referral (depends on B1 for kind=money), settings global. One branch/PR.
- **Wave B2 (P1, retention + storefront)**: rebooking, cancel intercept, wallet passes, TMA storefront, payment links. One branch/PR.
- **Wave C (P2)**: embed widget, intake forms, operator dashboard, Stripe Tax, reviews. One branch/PR.

WIP cap (Principle XIII): at most 2 of these branches in flight at once; order A → B1 → B2 → C.

## Migration Plan (Expand/Contract)

See `migrations.md`: 1. Add nullable columns + new tables (MIG-01…09) → 2. Backfill `grant_type` only (no synthetic data) → 3. Cutover reads per wave → 4. Contract: `NOT NULL DEFAULT 'standard'` on `credit_ledger.grant_type` only; nothing is dropped in 018.

## Operations

- Jobs: `visitCloseSweep` (nightly), `disputeEvidencePurge` (nightly, after `gdpr-purge`), `rebookSweep` (nightly), `giftCardExpiry` (nightly), `reviewRequestSweep` (nightly) — all registered in `payload.config.ts` tasks with `retries` and lease.
- Health: job last-run timestamps exposed in `/api/ops/health` (existing ops group); runbook items for Apple pass certificate expiry and Google service-account key rotation.
- Runbook additions: how to lift/inspect a retention exemption, how to disable gift cards/referral per instance (flags), how to rotate `PII_HASH_SALT` (old hashes become unverifiable — document before rotation).
- Logging: structured logs with `reservationId` only; no raw IP/email/codes/tokens (NFR-018-07).
