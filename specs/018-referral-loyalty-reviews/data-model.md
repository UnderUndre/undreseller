# Data Model: 018-referral-loyalty-reviews (Updated after SpecKit Review)

Extends 016 (CreditLedger, ConsentRecords) and 017 baselines. All changes follow the 4-phase Expand/Contract protocol (Principle X: no destructive DDL in hot tables, nullable-only expand, separate release for contract).

Naming: the booking entity is `slot_reservations` — the project has no `bookings` table. Every new collection is API-write-locked (`create/update/delete: () => false`, `read: adminOnly`); rows are written through domain services with raw SQL inside the caller's transaction (same pattern as 016 `creditLedger.ts`).

Definitions: **Completed Visit** is materialised as `slot_reservations.visitClosedAt` by `visitCloseSweep` (spec.md Definitions); there is no `COMPLETED` reservation status.

## Instance settings (new global `FeatureSettings`, OWNER-only)

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| giftCardPurchaseEnabled | boolean | false | Jurisdiction check must be recorded first (FR-018-07) |
| giftCardValidityDays | integer | 1825 | Clamped to the merchant jurisdiction's legal bounds |
| referralRewardKind | select `visit` \| `money` | `visit` | Where the reward is written |
| referralVisitCredits | integer | 1 | kind = visit |
| referralMoneyMinor | number | 0 | kind = money |
| referralExpiryDays | integer | null | null = no expiry; applies to both the code and the vested credit lot |
| referralPerUserCap | integer | 50 | Redemptions per referrer |
| referralMonthlyCapMinor | number | null | null = cap disabled |
| referralVisitCapCount | integer | 100 | Monthly grant cap when kind = visit |
| paymentLinkMaxMinor | number | required when TMA enabled | FR-018-10 |
| embedAllowedOrigins | array of text | [] | https origins only, max 20, validated (FR-018-11) |
| taxRegions | array of text | [] | ISO region codes for Stripe Tax (FR-018-14) |
| giftCardJurisdictionCheckAt | date | null | Purchase stays disabled until set by OWNER |
| quietHoursStart / quietHoursEnd | integer (hour) | 22 / 9 | Rebooking/review sweeps, instance timezone |

## Products (column additions)

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| rebookIntervalDays | integer | yes | days; null or 0 = disabled; no synthetic backfill |
| intakeFormSchema | jsonb | yes | JSON field constructor (P2), max 20 fields, whitelisted types |
| reviewsEnabled | boolean | yes | null = disabled (P2) |

## Users (column additions)

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| messagingConsent | text | no | 'none' (default) / 'email' / 'telegram' / 'both'; explicit opt-in only |

## SlotReservations (column additions)

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| consentSnapshotId | integer | yes | FK → booking_consent_snapshots; NULL for historical rows, NOT NULL for new paid bookings enforced in the service layer (not by DDL) |
| intakeResponses | jsonb | yes | one form per service/product (P2); set to NULL by gdprPurge at 90 d |
| rebookPromptSentAt | timestamptz | yes | Last rebooking prompt (frequency cap) |
| visitClosedAt | timestamptz | yes | Set by `visitCloseSweep` — the Completed Visit marker |
| reviewRequestSentAt | timestamptz | yes | Set by `reviewRequestSweep` — max one review request per reservation |

## CreditLedger (column addition)

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| grantType | text | yes | 'standard' (backfilled) \| 'referral'; visits-only journal — gift cards never land here |

## New tables (all PKs `serial` / `integer` matching Payload `postgresAdapter`)

### BookingConsentSnapshots

| Column | Type | Constraint |
| --- | --- | --- |
| id | serial | PK |
| reservationId | integer | FK → slot_reservations; UNIQUE |
| policyVersion | varchar(64) | not null |
| policyHash | char(64) | not null; SHA-256 of policyText |
| policyText | text | not null; exact snippet shown |
| policyUrl | text | not null |
| acceptedAt | timestamptz | not null |
| channel | text | not null; 'web' \| 'telegram' \| 'embed' |
| locale | varchar(16) | not null |

### ConsentRetentionExemption

| Column | Type | Constraint |
| --- | --- | --- |
| id | serial | PK |
| reservationId | integer | FK → slot_reservations; UNIQUE |
| stripeCustomerId | text | null (populated at payment; set NULL by purge) |
| ipHash | char(64) | null (captured at booking creation; set NULL by purge) |
| emailHash | char(64) | null (captured at booking creation; set NULL by purge); pseudonymous personal data — admin-only |
| retainedUntilTs | timestamptz | not null; finalized to paid-at + 370 d on payment success |
| reason | text | not null; 'visa_ce3_0' \| 'legal' |
| policyVersion | varchar(64) | not null |
| disputeOpenedAt | timestamptz | null |
| disputeClosedAt | timestamptz | null; open dispute holds purge until `disputeClosedAt + 370 d` |
| purgedAt | timestamptz | null; set by `disputeEvidencePurge` |

### GiftCards

| Column | Type | Constraint |
| --- | --- | --- |
| id | serial | PK |
| codeHash | char(64) | UNIQUE; 128-bit random code, only the hash is stored |
| amountMinor | bigint | not null; > 0 |
| currency | char(3) | not null; ISO 4217, same as the purchasing order |
| balanceMinor | bigint | not null; default = amountMinor; CHECK ≥ 0; derived from the journal, updated under advisory lock |
| holderUserId | integer | FK → users; null until claimed |
| recipientEmailHash | char(64) | null; restricted pseudonymous data, NOT a uniqueness key |
| expiryTs | timestamptz | not null; default now() + giftCardValidityDays |
| transferable | boolean | not null; default true |
| status | text | not null; 'ISSUED' \| 'ACTIVE' \| 'REDEEMED' \| 'EXPIRED' \| 'CLAWBACK' |
| origin | text | not null; 'purchased' \| 'compensation' \| 'referral' |
| issuedByOrderId | integer | FK → orders; null for compensation/referral |
| createdTs | timestamptz | not null |

### GiftCardTransactions (append-only journal)

| Column | Type | Constraint |
| --- | --- | --- |
| id | serial | PK |
| giftCardId | integer | FK → gift_cards; not null |
| type | text | not null; 'issue' \| 'redeem' \| 'refund' \| 'clawback' \| 'expire' |
| amountMinor | bigint | not null; signed |
| sourceRef | text | not null; `order:<id>` / `reservation:<id>:<attemptId>` / `owner:<auditEventId>` |
| reservationId | integer | FK → slot_reservations; null |
| reason | text | not null |
| createdTs | timestamptz | not null |
| | | UNIQUE(giftCardId, type, sourceRef) — idempotency |

### ReferralCodes

| Column | Type | Constraint |
| --- | --- | --- |
| id | serial | PK |
| code | varchar(32) | UNIQUE; 128-bit random, unguessable |
| referrerUserId | integer | FK → users; not null; one active code per referrer via partial UNIQUE index WHERE status = 'ASSIGNED' |
| status | text | not null; 'ASSIGNED' \| 'USED' \| 'EXPIRED' |
| expiresAt | timestamptz | null |
| createdTs | timestamptz | not null |

### ReferralRedemptions

| Column | Type | Constraint |
| --- | --- | --- |
| id | serial | PK |
| codeId | integer | FK → referral_codes; not null; UNIQUE(codeId, refereeUserId) |
| referrerUserId | integer | FK → users; not null |
| refereeUserId | integer | FK → users; not null; UNIQUE (one referral per referee, ever); CHECK ≠ referrerUserId |
| refereeEmailHash | char(64) | not null; self-referral check at pairing time |
| vestingReservationId | integer | FK → slot_reservations; null until vested |
| status | text | not null; 'PAIRED' \| 'VESTED' \| 'CANCELLED' (booking refunded/no-show before the Completed Visit) |
| pairedAt | timestamptz | not null |

### WalletPasses

| Column | Type | Constraint |
| --- | --- | --- |
| id | serial | PK |
| platform | text | not null; 'apple' \| 'google' |
| serialNumber | varchar(128) | not null; UNIQUE per platform |
| reservationId | integer | FK → slot_reservations |
| authTokenHash | text | not null; hashed + salted (never plaintext) |
| updateToken | text | null; Apple APNs push token / Google Wallet object registration |
| status | text | not null; 'ACTIVE' \| 'UNREGISTERED' \| 'VOIDED' |
| createdAt | timestamptz | not null |

### PaymentLinks

| Column | Type | Constraint |
| --- | --- | --- |
| id | serial | PK |
| orderId | integer | FK → orders; not null |
| kind | text | not null; 'tip' \| 'add_on' |
| amountMinor | bigint | not null; > 0 |
| currency | char(3) | not null; ISO 4217 |
| stripePaymentLinkId | text | not null |
| url | text | not null |
| expiresAt | timestamptz | not null; TTL 24 h |
| createdByUserId | integer | FK → users; not null |
| createdAt | timestamptz | not null |
| | | UNIQUE(orderId, kind) — idempotency |

### Reviews (P2)

| Column | Type | Constraint |
| --- | --- | --- |
| id | serial | PK |
| reservationId | integer | FK → slot_reservations; UNIQUE (one review per visit) |
| product | integer | FK → products; not null |
| authorUserId | integer | FK → users; not null; admin-only read |
| rating | integer | not null; 1–5 |
| text | text | null; max 1000 chars, plain text |
| status | text | not null; 'PENDING' \| 'PUBLISHED' \| 'REJECTED' |
| moderationNote | text | null; internal OWNER note |
| publishedAt | timestamptz | null |

## Indexes (all `CREATE INDEX CONCURRENTLY`, outside a transaction)

- `idx_giftcards_status` (status) — partial WHERE status IN ('ACTIVE','ISSUED')
- `idx_giftcards_holder` (holderUserId)
- `idx_giftcardtransactions_card` (giftCardId, createdTs)
- `idx_referralcodes_referrer` (referrerUserId) WHERE status = 'ASSIGNED'
- `idx_referralredemptions_vesting` (status, vestingReservationId)
- `idx_walletpasses_booking` (reservationId); `idx_walletpasses_update_token` (updateToken)
- `idx_paymentlinks_order_kind` — covered by UNIQUE(orderId, kind)
- `idx_consentretention_purge` (retainedUntilTs) WHERE purgedAt IS NULL
- `idx_bookingsnapshots_reservation` — covered by UNIQUE(reservationId)
- `idx_reservations_rebook` (visitClosedAt, rebookPromptSentAt) WHERE visitClosedAt IS NOT NULL
- `idx_reservations_review_request` (visitClosedAt, reviewRequestSentAt) WHERE visitClosedAt IS NOT NULL
- `idx_users_messaging_consent` (messagingConsent)
- `uq_referralcodes_active_referrer` UNIQUE (referrerUserId) WHERE status = 'ASSIGNED'
- `idx_reviews_product` (product, status)
