# Migration Plan: 018-referral-loyalty-reviews (Expand/Contract)

4-phase zero-downtime protocol (Principle X). Each named migration is a separate Payload migration file under `src/migrations/`, ≤30 s on an empty DB and on a 100k-reservation DB (NFR-018-01). `CREATE INDEX CONCURRENTLY` cannot run inside a transaction — those migrations are emitted with `raw` statements outside `tx` (same handling as 016/017 non-locking indexes).

There is **no synthetic backfill**: no historical reservation ever had a consent snapshot, gift card, referral code or wallet pass. Columns added for them stay NULL on historical rows forever.

## Phase 1 — Expand (nullable additions + new tables + new global)

| # | Migration | DDL |
| --- | --- | --- |
| MIG-01 | `products` | +rebookIntervalDays (integer, nullable), +intakeFormSchema (jsonb, nullable), +reviewsEnabled (boolean, nullable) |
| MIG-01b | `users` | +messagingConsent (text, nullable in DDL, default 'none', backfilled; NOT NULL added in the contract phase) |
| MIG-02 | `slot_reservations` | +consentSnapshotId (integer, nullable, FK), +intakeResponses (jsonb, nullable), +rebookPromptSentAt (timestamptz, nullable), +visitClosedAt (timestamptz, nullable), +reviewRequestSentAt (timestamptz, nullable) |
| MIG-03 | `credit_ledger` | +grantType (text, nullable) |
| MIG-04 | booking consent | CREATE TABLE booking_consent_snapshots (serial PK, integer FK); UNIQUE(reservationId) |
| MIG-05 | retention | CREATE TABLE consent_retention_exemptions (serial PK, integer FK, +disputeClosedAt); UNIQUE(reservationId) |
| MIG-06 | stored value | CREATE TABLE gift_cards, gift_card_transactions (serial PK, integer FKs); UNIQUE(giftCardId, type, sourceRef), UNIQUE(codeHash), CHECK(balanceMinor ≥ 0) |
| MIG-07 | referral | CREATE TABLE referral_codes, referral_redemptions (serial PK, integer FKs); UNIQUE(code), UNIQUE(codeId, refereeUserId), UNIQUE(refereeUserId), partial UNIQUE(referrerUserId) WHERE status='ASSIGNED', CHECK(referrerUserId <> refereeUserId) |
| MIG-08 | wallet + payment links + reviews | CREATE TABLE wallet_passes, payment_links, reviews (serial PK, integer FKs); UNIQUE(platform, serialNumber), UNIQUE(orderId, kind), UNIQUE(reservationId) on reviews |
| MIG-09 | settings | CREATE TABLE feature_settings (new global) |

## Phase 2 — Dual-write & backfill

- MIG-01b backfill: `users.messaging_consent = 'none'` for NULL rows (batches), `SET NOT NULL DEFAULT 'none'` in the contract phase.
- MIG-03 backfill: `UPDATE credit_ledger SET grant_type = 'standard' WHERE grant_type IS NULL` (rate-limited batches, 10k rows/batch).
- MIG-01 backfill: none — `rebookIntervalDays` stays NULL (sweep disabled) until the OWNER sets it per product.
- Dual-write: none required — no existing column is being replaced (`customerNotes` remains alongside `intakeResponses`).
- Verified by `tests/int/schema-parity.int.spec.ts` (collections ↔ migrations) + `tests/int/migration-018.int.spec.ts` (N/N−1 parity: code at N−1 runs against schema N).

## Phase 3 — Cutover (read from new schema)

- Application reads switch to the new tables per wave (A: MIG-04/05; B: MIG-06/07/08; C: rest). Monitor: booking conversion, payment error rate, purge job durations. No destructive DDL.

## Phase 4 — Contract (separate release, after 2-week observation)

- Nothing is renamed or dropped in 018 — there are no "old columns" to remove.
- Allowed contract work: backfill completion of `grant_type` + `SET NOT NULL DEFAULT 'standard'` on `credit_ledger.grant_type`; `SET NOT NULL DEFAULT 'none'` on `users.messaging_consent` (with default ⇒ no table rewrite of existing rows on PG12+).
- `slot_reservations.consentSnapshotId` stays nullable (historical rows); the "paid booking must have a snapshot" rule is a service-layer invariant with a test, not DDL.

## Constraints added (Phase 1 unless noted)

- GiftCards: UNIQUE(codeHash), CHECK(balanceMinor ≥ 0), CHECK(amountMinor > 0)
- GiftCardTransactions: UNIQUE(giftCardId, type, sourceRef)
- ReferralCodes: UNIQUE(code); ReferralRedemptions: UNIQUE(codeId, refereeUserId), UNIQUE(refereeUserId), CHECK(referrerUserId <> refereeUserId)
- WalletPasses: UNIQUE(platform, serialNumber)
- PaymentLinks: UNIQUE(orderId, kind)
- BookingConsentSnapshots: UNIQUE(reservationId); ConsentRetentionExemption: UNIQUE(reservationId)

## Zero-downtime guards

- GiST EXCLUDE + pg_advisory_xact_lock (slot-level) — carried over from baseline
- CREATE INDEX CONCURRENTLY for all non-blocking indexes
- FK constraints added as NOT VALID in the expand migration, VALIDATE in a later migration (no full-table lock on `slot_reservations`)
- No NOT NULL without default on hot tables; no DROP COLUMN in the same step as any read path.
- Rollback: each expand migration has a tested down-path (DROP TABLE / DROP COLUMN of the *new* nullable objects only) used in CI against a snapshot; never applied after Phase 2 writes exist — roll forward instead.
