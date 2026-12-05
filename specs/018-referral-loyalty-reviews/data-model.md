# Data Model: 018-referral-loyalty-reviews (Updated after SpecKit Review)

Extends 016 (CreditLedger, ConsentRecords) and 017 baselines. All changes follow the 4-phase Expand/Contract protocol (Principle X: no destructive DDL in hot tables, nullable-only expand, separate release for contract).

## Products (column additions)
| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| rebookIntervalDays | integer | yes | days; 0 = disabled; backfilled from existing bookings |
| intakeFormSchema | jsonb | yes | JSON field constructor (P2) |

## Bookings (column additions)
| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| consentSnapshotId | uuid | yes | FK → ConsentRecords; NOT NULL after backfill |
| intakeResponses | jsonb | yes | one form per service/product (P2) |

## CreditLedger (column addition)
| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| grantType | text | yes | 'gift_card' | 'referral' (P1) |

## New tables
### GiftCards
| Column | Type | Constraint |
| --- | --- | --- |
| id | uuid | PK |
| amount | numeric(12,2) | not null; currency stored in Products base or instance settings |
| balance | numeric(12,2) | not null; default = amount |
| recipientEmailHash | varchar(64) | hash (SHA-256 + salt), not PII |
| expiryTs | timestamptz | not null; default 5y; legal max per region |
| transferable | boolean | not null; default true |
| status | text | not null; 'ISSUED' | 'ACTIVE' | 'REDEEMED' | 'EXPIRED' | 'CLAWBACK' |
| createdTs | timestamptz | not null | |
| UNIQUE(recipientEmailHash) | | unique index |
| UNIQUE(code) | | unique index (code VARCHAR(32)) |

### ReferralCodes
| Column | Type | Constraint |
| --- | --- | --- |
| id | uuid | PK |
| code | varchar(32) | UNIQUE; 128-bit random, unguessable |
| referrerEmailHash | varchar(64) | hash + salt; FK to instance users |
| refereeEmailHash | varchar(64) | hash + salt; one referral per referee |
| status | text | 'ASSIGNED' | 'USED' | 'EXPIRED' |

### WalletPasses
| Column | Type | Constraint |
| --- | --- | --- |
| id | uuid | PK |
| platform | text | 'apple' | 'google' |
| serialNumber | varchar(128) | UNIQUE per platform |
| bookingId | uuid | FK → Bookings |
| authToken | text | hashed + salt; not plaintext |
| createdAt | timestamptz | not null |

### ConsentRetentionExemption
| Column | Type | Constraint |
| --- | --- | --- |
| id | uuid | PK |
| bookingId | uuid | FK → Bookings; unique |
| retainedUntilTs | timestamptz | not null |
| reason | text | 'visa_ce3_0' | 'legal' |
| policyVersion | varchar(64) | |

Indexes: idx_giftcards_status (status); idx_referralcodes_referee (refereeEmailHash); idx_walletpasses_booking (bookingId); idx_consentretention (retainedUntilTs, status) — partial index for paid only.
