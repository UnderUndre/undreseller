# Operations Runbook — `undreseller` (Spec 018)

## 1. Dispute Evidence Retention & Inspection (FR-018-03)
- **Endpoint**: `GET /api/admin/dispute-evidence/<reservationId>?reason=<ticket-or-dispute-id>` (requires `OWNER` session).
- Every read writes an `AuditEvents` row (`action = 'dispute_evidence.read'`).
- **Active Dispute Hold**: When a Stripe dispute opens, set `disputeOpenedAt = now()` on `consent_retention_exemptions` for that `reservationId`. When resolved, set `disputeClosedAt = now()`; `disputeEvidencePurge` holds the row until `disputeClosedAt + 370 days`.
- **Manual Purge**: To honour a valid Art. 21 erasure request with no active dispute, set `stripe_customer_id = NULL, ip_hash = NULL, email_hash = NULL, purged_at = now()` on `consent_retention_exemptions` and record an `AuditEvents` entry.

## 2. Feature Flags & Instance Controls (`FeatureSettings` Global)
All monetization/growth flags are **OFF by default** and configurable only by `OWNER`:
- `giftCardPurchaseEnabled`: Requires `giftCardJurisdictionCheckAt` to be set first (waiver in `specs/018-referral-loyalty-reviews/business-plan-waiver.md`). Turning it OFF immediately returns HTTP 403 `GIFT_CARDS_DISABLED` on `POST /api/gift-cards/purchase` while existing issued cards remain redeemable.
- `referralPerUserCap` / `referralMonthlyCapMinor` / `referralVisitCapCount`: Set to `0` to halt new referral pairings without revoking already-vested rewards.
- `embedAllowedOrigins`: Must be exact `https://` origins (no wildcards, max 20). Clearing the list immediately restores strict framing isolation on `/book/*`.
- `taxRegions`: ISO country codes where Stripe Tax is registered. `RU` and `EDT` are excluded.

## 3. Secret Rotation & `PII_HASH_SALT` Warning (FR-018-15)
- **`PII_HASH_SALT` rotation**: Changing `PII_HASH_SALT` makes previously stored `ipHash`, `emailHash`, and `gift_cards.code_hash` digests non-comparable against newly hashed inputs!
  - **Before rotating**: Verify no open Visa CE 3.0 disputes require cross-matching old hashes, or schedule a planned migration window. Never commit `PII_HASH_SALT` to version control.
- **Telegram / Stripe / Payment Links secrets**: Rotate in vault/environment and restart the app. TMA `initData` tokens expire within 24 hours automatically.

## 4. Wallet Pass Certificates & Key Expiry (FR-018-09)
- **Apple Pass Type Certificate (`APPLE_PASS_CERT_PEM` / `APPLE_PASS_KEY_PEM`)**: Expires annually in Apple Developer Portal. Set a calendar alert 30 days prior to expiry; renew cert, update PEM env vars, and restart. Existing passes degrade gracefully to static passes if push fails 3×.
- **Google Wallet Service Account (`GOOGLE_WALLET_SERVICE_ACCOUNT_JSON`)**: Rotate service account JSON key every 180 days in GCP IAM, update env var, and revoke the prior key after confirming `/api/wallet/google/<serial>` returns 200.

## 5. Health & Nightly Jobs Monitoring (T011)
- Poll `GET /api/ops/health` to inspect last-run timestamps and error counts for:
  - `visit-close-sweep` (nightly — marks `slot_reservations.visit_closed_at`)
  - `gdpr-purge` (nightly — anonymizes 90d raw PII + `intake_responses`)
  - `dispute-evidence-purge` (nightly, after `gdpr-purge` — nulls expired 370d evidence)
  - `rebook-sweep` (nightly — consent-gated rebooking reminders)
  - `gift-card-expiry` (nightly — expires past-due gift cards)
  - `review-request-sweep` (nightly — 24h post-visit review requests + 180d rejected review purge)
- **6-Month Retention Review**: Every 6 months review `docs/legal/lia-dispute-evidence.md` and verify `dispute-evidence-purge` has zero overdue unpurged rows.
