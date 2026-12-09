# SpecKit Review: 018-referral-loyalty-reviews

**Reviewer**: zcode (ZCode, model GLM-5.4 — NOT in the enumerated provider set claude/codex/antigravity/gemini/copilot; counts as one external review, see F3)
**Reviewed at**: 2026-12-06T03:21:06+04:00
**Commit**: 4bb709319698374c626bdddee19f0c85a55ef9d3
**Artifacts reviewed**: spec.md, plan.md, tasks.md, data-model.md, migrations.md, analyze.md, requirements-audit.md, qa/preliminary-rtm.md, reviews/solar.md, reviews/codex.md; constitution.md; `undreplans/docs/projects/undreseller/undreseller-business-plan.md` + `researches/undreseller-018.md`; code baseline: `src/collections/CreditLedger.ts`, `src/lib/memberships/creditLedger.ts`, `src/collections/ConsentRecords.ts`, `src/collections/SlotReservations.ts`, `src/jobs/gdprPurge.ts`, `src/lib/payments/stripeGateway.ts`, `next.config.ts`

> **Verdict below applies to the artifacts AS FOUND at the commit above.** The same session then patched spec/plan/tasks/data-model/migrations + added `business-plan-waiver.md` at the user's request ("пофикси находки"). See "Remediation log" at the end. The patch is authored by this reviewer, so it is not an independent PASS on the patched artifacts.

## Summary

The P0 stripe of the spec (Express Checkout, dispute-evidence retention, EAA) is directionally right and the solar review's earlier findings on consent text, retention table and migration count were partly absorbed. The headline weakness is the money model: gift cards are defined as money (`numeric(12,2)`) parked on `CreditLedger`, which since 016 is an integer **visits-only** journal with a hard invariant against money — the P1 revenue loop cannot be built as written. Second weakness: the gate evidence is unreliable — the codex review is an unfilled template, and `solar.md`/`analyze.md` assert files and FRs that do not exist in the tree.

## Findings

| ID | Severity | Area | Finding | Recommendation |
| --- | --- | --- | --- | --- |
| F1 | CRITICAL | Data architecture (A/B/K) | Gift cards (FR-018-07) are placed "on CreditLedger (016)". `src/collections/CreditLedger.ts:9-10` and `src/lib/memberships/creditLedger.ts:100-102` fix the ledger as **visits, never money** (non-integer amounts throw; `amountMinor` reserved for cash). `GiftCards.amount` is `numeric(12,2)` with "currency stored in Products base or instance settings", there is no transaction journal for redeem/refund/clawback, no idempotency key for redemption, and "refund to the same card" has no write path. Building this breaks a 016 money-safety invariant. | Keep gift cards out of `CreditLedger`. Model them as a separate closed-loop stored-value account: `GiftCards` (amountMinor bigint + currency char(3)) + append-only `GiftCardTransactions` (issue/redeem/refund/clawback/expire) with `UNIQUE(giftCardId, type, sourceRef)` idempotency and balance ≥ 0 enforced in the same transaction. Referral reward: visits → `CreditLedger` with `sourceRef = referral:<codeId>:<side>`; money → a `GiftCards` row with `origin='referral'`. |
| F2 | HIGH | Logical consistency (A/B) | FR-018-02/plan put the consent snapshot on `ConsentRecords` (016). In code `ConsentRecords.planVersion` is `required` → `plan-versions` and the collection is `create: () => false` (`src/collections/ConsentRecords.ts:21-26`) — it cannot hold one-off booking consents. The data model also targets a `Bookings` table; the project has none (domain = `slot_reservations`, `orders`, `booking_intents`). Finally, there is no "cancellation policy text" to hash: the policy is a per-product number (`cancellationCutoffHours`, `Products/index.ts:283`). | New table `BookingConsentSnapshots` keyed by `slot_reservations.id`; policy text = rendered string from `cancellationCutoffHours` + locale + policy config version, stored verbatim with SHA-256. Rename "Bookings" → SlotReservations everywhere. |
| F3 | HIGH | Gate integrity (I) | `reviews/codex.md` is the command template with placeholder rows (`PASS \| MEDIUM \| …`, `verdict: PASS | MEDIUM | …`) — not a review. `solar.md` claims "F1 → business-plan-waiver.md created" and "F2 → FR-018-15 reviews loop added": neither exists (no waiver file; FR-018-15 is PII hashing). `analyze.md` says "Cross-AI review PASS received" while the only real review verdict is `HIGH`; it also sits at `spec root/analyze.md` instead of `reviews/analyze.md` (Principle VI.1). Principle VI is not satisfied and the tree overstates it. | Re-run `/speckit.analyze` after the patch; get two real reviews from enumerated providers into filled files; delete or fill `codex.md`. Do not treat the pre-patch analyze/audit as PASS evidence. |
| F4 | HIGH | Scope clarity (H) | Feature is named "…+ Reviews", plan.md:12 promises "Reviews (FR-018-15) … (P2)", yet no FR, task, table or test covers reviews. | Owner decision. Default applied in the patch: minimal P2 review loop (post-visit request via outbox, OWNER moderation, display on product page) as FR-018-17. If not wanted — rename the feature instead. |
| F5 | HIGH | Commercial / GTM (J, VII-B) | No `business-plan-waiver.md`; 002/003/004/008/013/017 all carry one. Gift cards create merchant stored-value liability (breakage, refunds, insolvency treatment) that the business plan never mentions; referral credits are an uncapped merchant cost with no liability cap in the spec. | Add waiver with explicit delta statement (template capability, 0 clients) + add liability caps to the spec. |
| F6 | HIGH | Hidden assumption (B/E) | Credit lives on `CreditLedger.client → users`. Bookings are guest-capable (`slot_reservations` carries name/phone only; email lives on `orders`). Nothing says how a guest referee or gift-card recipient gets a `users` identity. `ReferralCodes.referrerEmailHash` is described as "FK to instance users" — a hash cannot be an FK. | Identity = `users.id`. Email hash is used only as a self-referral/pairing check at redemption. Guest at redemption → must activate an account (email-verified) before the balance is attached; no credit is ever keyed by email hash alone. |
| F7 | HIGH | Data model (K) | `GiftCards UNIQUE(recipientEmailHash)` means one card per recipient for life — contradicts reissue, transferability and referral-issued cards. `code` appears in an index but is not a column. `recipientEmailHash` is labelled "not PII" — a salted hash of an email is pseudonymous personal data under GDPR Art. 4(1)/(5). `idx_consentretention (retainedUntilTs, status)` references a column that does not exist. | Replace with `UNIQUE(codeHash)` (codes stored hashed, same pattern as `cancelTokenHash`); treat the hash as restricted personal data; fix the index. |
| F8 | HIGH | Money semantics / abuse (C/D) | Anti-abuse "via grant_ref dedup" is wrong: `grantRef` is the lot-accounting self-FK; real idempotency is `UNIQUE(client_id, source_ref, type)`. Self-referral block by email hash is bypassed with a second email; no velocity limit, no liability cap, no rule that the referee's "first booking" must be paid and not refunded/no-show; clawback of a vested referral after refund is undefined. NFR-018-02 tolerates 0.01% duplicate grants for what is a DB constraint. | Dedup on `sourceRef`; vest only on first `COMPLETED` paid reservation; refund before vest → no grant, refund after vest → compensation/clawback row; per-referrer cap + per-instance monthly cap; NFR = exactly 0 duplicates. |
| F9 | HIGH | Tasks quality (A) | tasks.md: 16 one-line tasks with no file paths, no tests, no dependencies, no migration tasks, no contracts; T008 drops `CLAWBACK`; no task for reviews, `tax_regions`, hash computation, end-of-window purge. Wave B bundles 7 independent money/payment/external-integration features in one wave (Principle XIII WIP). | Rewrite tasks with files + tests + `[P]` groups + deps; split Wave B into B1/B2; one wave = one implementation branch/PR. |
| F10 | HIGH | Retention design (E/K/M/N) | FR-018-03 says the hash/Stripe Customer ID are "on ConsentRecords" and "exempt from gdprPurge"; the exemption table has no columns for either value. `gdprPurge` anonymizes `orders.customer_email` at 90 d (`src/jobs/gdprPurge.ts:70-76`), so the hash cannot be computed after the fact. No end-of-window purge sweep, no access audit on hash reads, no documented legitimate-interest assessment; `stripeGateway.ts` creates no Stripe Customer today. | Evidence values live in `ConsentRetentionExemption` (written in the booking transaction); raw-PII purge unchanged; nightly `disputeEvidencePurge` zeroes rows past `retainedUntilTs`; reads via admin-only endpoint that writes an `AuditEvents` row; LIA referenced in waiver + privacy doc. |
| F11 | MEDIUM | Failure modes (D) | Payment links (FR-018-10): no expiry, max amount, fee split, authorizing role, or idempotency; "Stars adapter" is in scope while "new payment providers" is out of scope. | Link TTL 24 h, max amount setting, `UNIQUE(orderId, kind)` idempotency, STAFF role + instance scope; Stars adapter → explicit future scope. |
| F12 | MEDIUM | Security (E) | Embed widget: `X-Frame-Options: SAMEORIGIN` is static for `/:path*` (`next.config.ts:37`) and CSP is a build-time string — "configurable frame-ancestors" needs runtime per-path headers; no validation of the allowlist; embedding + payment hits third-party-cookie restrictions in Safari/Firefox. | Runtime headers for `/book` only, `https:` origins only, no wildcards, drop XFO on that path; documented cookie limitation; clickjacking test. |
| F13 | MEDIUM | Security (E) | TMA: `initData` `auth_date` freshness, replay, and binding of the Telegram user to the booking session are unspecified; "fiat for offline services only" has no classifier. | `auth_date` ≤ 24 h per Telegram guidance, HMAC constant-time compare, `telegram_user_id` bound to session; offline/online = product flag. |
| F14 | MEDIUM | Design (B/D) | Wallet "push updates" require an Apple web service (registration + update endpoints, APNs push type) and a Google Wallet service account; `WalletPasses` stores no device registration; certificate expiry and PII on the pass face are unaddressed. | Add `updateToken` + status, web-service routes, cert-expiry runbook item, minimal pass payload. |
| F15 | MEDIUM | NFR verifiability | NFR-018-05 (200 ms p95 on 3G for a Stripe-hosted iframe; "≥2x uplift") is not under our control; NFR-018-06 has no data volume; NFR-018-01/edge-case line says "5 migrations" while the model needs ≥6. | NFR measures our mount path only; uplift stays a KPI `[HEURISTIC]`; volumes attached; count derived from migrations.md. |
| F16 | MEDIUM | Migration plan (K) | MIG-02 "backfill from Products, BookingIntents" and MIG-05 "Backfill GiftCards/ReferralCodes/WalletPasses rows from existing bookings" fabricate data that never existed. `Bookings.consentSnapshotId` "NOT NULL after backfill" with no value for historical rows violates Principle X. MIG-07 "drop old columns" — nothing is renamed, there is nothing to drop. | No synthetic backfill; columns stay nullable for historical rows; contract phase = constraints only. |
| F17 | MEDIUM | Spec hygiene (H) | FR-018-14 and FR-018-16 both are "Stripe Tax"; FR-018-15/16 sit under the "P2 — Embed & Ops" heading but are cross-cutting P0/P1; "Off-chain PII" is pasted from another project; `Status: Draft (clarify pending)` is stale; baseline names 017 remediation as a hard prerequisite although 017 is still in progress. | Deduplicate, regroup, set status to "Reviewed — gate pending". |
| F18 | MEDIUM | Privacy (M) | Rebooking prompts and review requests are outbound marketing-ish messages with no consent/opt-out rule; intake responses may hold special-category data (health) in `jsonb` and are not in any purge path. | Consent-gated sweeps with per-channel opt-out + quiet hours; `intakeResponses` added to the 90 d anonymization. |
| F19 | LOW | NFR/KPI (H) | KPI line "retention to 2nd visit 27d median → 3rd visit return >80%" mixes two unrelated metrics. | Split into two KPIs, both `[HEURISTIC]`. |
| F20 | LOW | Formatting | `migrations.md` title "Expanded/Contract"; plan.md last line has no trailing newline; quote attribution is fine. | Fix in patch. |

Counts: 1 CRITICAL (F1) · 9 HIGH (F2–F10) · 8 MEDIUM (F11–F18) · 2 LOW (F19–F20).

## Commercial / business plan notes

- Plans loaded: `undreplans/docs/projects/undreseller/undreseller-business-plan.md` (v2.8.0 per file history), `researches/undreseller-018.md`. **No business-plan-waiver.md present at review time.**
- Focus laws / SKU floors checked: no killed SKU reopened; no price-floor change ($4,900 / $6,800 / $8,900+ ladder untouched); no Lab/dual-front bleed; Stripe/RU unavailability respected (FR-018-16).
- Drift: gift-card liability + referral credit outflows are new money lines with no commercial pin (F5).

## Alternative approaches considered

- **Closed-loop store credit vs. paid gift cards**: a merchant-issued stored-value card touches e-money / consumer-protection rules per jurisdiction (expiry bans, cash-out, disclosure). The spec should state it is a closed-loop, non-reloadable, non-cash-out instrument sold by the merchant — legal review per target region before enabling purchase. Not a rewrite, a scoping statement.
- **Ready-made loyalty/referral SaaS** vs in-house ledger: not weighed by the author. At 0 clients, in-house on Postgres is defensible; flagged only.
- **Referral credit as discount vs ledger credit**: already raised by solar; unchanged.

## VERDICT

```yaml
verdict: CRITICAL
reviewer: zcode
reviewed_at: 2026-12-06T03:21:06+04:00
commit: 4bb709319698374c626bdddee19f0c85a55ef9d3
critical_count: 1
high_count: 9
medium_count: 8
low_count: 2
```

Gate (Principle VI) at review time: analyze.md PASS is not trustworthy (F3), one real external review exists (solar, HIGH), zero PASS verdicts. `/speckit.implement` must not run.

## Remediation log (same session, user-requested patch — uncommitted working tree on top of 4bb7093)

Patched: `spec.md`, `plan.md`, `tasks.md`, `data-model.md`, `migrations.md`, new `business-plan-waiver.md`.

| Finding | Status | Where |
| --- | --- | --- |
| F1 | Fixed in artifacts | spec FR-018-07 (Money Semantics), data-model `GiftCards` + `GiftCardTransactions` |
| F2 | Fixed | `BookingConsentSnapshots`, SlotReservations columns |
| F3 | NOT fixable by patch — needs re-run of analyze + 2 real enumerated-provider reviews | — |
| F4 | Fixed by default decision (owner to confirm) | FR-018-17, T029 |
| F5 | Fixed | `business-plan-waiver.md`, FR-018-08 caps |
| F6 | Fixed | FR-018-07/08 identity rules, `ReferralRedemptions` |
| F7 | Fixed | data-model GiftCards/ReferralCodes/indexes |
| F8 | Fixed | FR-018-08, NFR-018-02 |
| F9 | Fixed | tasks.md (30 tasks after analyze remediation, files + tests + deps) |
| F10 | Fixed | FR-018-02/03, `disputeEvidencePurge` job, T006 |
| F11–F18 | Fixed | see spec sections / tasks |
| F19–F20 | Fixed | — |

Not touched (other authors' verdict files): `analyze.md`, `requirements-audit.md`, `qa/preliminary-rtm.md`, `reviews/codex.md`, `reviews/solar.md` — all stale against the patched spec and must be regenerated.
