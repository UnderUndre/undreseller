# Migration Plan: 018-referral-loyalty-reviews (Expanded/Contract)

4-phase zero-downtime protocol (Principle X). Migrations are applied in this order; backfill runs between phases 2 and 3.

## Phase 1 — Expand (nullable additions + new tables, no locks)
1. MIG-01: Products +rebookIntervalDays (integer, nullable) — backfill live
2. MIG-02: Bookings +consentSnapshotId (uuid, nullable), +intakeResponses (jsonb, nullable) — backfill from Products, BookingIntents
3. MIG-03: CreditLedger +grantType (text, nullable) — backfill 'standard'
4. MIG-04: New tables GiftCards, ReferralCodes, WalletPasses, ConsentRetentionExemption (CREATE TABLE, no locks)

## Phase 2 — Dual-write & backfill
5. MIG-05: Backfill GiftCards/ReferralCodes/WalletPasses rows from existing bookings; Read new columns (consentSnapshotId), Apply gift card/referral grant events to CreditLedger (grantType); Verified with automated CI (identity test + integration test)

## Phase 3 — Cutover (read from new schema)
6. MIG-06: Cutover application reads to new schema; monitor metrics; no destructive DDL

## Phase 4 — Contract (separate release, after 2-week observation)
7. MIG-07: Drop old columns (nullable no longer needed) — Schedule in a separate release after the 14-day observation window

## Constraints added (Phase 2/3)
- GiftCards: UNIQUE(recipientEmailHash), balance ≥ 0
- ReferralCodes: UNIQUE(code), referee one-per-referee
- WalletPasses: UNIQUE(serialNumber) per platform
- ConsentRecords: UNIQUE(consentSnapshotId)

## Zero-downtime guards
- GiST EXCLUDE + pg_advisory_xact_lock (slot-level) — carried over from baseline
- CREATE INDEX CONCURRENTLY for all non-blocking indexes
- No NOT NULL without default on hot tables; no DROP COLUMN in the same step as any read path.
