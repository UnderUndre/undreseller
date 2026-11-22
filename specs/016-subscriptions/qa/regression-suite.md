# Regression Suite: 016-subscriptions

**Канон**: Constitution XII + NFR-1601; SKIPPED ≠ PASSED; каждый гейт = явная отметка исполнения.

## RS-1: Гейты выхода (каждый коммит implement-фазы)

| # | Гейт | Команда | Threshold |
| :--- | :--- | :--- | :--- |
| 1 | Types | `pnpm validate` | exit 0 |
| 2 | Lint | `pnpm lint` | 0 errors |
| 3 | Int suite | `pnpm test:int` | ≥232 существующих зелёных + новые memberships-наборы |
| 4 | Build | `pnpm build` | production build clean |
| 5 | Types drift | `pnpm generate:types` | `src/payload-types.ts` без ручных правок (diff только генерат) |

## RS-2: Supply chain (Phase 1)

| # | Проверка | Метод | Threshold |
| :--- | :--- | :--- | :--- |
| 1 | New deps | `git diff main -- package.json` | 0 новых runtime deps |
| 2 | CVE | `pnpm audit` | 0 High/Critical |
| 3 | Licenses | audit-отчёт | только MIT/Apache-2.0 (zero AGPL/GPL) |

## RS-3: i18n (Polish)

| # | Проверка | Метод | Threshold |
| :--- | :--- | :--- | :--- |
| 1 | Hardcoded strings | grep-аудит новых поверхностей (`memberships`, admin) | 0 попаданий вне словарей |
| 2 | Ключи ru/en | snapshot сравнение словарей | симметрия ключей |

## RS-4: Feature regression (после каждой волны)

| # | Набор | Что ловит |
| :--- | :--- | :--- |
| 1 | `memberships-ledger.int` | двойное списание, идемпотентность, FIFO |
| 2 | `memberships-settlement.int` | DT-2 комбинаторика, канон amount |
| 3 | `memberships-plans-rbac.int` | версии, veto, RBAC, капы |
| 4 | `memberships-webhooks.int` (W2) | lifecycle, replay, ACH delayed |
| 5 | `memberships.e2e` (W1) | петля покупка→запись→баланс на fake-рельсах |
| 6 | Существующие: booking/composite, money/deposits (003/012), trust (007), waitlist (006), outbox (004), triage (013), 5 e2e-сьютов 015 | каноны не регрессировали |

## RS-5: Release gates (перед qa-signoff)

- Полный RS-1 + RS-4 зелёные на staging-деплое.
- Manual QA по `uat-scenarios.md` исполнен (UAT-1..4), вердикты в signoff-report.
- W2 дополнительно: mock→test keys прогон webhook-матрицы (TC-016-028..032) на staging с `stripe listen`.
- Релиз = docker image из тегированного коммита на VPS заказчика (релизный канон репо), откат по plan.md Rollback Strategy.
