---
reviewer: gemini
date: 2026-12-09
target: specs/018-referral-loyalty-reviews
verdict: PASS_WITH_REMEDIATION
---

# Spec 018 Codebase-Grounded Review

Reviewed `spec.md`, `plan.md`, `data-model.md`, `migrations.md`, `tasks.md`, `requirements-audit.md`, and `qa/preliminary-rtm.md` against the actual repository (`src/collections/*`, `src/lib/booking/*`, `src/lib/payments/*`, `src/jobs/gdprPurge.ts`, `src/access/roles.ts`, `src/app/*`).

## Findings & Remediations

### F-01 [CRITICAL] Primary Key & Foreign Key Type Mismatch (`uuid` vs `serial`/`integer`)
- **Spec**: `data-model.md` and `migrations.md` define all new table PKs and FKs to `slot_reservations` / `users` / `orders` as `uuid`.
- **Codebase**: Payload `postgresAdapter` defaults to `idType: 'serial'` (`integer`) across all existing tables (`slot_reservations`, `orders`, `users`, `products`, `credit_ledger`). Creating `uuid` FKs referencing `integer` PKs fails at DDL time in PostgreSQL.
- **Remediation**: Switched all new tables and foreign keys in `data-model.md` and `migrations.md` to `serial` / `integer` matching Payload conventions.

### F-02 [CRITICAL] Client IP Unavailable in Stripe Webhook Transaction (FR-018-03)
- **Spec**: FR-018-03 and T005 state `ConsentRetentionExemption` (`ipHash`, `emailHash`, `stripeCustomerId`) is created inside the `payment_intent.succeeded` webhook handler.
- **Codebase**: `applyGatewayEvent` runs inside Stripe's webhook callback where the HTTP caller IP belongs to Stripe, not the customer. Client IP is only present during `POST /api/booking` (`clientIpFrom(req)`). Additionally, FR-018-03 references `disputeClosedAt + 370d`, but `disputeClosedAt` was missing from `data-model.md`.
- **Remediation**: Capture salted `ipHash` and `emailHash` at booking creation time on a pre-payment `ConsentRetentionExemption` row (or booking-time staging fields) and finalize `stripeCustomerId` + `retainedUntilTs = paidAt + 370d` in `applyGatewayEvent` on `payment_intent.succeeded`. Added `disputeClosedAt` (`timestamptz`, nullable) to `ConsentRetentionExemption`.

### F-03 [HIGH] Referral Code Single-Use vs Per-Referrer Cap Contradiction (FR-018-08)
- **Spec**: Each referrer owns one active code (`partial UNIQUE(referrerUserId) WHERE status='ASSIGNED'`) with `referralPerUserCap = 50`, yet `ReferralRedemptions` specified `UNIQUE(codeId)` and `sourceRef = referral:<codeId>:<side>`.
- **Contradiction**: `UNIQUE(codeId)` limits a personal referral code to 1 total redemption ever, and `referral:<codeId>:referrer` collides in `credit_ledger`'s `UNIQUE(client_id, source_ref, type)` on the 2nd referee.
- **Remediation**: Replaced `UNIQUE(codeId)` with `UNIQUE(codeId, refereeUserId)` (keeping `UNIQUE(refereeUserId)` so each referee can be referred at most once) and changed `sourceRef` to `referral:<redemptionId>:referrer` / `referral:<redemptionId>:referee`.

### F-04 [HIGH] `gdprPurge` Only Anonymizes `status = 'RELEASED'` Reservations (FR-018-03 / FR-018-12)
- **Codebase**: `src/jobs/gdprPurge.ts` only anonymizes `slot_reservations` WHERE `status = 'RELEASED'`. Completed `BOOKED` visits (`visit_closed_at < now() - interval '90 days'`) would never have `customer_name`, `customer_phone`, `customer_notes`, or `intake_responses` anonymized.
- **Remediation**: Updated `spec.md`, `tasks.md`, and `gdprPurge.ts` so 90-day anonymization covers both `status = 'RELEASED' AND updated_at < now() - 90d` and `visit_closed_at IS NOT NULL AND visit_closed_at < now() - 90d`, including nulling `intake_responses`.

### F-05 [HIGH] Missing Tables, Columns, Endpoints, and Role Mapping
- **Missing `PaymentLinks` table (FR-018-10)**: FR-018-10 requires `UNIQUE(orderId, kind)` and 24h TTL, but no table existed in `data-model.md` / `migrations.md`. Added `PaymentLinks`.
- **Missing `SlotReservations.reviewRequestSentAt` (FR-018-17)**: Required for one-request-per-reservation idempotency. Added to `data-model.md` and `migrations.md`.
- **Apple PassKit path missing `[serialNumber]` (FR-018-09)**: Registration/unregistration in Apple PassKit Web Service uses `POST/DELETE /api/wallet/v1/devices/[deviceId]/registrations/[passTypeId]/[serialNumber]` and `GET /api/wallet/v1/devices/[deviceId]/registrations/[passTypeId]` for updatable serials.
- **Cancel intercept reschedule bridge (FR-018-06)**: `cancel/page.tsx` holds `cancelToken` (not `rescheduleToken`, which is stored hash-only). Added `POST /api/booking/[id]/reschedule-token` authenticated by valid `cancelToken` (without consuming it) to mint a fresh `rescheduleToken` and redirect to reschedule.
- **Role mapping (FR-018-10)**: `src/access/roles.ts` defines `OWNER | OPERATOR | PERFORMER | customer` (no `STAFF` role literal). Mapped `STAFF+` to `hasMinimumRole(user?.roles, 'OPERATOR')`.

### F-06 [MEDIUM] Stale File Paths & Missing Governance Artifacts
- Corrected paths across `plan.md` and `tasks.md`:
  - `src/lib/payments/webhooks.ts` → `src/lib/payments/webhookHandlers.ts`
  - `src/app/[locale]/(frontend)/accessibility/page.tsx` → `src/app/[locale]/accessibility/page.tsx`
  - `src/lib/telegram/client.ts` → `src/lib/telegram/clientBot.ts`
  - `src/app/[locale]/account/referral/page.tsx` → `src/app/[locale]/(account)/account/referral/page.tsx`
  - `src/app/[locale]/book/[slug]/cancel` → `src/app/[locale]/booking/cancel/page.tsx`
  - `src/app/(payload)/admin/reports/ops/page.tsx` → `src/app/[locale]/ops-dashboard/page.tsx` (avoids colliding with Payload's `[[...segments]]` catch-all) + `/api/admin/reports/ops`.
- Created missing `business-plan-waiver.md` referenced by prior reviews.
