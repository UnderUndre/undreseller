# Tasks: 018-referral-loyalty-reviews

## Wave A (P0)
- T001: Add Express Checkout Element to DepositPayment.tsx
- T002: Update stripeGateway.ts for Apple/Google Pay/Link/LPMs/Klarna
- T003: Consent snapshot on ConsentRecords at booking
- T004: Retention exemption (370 days) in gdprPurge
- T005: EAA: OTP paste/autofill + 24×24 targets + Accessibility Statement

## Wave B (P1)
- T006: rebookIntervalDays field + sweep job (predicate: no booking within rebookIntervalDays; lease 30s + heartbeat with requeue-on-expiry)
- T007: Cancel intercept flow
- T008: Gift cards on CreditLedger (state machine ISSUED → ACTIVE → REDEEMED → EXPIRED)
- T009: Referral codes (128-bit unique codes) + bidirectional credit
- T010: Wallet passes (.pkpass + Google JWT) with push
- T011: Telegram Mini App initData HMAC middleware
- T012: Payment Link tips in staffBot (/api/staff/payment-links)

## Wave C (P2)
- T013: Embed widget CSP frame-ancestors
- T014: Intake forms JSON constructor in Products
- T015: Operator dashboard (utilization + rebook-rate)
- T016: Stripe Tax integration