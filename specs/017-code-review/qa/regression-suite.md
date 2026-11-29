# Regression Suite: 017-code-review

**Дата**: 2026-11-28 · **Вход**: spec v1.12, plan v1.8, tasks T001–T098. Наборы построены по Tier из [`test-cases.md`](./test-cases.md); ID в `it()` начинаются с `TC-017-NNN`, фильтры — `vitest -t` / `playwright --grep`. Номера ниже без префикса. Инвентарь: **389 TC**, Smoke 36 · Sanity 164 · Regression 171 · Extended 16; Negative+Boundary+Security **280/387 = 72.4%**. Canonical spec v1.12 body inventory — **50 AC** (US1=4, US2=15, US3=9, US4=9, US5=10, US6=3) и **34 Edge Case**; RTM references — **50/50** and **34/34**. Requirements-audit run #13 **PASS** (zcode-method); analyze v1.12 **PASS** (zcode); qoder review v1.11 **PENDING**; execution/governance evidence remains PENDING.  
> **v1.11 sync (2026-11-28, R1–R9 and N1–N6/A1–A7)**: non-locking Expand completion, per-attempt key + write quiescence, immutable money-resolution aging, expired-only overflow, both-mode probes and money+Telegram-security N/N-1 parity; inventory 389 TC / 50 AC / 34 Edge Cases. Run #13 (zcode-method) PASS / analyze v1.12 PASS (zcode); qoder v1.11 PENDING. T098 re-binds SHA.

## 1. Smoke Suite (P0, ≤15 мин) — блокирует staging

**36 TC**: 001, 008, 012, 014, 019, 020, 021, 029, 038, 043, 048, 066, 080, 100, 101, 105, 106, 119, 126, 136, 137, 155, 161, 183, 193, 194, 195, 197, 207, 218, 227, 242, 247, 310, 316, 339.

| Область | TC | Что ловит |
| :--- | :--- | :--- |
| Схема | 001, 008, 012, 014 | fresh migrate, parity/full enum labels, `grant_ref_id`, restore lot, snapshot |
| Деньги | 019–021, 029, 038, 043, 048, 066 | `event.id`, refund ordering/release/restore, grant, fake gateway, durable admission/reject |
| Визиты | 080, 100, 101, 105, 106, 119, 126 | restore/spend-again, `CREDIT_COVERED`, holdSweep, expiry |
| API/витрина | 136, 137, 155, 161, 183 | purchase, superseded, `/buy`, checkout-confirm, safe redirect |
| Telegram/waitlist | 193–195, 197, 207, 218, 227 | outbox methods, update dedup, stale card, waitlist |
| Security/гейты | 242, 247, 310, 316, 339 | IP contract, fail-closed boot, pre-push, pnpm, protected E2E POST |

```bash
pnpm test:int -- -t "TC-017-(001|008|012|014|019|020|021|029|038|043|048|066|080|100|101|105|106|119|126|136|137|155|161|183|193|194|195|197|207|218|227|242|247|310|316|339)"
pnpm test:e2e -- --grep "TC-017-183"
# 310, 316, 339 — manual/gate проверки чистого клона и E2E seam
```

## 2. Sanity Suite (P0/P1, ≤45 мин)

- **Smoke + 164 Sanity TC**. Ключевые v1.11 регрессии: 001/003 non-locking Expand completion; 066/068/335/365/370/377 per-attempt key + web-cancel admission + authorized write-quiescence retry; 242–244 overwritten-XFF negatives; 257/258/307 expired-only overflow; 346 both-mode proxy/CF probe; 364 N/N-1 money+Telegram-security+sealed-destination parity; 377 ops auth/separation; 348 rotation re-encrypt; 375 outbox 30/10/3/5/reset/dedupe; 376 refund finality; 380 late-payment admission BVA; 381 cross-slot confirmation; 382 real `23P01`; 384 client cutoff; 385 UTC alert bucket; 387 refund aging sweep. Также 362 all-lot revoke, 363 factual membership A/B, 365 atomic client durable job/outbox, 366 retention, 367 marker, 368 down guard, 369 amount BVA, 370 durable attempt/reject race, 371 actor scope, 372 partial ACK, 373 post-restore reconciliation, 374 paid-resolution/SLA.
- Pre-push (FR-1726) запускает `pnpm validate && pnpm lint && pnpm test:int`; он включает все int-TC тиров Smoke/Sanity/Regression. Быстрый staging-фильтр:

```bash
pnpm test:int -- -t "TC-017-"
pnpm test:e2e -- --grep "TC-017-(18[1-9]|19[0-2]|338|339|340|341|342)"
```

- Обязательные смежные наборы: `prepaid-booking`, `deposit-flow`, `refund-policy`, `booking-fsm`, `composite-booking`, `trust-gate`, `waitlist`, `telegram-outbox`, `telegram-client`, `tokens-sweep`, `rate-limit`, `error-shapes`, `owner-alerts`, `gdpr-purge`.
- Ожидаемые исправления дефектов: PI-dedup → `event.id`; callback `fp8`; actor-scoped barrier key `telegram_confirm:<staffChatRef>:<staffActorRef>:<action>:<reservationId>`; IP contract `CLIENT_IP_SOURCE`. Initial refund key `refund-<orderId>:<attemptId>`; unknown outcome reconciles same attempt/key; definitive failure + fully paginated terminal absence + fresh authorized provider write-quiescence change-record (stale/forged/wrong-scope negatives) creates new generation/attempt/job/key, otherwise manual-only; durable attempt blocks reject.

## 3. Full Regression (P2/P3) — go/no-go и промоушен

- Все **389 TC**: `pnpm test:int` + `pnpm test:e2e` + manual/gate/Extended.
- **Regression 171 TC**, включая 257/258/307 expired-only overflow/no-reset, 343 stale lease, 344 expiry >500, 348/349 GDPR, 351 generation, 357/362/363 revoke/attribution, 359 commit retry, 365/370 refund effects/retry generation, 366/371 privacy/actor scope, 367 marker concurrency, 368 down guard, 369/372 amounts, 374 paid-resolution, 377 aged-key, 378 both commit orders, 379 already-RELEASED, 383 invalid anchors, 386 Telegram boundary, 387 refund aging.
- **Extended 16 TC**: 122, 259, 309, 315, 322–324, 327, 346, 347, 352–355, **364, 373**.
- **Exploratory**: EC-01…EC-13 по 30–60 мин, отчёты `evidence/ec-NN.md`; это не Edge Cases. Все **34** фактических Edge bullets mapped в RTM §4.2.
- **UAT**: UAT-001..007; Wave A/B части UAT-007 разделены.

## 4. Quickstart-related фильтры

| Команда / фильтр | Обязательный scope |
| :--- | :--- |
| `pnpm test:int -- schema-parity` | 001–013, 367–368; empty migrate/non-transactional Expand completion/push parity/aligned-ledger rerun; valid concurrent indexes/FKs + T070 readiness; full enum labels; migration-only: confirmation table, lease token, `package_refund_markers`; `order-refund` matches push |
| `pnpm test:int -- payments-webhooks prepaid-booking refunds-guards` | 019–073, 335–336, 356–357, 360–370, 372, 376–379, 387 |
| `pnpm test:int -- memberships-ledger memberships-settlement` | 078–104, 351, 357, 362–363, 380, 382; factual `membershipId`, three restore branches, real `23P01` |
| `pnpm test:int -- telegram-outbox staff-card gdpr-purge owner-alerts` | 193–226, 234–241, 272–287, 337, 343–345, 358–359, 365–366, 371, 375, 381, 383–387 |
| `pnpm test:e2e -- memberships` | 183–185, 338–342; GET no mutation, protected POST |
| `pnpm test:int -- availability-perf hygiene client-ip` | 242–259, 300–321, 346 |

TC-017-131 — **generic wildcard-escaping fixture** `evt_A1`/`evtXA1`; canonical late refs `booking:res<id>:late:g<n>:lot<lotId>` не содержат SQL-LIKE wildcard и проверяются отдельно.

## 5. Гейты по волнам

| Гейт | Когда | Состав | Блокирует |
| :--- | :--- | :--- | :--- |
| Setup | после T001–T003 | 316, 326 | старт Wave A |
| Pre-push | каждый push | validate + lint + все int-TC | push |
| Staging smoke | каждая staging-выкатка | §1 | промоушен |
| **Requirements audit run #13** | before T098 | v1.11 design/QA re-validation; 389 TC / 50 AC / 34 EDGE / 13 critical technique sets | Gate 2.5 pending; governance separate |
| **T098 governance** | до implement/merge | immutable SHA, formal analyze v1.11 PASS, qoder v1.11 review, stage tags, ≥2 external PASS, R1–R9/F1–F5 disposition | implement/merge; не Gate 2.5 |
| **Wave A go/no-go** | Phase 9 + T096 | Full FR-1701..1724/1726/1728, NFR-1702 Wave A, NFR-1703..1707 + 315, 322–324, 327, 346, 347, 352, 353, 364, 368, **375–387** + EC-01…13 + UAT-001..006/Wave A UAT-007; signoff до T069 | пилот Wave A |
| **Wave B go/no-go** | Phase 11 + T097 | Full FR-1725/1727(b–d), NFR-1701, NFR-1702 cooldowns + 259, 309, 354 + только Wave B UAT-007; signoff до T093/T095/merge | закрытие 017 |

Любое Smoke-падение → откат staging-выкатки и bug report по §12 `test-cases.md`. Signoff: `APPROVED` / `APPROVED WITH RISKS` (Residual Risk Register + owner confirmation) / `BLOCKED`; только `BLOCKED` запрещает следующий gate. Pre-push bypass — только hotfix carve-out Principle IX с причиной в PR.
