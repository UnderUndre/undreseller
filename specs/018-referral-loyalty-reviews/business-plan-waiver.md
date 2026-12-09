# Business Plan Waiver: 018-referral-loyalty-reviews

- **Date**: 2026-12-09
- **Feature**: `018-referral-loyalty-reviews`
- **Owner**: Product Lead & Engineering Lead (`undreseller`)

## Waived / Deferred Commercial Items

1. **Gift Card Stored-Value Jurisdiction Matrix (FR-018-07)**:
   - No per-country legal validity table is bundled in 018.
   - Instead, `FeatureSettings.giftCardPurchaseEnabled` defaults to `false` and `giftCardJurisdictionCheckAt` defaults to `null`. Gift-card purchase remains blocked (HTTP 403 `GIFT_CARDS_DISABLED`) until the instance `OWNER` records the jurisdiction review timestamp and enables the flag.
2. **Conversion & Retention KPIs (Business Outcomes)**:
   - Stripe Express Checkout conversion lift (+20% mobile CR) and 2nd-visit 27-day retention lift are explicitly tagged `[HEURISTIC]` priors rather than hard contractual commitments; actual baselines will be captured during the 14-day post-ship live pilot.
3. **Reviews P2 Scope (FR-018-17)**:
   - Kept in scope as a minimal verified-visit post-visit loop (`PENDING` → `PUBLISHED` / `REJECTED` OWNER moderation, plain-text rendering, author self-delete, 180-day rejected purge).
4. **Telegram Stars / Digital Goods Fiat Exclusion (FR-018-10)**:
   - Offline bookable services only may use Stripe payment links from Telegram; digital products are fail-closed rejected with `FIAT_NOT_ALLOWED_FOR_DIGITAL`. Telegram Stars adapter is deferred to a future specification.
