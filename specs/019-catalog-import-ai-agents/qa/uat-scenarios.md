# User Acceptance Testing (UAT) Scenarios: 019 — Catalog Bulk Import & Onboarding UX (Wave 1)

- **Feature**: `019-catalog-import-ai-agents`
- **Created**: 2026-12-12
- **Purpose**: Validate real business value and end-to-end operational readiness from the perspective of business stakeholders (distinct from technical QA defect hunting).

---

## UAT-001: First-Time Salon Owner Onboards a 150-Service Spreadsheet Without Support
- **Target Persona**: Beauty Salon `OWNER` migrating from Fresha/YCLIENTS with an existing `.xlsx` price list.
- **Business Goal**: Import the entire service catalog and review mistakes safely before anything goes live on the booking page, without manual per-service data entry or engineering assistance.
- **Success Criteria**:
  1. Complete upload, column mapping, error correction, draft apply, and human batch publish of 150 services in **`<= 15 minutes`**.
  2. Zero broken or half-configured services appear on `/book` prior to clicking **"Publish All Valid Drafts"**.
  3. Zero server crashes or memory restarts on the single 500 MB VPS container.
- **Validation Steps**:
  1. Log into `/admin` as `OWNER` and open `/admin/catalog-import`.
  2. Download the `.xlsx` template (or drop an exported Fresha/YCLIENTS `.xlsx` with 150 services including 2 intentionally bad rows).
  3. Review mapped columns, run dry-run, fix the 2 flagged rows, and click **"Apply as Drafts"**.
  4. Open `/book` in an incognito tab and verify the storefront still does NOT show unpublished drafts.
  5. Return to the batch review screen, inspect summary counts, click **"Publish All Valid Drafts"**, and verify all 150 services now render cleanly with formatted descriptions on `/book`.
- **Business Sign-off**: `[PENDING]`

---

## UAT-002: Agency Deployment Engineer Onboards a White-Label Client via CLI / Coding Agent
- **Target Persona**: White-Label Agency Delivery Engineer using Claude Code / terminal scripts during a 14-day client rollout.
- **Business Goal**: Script reproducible, idempotent catalog & schedule onboarding using `pnpm catalog` and `SKILL.md` without manually clicking through Payload Admin forms or risking accidental live price publication.
- **Success Criteria**:
  1. Coding agent completes `doctor` → `import --dry-run` → `import --apply --idempotency-key --yes` solely using `.claude/skills/undreseller-catalog/SKILL.md` (`<= 900` tokens) with `0` duplicate rows on retry.
  2. API key is never passed via CLI arguments and cannot bypass the human browser-session publish gate (`403 SESSION_REQUIRED_FOR_PUBLISH`).
  3. Client `OWNER` receives a direct `/admin/catalog-import?batch=<id>` review URL to sign off and publish.
- **Validation Steps**:
  1. Export `UNDRESELLER_URL` and `UNDRESELLER_API_KEY` in shell environment.
  2. Run `pnpm catalog doctor --json` and verify readiness blockers.
  3. Run `pnpm catalog import --file client-catalog.jsonl --dry-run --json`, resolve any reported errors, then run `--apply --idempotency-key <uuid> --yes --json` twice (verifying idempotent replay).
  4. Hand the printed review URL to the client `OWNER` to verify and publish in browser.
- **Business Sign-off**: `[PENDING]`

---

## UAT-003: Zero-Spreadsheet Storefront Launch Using Vertical Preset & «Пусковой кран»
- **Target Persona**: Independent Barbershop `OWNER` starting from scratch with no existing spreadsheet.
- **Business Goal**: Go from a freshly deployed empty instance to a live, bookable storefront in under 10 minutes using built-in presets, Clone as Draft, and the Storefront Readiness Widget.
- **Success Criteria**:
  1. Storefront Readiness Widget («Пусковой кран») clearly highlights all 4 initial launch blockers with direct 1-click links to fix each one.
  2. Applying the `barbershop` preset, cloning 1 service into a custom draft, configuring timezone, and publishing flips all 4 blockers green.
  3. External completion signal: opening `/book` immediately displays bookable time slots for the published haircut service.
- **Validation Steps**:
  1. Open `/admin` dashboard and inspect the Readiness Widget (all blockers red).
  2. Load the `barbershop` preset into drafts via `/admin/catalog-import`.
  3. Clone "Classic Haircut" into a draft, customize its title/price, set `ShopSettings.timeZone`, publish the batch (activating the sample barber resource), and verify the Readiness Widget turns green.
  4. Click **"Test `/book` Storefront"** and verify live available slots appear.
- **Business Sign-off**: `[PENDING]`

---

## UAT-004: Instant Recovery from an Erroneous Bulk Price Update
- **Target Persona**: Instance `OWNER` who accidentally uploaded wrong prices in a bulk update.
- **Business Goal**: Undo an erroneous bulk import in one click without losing existing customer bookings or manually restoring dozens of services.
- **Success Criteria**:
  1. One-click Rollback restores 100% of modified service prices and durations to their exact pre-import values within `<= 30 seconds`.
  2. Any newly imported service already referenced by a real customer booking is safely unpublished (never hard-deleted), preserving booking integrity.
  3. `AuditEvents` shows a clear, tamper-evident timeline (`applied` → `published` → `rolled_back`).
- **Validation Steps**:
  1. Import a price update affecting 20 live services and publish it.
  2. Create a test booking on 1 newly added service from that batch.
  3. Click **"Rollback Batch"** in `/admin/catalog-import`.
  4. Confirm the 20 existing services reverted to exact original prices, the booked new service reverted to `draft` with a clear warning, and `AuditEvents` logged the rollback.
- **Business Sign-off**: `[PENDING]`

---

## UAT-005: Multi-Staff Schedule Cloning & Holiday Blackout Without Disrupting Existing Bookings
- **Target Persona**: Studio `OWNER` managing 4 masters and upcoming national holidays.
- **Business Goal**: Copy working hours across staff and bulk-import holiday closures without accidentally cancelling already confirmed customer appointments.
- **Success Criteria**:
  1. Copying `WeeklyHours` from Master 1 to Masters 2–4 takes `< 1 minute` and immediately updates `/book` availability (`clearSlotCache()`).
  2. Importing a closed holiday date that overlaps a confirmed booking displays an explicit `EXISTING_RESERVATIONS_CONFLICT` warning (count & date) while leaving the confirmed booking intact.
- **Validation Steps**:
  1. Ensure Master 2 has 1 confirmed booking on a future Friday.
  2. Use Schedule Tools in `/admin/catalog-import` to copy Master 1's `Mon–Fri 09:00–18:00` schedule to Masters 2–4 and import a holiday closure CSV containing that Friday.
  3. Verify the dry-run warning surfaces the conflicting booking count/date, apply the schedule, confirm the booking remains `CONFIRMED`, and confirm `/book` blocks new slots on that Friday immediately.
- **Business Sign-off**: `[PENDING]`

---

## UAT-006: Seasonal Price & Deposit Update via Bulk Editor
- **Target Persona**: Clinic / Salon `OWNER` running a seasonal +10% price adjustment and enabling deposits across a service category.
- **Business Goal**: Bulk-adjust prices and deposits across 15 services safely without encountering broken admin PATCH requests or invalid deposit amounts.
- **Success Criteria**:
  1. Invalid deposit combinations (`depositAmount > priceInUSD`) are caught and blocked before saving a single row.
  2. Valid bulk updates land safely in drafts with a preview diff, rollback snapshot, and human-only publish confirmation.
- **Validation Steps**:
  1. Select 15 bookable services in the Bulk Price/Deposit/Duration Editor.
  2. Attempt a deposit higher than the cheapest service price and verify dry-run catches it with row-level feedback.
  3. Apply a valid `+10%` adjustment + `depositAmount = 10`, review the diff, apply as drafts, and publish via browser session.
- **Business Sign-off**: `[PENDING]`
