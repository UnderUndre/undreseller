---
name: undreseller-catalog
description: Safely inspect, plan, stage as drafts, and roll back Undreseller service catalogs via the CLI.
---

# Undreseller Catalog Onboarding Skill

Use `npm run catalog -- <command>` to manage services, categories, resources, weekly hours, availability exceptions, and membership plans.

## Auth & Safety Rules
- Read credentials ONLY from environment variables `UNDRESELLER_URL` and `UNDRESELLER_API_KEY`.
- NEVER pass `--api-key` or `--token` on the command line (rejected with exit code `2`).
- ALWAYS run `--dry-run` before `--apply`.
- In non-interactive shells, `--apply` requires BOTH `--yes` and `--idempotency-key <unique-key>`.
- API keys can NEVER publish drafts (`403 SESSION_REQUIRED_FOR_PUBLISH`). After staging drafts, instruct the human OWNER to review and publish at `$UNDRESELLER_URL/admin/catalog-import`.

## Standard Workflow
1. Verify connectivity and launch blockers:
   `npm run catalog -- doctor`
2. Inspect live JSON Schema and export current catalog:
   `npm run catalog -- schema`
   `npm run catalog -- export --format jsonl --out catalog.jsonl`
3. Validate a JSON/JSONL/CSV import plan without mutating the database:
   `npm run catalog -- import plan.jsonl --dry-run`
4. Stage validated rows as drafts (`Products._status='draft'`, `Resources.active=false`):
   `npm run catalog -- import plan.jsonl --apply --yes --idempotency-key batch-$(date +%s)`
5. Roll back a batch if needed:
   `npm run catalog -- rollback <batchId> --yes`
6. Optional vertical starter packs (`barbershop`, `beauty-salon`):
   `npm run catalog -- preset list`
   `npm run catalog -- preset apply barbershop --apply --yes --idempotency-key preset-barber-1`

## Canonical Plan Invariants
- Currency is USD only (`priceInUSD` integer cents when `priceUnit: "minor_cents"`, or major USD when `priceUnit: "major_usd"`). Non-USD currencies fail with `UNSUPPORTED_CURRENCY`.
- `Products`: `bookable: true` requires `durationMin >= 5` (`>= 0` for `addOn: true`). `paymentMode: "DEPOSIT"` requires `0 < depositAmount <= priceInUSD` (except free add-ons with price `0`).
- `Resources`: NEVER send `feedTokenVersion` (rejected with `FORBIDDEN_FIELD_FEED_TOKEN_VERSION`).
- `MembershipPlans`: `kind: "discount"` + `grantSource: "package"` is forbidden (`DISCOUNT_PACKAGE_INVALID`).
- Max 2,000 rows and 5 MB per batch. Exit codes: `0` ok, `2` validation/usage, `3` auth, `4` conflict/rate-limit, `5` server/network.
