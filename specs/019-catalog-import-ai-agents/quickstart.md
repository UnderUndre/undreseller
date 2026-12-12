# Tracer Bullet Quickstart: 019 — Catalog Bulk Import (Wave 1)

This end-to-end walkthrough validates the minimal vertical slice from database migration through `catalogImportService`, CLI/REST API, browser-session publish, live storefront availability, rollback, and immutable audit trail.

## Prerequisites
- PostgreSQL 16 running (`DATABASE_URL` configured) and migrations applied (`pnpm payload migrate`).
- Single-instance app running on `http://127.0.0.1:3000` (`REPLICA_COUNT=1`).
- An `OWNER` user bootstrapped with `enableAPIKey = true` and `UNDRESELLER_API_KEY` exported in shell env (never passed as a CLI flag).

## Step 1 — Environment & Readiness Check (`doctor`)
```bash
export UNDRESELLER_URL="http://127.0.0.1:3000"
export UNDRESELLER_API_KEY="<owner-api-key>"

pnpm catalog doctor --json
```
Expected: exit `0`, JSON on `stdout` showing `authenticatedRole: "OWNER"` and current readiness blockers (`publishedBookableProduct`, `activeResourceWithHours`, `timeZone`, `validDepositBounds`).

## Step 2 — Dry-Run Plan with Vertical Preset (`plan`)
```bash
pnpm catalog preset apply barbershop --dry-run --json
```
Expected:
- Exit `0`, `status: "planned"`, `errors: []`.
- Zero rows written to `products`, `categories`, `resources`, or `weekly_hours`.
- One row persisted in `catalog_import_batches` with `status = 'planned'`.

## Step 3 — Idempotent Chunked Draft Apply (`apply`)
```bash
KEY="11111111-2222-4333-8444-555555555555"
pnpm catalog preset apply barbershop --apply --idempotency-key "$KEY" --yes --json
# Replay identical command to verify idempotency:
pnpm catalog preset apply barbershop --apply --idempotency-key "$KEY" --yes --json
```
Expected:
- First call: exit `0`, processes in 25-row chunks, lands in `status: "applied"`.
- Second call: exit `0`, `idempotentReplay: true`, **0 duplicate rows created**.
- All created `Products` have `_status = 'draft'`; all created `Resources` have `active = false`.
- `AuditEvents` contains `catalog.import.applied` with `actorId`, `channel: "preset"`, and `0` PII/secrets.

## Step 4 — Verify Security Boundary (API Key Blocked on Publish)
```bash
curl -s -o /dev/null -w "%{http_code}\n" \
  -X POST "$UNDRESELLER_URL/api/admin/catalog/batches/<batchId>/publish" \
  -H "Authorization: Bearer $UNDRESELLER_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"activateNewResources":true}'
```
Expected: HTTP **`403`** (`SESSION_REQUIRED_FOR_PUBLISH`).

## Step 5 — Human Browser Session Publish & Storefront Availability
1. Log in as `OWNER` at `http://127.0.0.1:3000/admin`.
2. Open `/admin/catalog-import`, inspect `<batchId>`, click **"Publish Valid Drafts"** (checking "Activate new resources").
3. Confirm `BeforeDashboard` Storefront Readiness Widget turns green and `GET /api/availability?service=<productId>&date=<future-weekday>` immediately returns bookable slots (`clearSlotCache()` invalidated cache).

## Step 6 — Rollback & Audit Verification
```bash
pnpm catalog rollback <batchId> --yes --json
```
Expected:
- Exit `0`, `status: "rolled_back"`.
- Unreferenced batch-created rows removed (or reverted to `_status: 'draft'` / `active: false` if referenced by a booking, with `partialRollbackWarnings`).
- `AuditEvents` records `catalog.batch.published` and `catalog.import.rolled_back`.
