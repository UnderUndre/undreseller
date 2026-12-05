# Plan: Referral + Loyalty Program + Reviews (018)

## Architecture
- Extend CreditLedger (016) with gift card + referral grant types.
- Add consent snapshot to ConsentRecords (016) at booking; retention exemption via ConsentRetentionExemption table.
- Express Checkout Element replaces raw card form in DepositPayment/stripeGateway.
- Intake forms: JSON schema in Products, responses on Booking.
- Wallet passes: .pkpass (Apple) + Google Wallet JWT with push updates.
- Telegram Mini App: initData HMAC verification middleware on /book.
- Payment link (tips/add-ons): staffBot endpoint /api/staff/payment-links, token-bound per order (FR-018-10).
- Embed widget: CSP frame-ancestors config.
- Reviews (FR-018-15): approval + display of customer reviews on booking page / Telegram Mini App storefront (P2).

## Data Model Changes
- Products: +rebookIntervalDays, +intakeFormSchema (JSON)
- Bookings: +consentSnapshotId, +intakeResponses (JSON)
- CreditLedger: +grantType (gift_card, referral)
- New: GiftCards (amount, balance, recipient, expiry, transferable, status, unique recipient hash)
- New: ReferralCodes (code, referrer, referee, status; code 128-bit unique)
- New: WalletPasses (platform, serialNumber, authToken, bookingId)
- New: ConsentRetentionExemption (bookingId, retainedUntilTs, reason, policyVersion)

## Delivery Waves
- Wave A (P0): Express Checkout, consent snapshot + retention exemption, EAA compliance
- Wave B (P1): Rebooking, cancel intercept, gift cards, wallet passes, referral, TMA storefront, payment links
- Wave C (P2): Embed widget, intake forms, operator dashboard, Stripe Tax, reviews

## Migration Plan (Expand/Contract)
1. Add columns (nullable) → 2. Backfill → 3. Add constraints → 4. Drop old (separate release)