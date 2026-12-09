# Legitimate Interest Assessment (LIA) — Dispute Evidence Retention (370 Days)

- **Controller**: Merchant instance operating `undreseller`
- **Specification**: `018-referral-loyalty-reviews` (FR-018-03, FR-018-15)
- **Lawful Basis**: GDPR Art. 6(1)(f) — Legitimate Interest (fraud prevention and payment dispute/chargeback defence, including Visa Compelling Evidence 3.0)
- **Review Cadence**: Every 6 months (recorded in instance privacy policy and runbook)

## 1. Purpose Test
Card networks (specifically Visa CE 3.0) allow merchants to defeat friendly-fraud chargebacks (reason code 10.4) by providing historical evidence of at least two prior undisputed transactions from the same payer between 120 and 365 days prior to the disputed transaction, matched across at least two identifiers (e.g., Stripe Customer ID, hashed email, hashed IP address) plus proof of accepted cancellation/refund terms.

Because `gdprPurge` anonymizes raw reservation and order PII (`customer_name`, `customer_phone`, `customer_email`, `customer_notes`, `intake_responses`) at 90 days, the controller cannot defend chargebacks occurring 120–365 days after payment without a strictly minimal pseudonymous retention record.

## 2. Necessity Test
- **Data Minimization**: Only `ConsentRetentionExemption` (`stripeCustomerId`, salted SHA-256 `ipHash`, salted SHA-256 `emailHash`, `policyVersion`, `retainedUntilTs`) and `BookingConsentSnapshots` (non-PII rendered cancellation policy text + SHA-256 hash) are retained beyond 90 days.
- **No Raw PII**: Plaintext emails, IP addresses, names, phone numbers, and free-text notes are NEVER stored in `ConsentRetentionExemption` and continue to be purged at 90 days.
- **Salted Pseudonymization**: Hashes use a per-instance secret `PII_HASH_SALT` (never logged, stored only in runtime environment/vault).
- **Strict Duration**: Retained for 370 days (`paidAt + 370 days` = 365-day Visa CE 3.0 window + 5-day settlement buffer), unless an active payment dispute exists, in which case retention extends to `disputeClosedAt + 370 days`. Nightly `disputeEvidencePurge` nulls the hash and Stripe Customer ID columns automatically once the window expires.

## 3. Balancing Test & Safeguards
- **Access Control**: Read access to `ConsentRetentionExemption` hash columns is restricted to `OWNER` via `/api/admin/dispute-evidence/[reservationId]`, which writes a mandatory `AuditEvents` record (actor, timestamp, reservationId, reason) on every access.
- **Transparency**: Customers are informed in the privacy policy and on the booking confirmation flow that pseudonymous payment-dispute evidence and policy acceptance snapshots are retained for 370 days under legitimate interest.
- **Data Subject Rights**: Customers may object under GDPR Art. 21; where no active dispute or statutory claim defence applies, the `OWNER` can purge the row manually following `docs/ops-runbook.md`.
