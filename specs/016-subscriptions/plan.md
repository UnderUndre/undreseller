# Implementation Plan: 016-subscriptions

**Branch**: `specs/016-subscriptions` | **Date**: 2026-11-22 | **Spec**: [spec.md](./spec.md) v1.1 CLARIFIED
**Input**: спецификация матрицы планов (visits|discount × package|subscription), услуги+товары, две волны.

## Summary

Единая подсистема членств: мастеры конфигурируют планы двух типов (визиты/скидка) с двумя источниками (разовый пакет/рекуррентная подписка). Локальный append-only CreditLedger — source of truth визитов; единый settlement engine раздаёт покрытие позиций (услуги 014 + товары 001) и best-of-скидку; Stripe Billing (Wave 2) ведёт деньги, гранты строго на `invoice.paid`. Расширение существующего Stripe-шва, ноль новых внешних интеграций.

## Technical Context

**Language/Version**: TypeScript 5.x, Next.js 16.4.1 (App Router), React 19
**Primary Dependencies**: Payload 3.93.0 (collections + access control + jobs queue), `stripe` SDK 18.5.0 (Billing включён — **0 новых deps**), grammy 1.46 (бот-уведомления через outbox 004), Zod (API-слой канон)
**Storage**: PostgreSQL 16 (@payloadcms/db-postgres), raw-SQL кастомная миграция канон 002/014
**Testing**: vitest (int, ≥232 существующих), Playwright (e2e канон 015, `E2E_GATEWAY=fake`), mock-Stripe harness для webhook-событий
**Target Platform**: Linux docker (Memory Fencing ≤500MB app), white-label per-instance
**Project Type**: web-приложение (Next.js monolith + Payload admin)
**Performance Goals**: settlement добавляет ≤2 SQL-запроса к чек-пути; накладные p95 ≤ 20 ms (NFR-1603); expiry-cron батчами ≤500
**Constraints**: money-канон 003/012/014 не мутируется (`orders.amount` minor units, `assertProviderAmountMatch`, однородный paymentMode chargeable-подмножества); legal-конверт W2 (consent log, cancel parity, reminder ≥7d, notice ≤60d); i18n ru/en
**Scale/Scope**: 5 коллекций + 2 nullable-колонки, 16 FR + 10 NFR, две волны поставки
**Security Surface & STRIDE Triggers**: новые network endpoints + webhook-обработка денег + off-session биллинг → **STRIDE required** (см. ниже)
**Database Migration Trigger**: да → Expand-only (Phase 1 only: 5 новых таблиц + 2 nullable-колонки; dual-write/backfill/contract N/A)
**Supply Chain & Licensing**: MIT/Apache-2.0 (Stripe SDK MIT-подобная Apache-2.0), zero AGPL/GPL, lockfile pnpm verified, 0 новых runtime deps (NFR-1602)
**Research Spikes & Disposal**: нет throwaway PoC (research.md D1–D10 решены документально; W2 webhook-код разрабатывается сразу против mock-harness тестов, XI-канон чистого прототипа не создаётся)

## Constitution Check

*GATE: проверено до Phase 0; re-check после Phase 1 — без нарушений.*

| Принцип | Статус | Комментарий |
| :--- | :--- | :--- |
| I–III (Source of truth / transformer / slots) | N/A | не касается AI-конфига |
| IV (SemVer CLI) | N/A | app-репо (адаптация 1.10.1) |
| V (Token economy) | ✅ | ультратхинк-маркеры не трогаем |
| VI (Cross-AI review) | ⏳ | гейт ПЕРЕД implement: analyze + ≥2 внешних ревью (в планe пайплайна) |
| VII (Artifact versioning) | ✅ | теги per stage; BP-тег вручную в undreplans (скрипта там нет — задокументировано) |
| VII-B (Business plan) | ✅ | BP v2.8.0 packaging delta закоммичен ДО plan hardening (`bizplan/016-subscriptions/v1`); план не нарушает чеки лестницы (упаковка, не прайсинг) |
| IX (Two-phase branches) | ✅ | planning branch `specs/016-subscriptions`; implementation branch `016-subscriptions` после merge |
| X (Expand/Contract) | ✅ | Phase 1 only: 5 новых таблиц + 2 nullable-колонки; backfill не нужен; `down()` дропает только новое |
| XI (Spike governance) | ✅ | спайков нет (research D1–D10) |
| XII (QA contour) | ✅ | requirements-audit PASS; test-design → qa/{rtm-matrix,test-cases,uat-scenarios,regression-suite}; qa-signoff перед merge |
| XIII (Capacity) | ✅ | WIP=1 (эта фича), MAX_CONCURRENT_SPRINTS=2 не нарушается |
| XIV (Reality over speculation) | ⚠️ задокументировано | 0 клиентов: owner-директива capability-билда; Wave 1 = пилот спроса; Wave 2 не стартует до пилота W1 (позиция в tasks Phase 9) |
| XV (Client artifacts) | N/A | клиентских артефактов нет |

## Project Structure

### Documentation (this feature)

```text
specs/016-subscriptions/
├── spec.md              # v1.1 CLARIFIED
├── requirements-audit.md# PASS run #1
├── plan.md              # этот файл
├── research.md          # решения D1–D10
├── data-model.md        # 5 коллекций + 2 колонки + индексы
├── contracts/memberships-api.md  # HTTP/webhook/settlement контракты
├── quickstart.md        # локальный запуск
├── checklists/requirements.md
├── qa/                  # test-design артефакты (rtm/test-cases/uat/regression)
└── reviews/             # analyze.md + внешние ревью
```

### Source Code (repository root)

```text
src/
├── collections/
│   ├── MembershipPlans.ts      # kind/grantSource/active/ownerScope
│   ├── PlanVersions.ts         # write-once snapshot + stripePriceId
│   ├── Memberships.ts          # статус-зеркало + периоды
│   ├── CreditLedger.ts         # append-only (access lock)
│   └── ConsentRecords.ts       # W2 legal
├── lib/memberships/
│   ├── planService.ts          # CRUD + версионирование + RBAC + валидация конфига
│   ├── creditLedger.ts         # grant/consume/restore/expire + advisory lock + FIFO
│   ├── settlement.ts           # PURE resolver + loader (единый для booking/shop)
│   └── subscriptionService.ts  # W2: Checkout, Price-синк, пауза/отмена
├── lib/booking/bookingService.ts       # settlement-хук (deltas)
├── lib/payments/webhookHandlers.ts     # +7 событий (расширение)
├── lib/payments/stripeGateway.ts       # Checkout session (subscription mode) delta
├── jobs/                        # Payload jobs: expirySweep, preExpiryNotify, renewalReminders
├── app/api/memberships/         # plans/purchase/me/{id}:pause|resume|cancel route handlers
├── app/[locale]/memberships/    # витрина планов + кабинет «Мои визиты»
├── admin/…                      # конфигуратор планов (conditional fields)
└── i18n/…                       # ru/en словари фичи

tests/
├── helpers/memberships.ts       # fixture builder (план/членство/леджер)
├── int/memberships-ledger.int.spec.ts
├── int/memberships-settlement.int.spec.ts
├── int/memberships-plans-rbac.int.spec.ts
├── int/memberships-webhooks.int.spec.ts      # mock Stripe harness
├── int/memberships-compat.int.spec.ts        # 007/013/004 регрессии
└── e2e/memberships.e2e.spec.ts
```

**Structure Decision**: монолитное расширение существующего Payload-приложения; никакого нового сервиса/пакета — домен memberships ложится рядом с booking/payments (канон репо).

## Threat Modeling & Security Boundaries (STRIDE)

> Триггер: новые endpoints + webhook-деньги + off-session биллинг → обязателен.

| Threat | Target / Asset | Attack Vector | Mitigation |
| :--- | :--- | :--- | :--- |
| **S**poofing | Webhook endpoint, покупка/отмена членств | Фейковые Stripe-события, чужие membership-id | Верификация подписи rawBody (канон 003); auth JWT-cookie; ownership-проверка `MEMBERSHIP_NOT_OWNED` |
| **T**ampering | Цены/скидки/баланс | Клиентский payload с discount-инпутами; подмена PlanVersion | Сервер-онли settlement (клиент присылает только planVersionId); PlanVersion write-once (access.lock); `planVersionId` валидируется на superseded/inactive |
| **R**epudiation | «Я не подписывался / визиты исчезли» | Спор клиента с бизнесом | ConsentRecord (timestamp+termsVersion+channel); append-only леджер с sourceRef-цепочкой; outbox-лог уведомлений |
| **I**nformation Disclosure | Балансы других клиентов, PII в леджере | IDOR `GET /api/memberships/me` чужим id; PII в ledger | ownership-scoped запросы (только свои); леджер без PII (NFR-1608); логи без токенов (PCI DSS 10 канон) |
| **D**enial of Service | Витрина планов, purchase, settlement | Флуд purchase/cancel, гигантские запросы | Rate-limit канон 007 (IP+email composite); `MAX_PLANS_PER_INSTANCE=50`; cron батчами ≤500; Zod-капы инпутов |
| **E**levation of Privilege | RBAC планов, скидки вне eligibility | PERFORMER правит чужие планы; скидка на не-eligible позицию | `PLAN_SCOPE_FORBIDDEN` (eligibility ⊆ свои services при каждом сохранении); eligibility-фильтр в резолвере; OPERATOR без планов; `hasMinimumRole` канон |

## Database Migration Strategy (Expand/Contract)

- **Phase 1 (Expand)**: `CREATE TABLE` ×5 (membership_plans, plan_versions, memberships, credit_ledger, consent_records) + `ADD COLUMN IF NOT EXISTS settlement_json jsonb` ×2 (booking_intents, orders) + unique/index набор (data-model §3). Идемпотентно, non-locking (новые таблицы + nullable-колонки).
- **Phase 2 (Dual-Write & Backfill)**: **N/A** — ни одной миграции существующих данных; settlement_json пишется только новым кодом; членства стартуют с пустого множества.
- **Phase 3 (Cutover)**: **N/A** (нет чтения из старых представлений).
- **Phase 4 (Contract)**: **N/A** в этой спеке; удалять нечего (все колонки новые и живые).
- **Rollback Path**: `down()` дропает ровно 5 таблиц + 2 колонки + индексы (проверка миграционного smoke ×2 прогона); фича-флаг не требуется — surfaces под фичей доступны только при наличии активных планов (пустое состояние = текущее поведение побитово).

## Observability & Rollback Plan

### Observability & Telemetry
- **Metrics & SLIs**: settlement latency p95 (≤20 ms накладных), webhook-обработка error rate, ledger-операций объём по типам, cron-джобы success/длительность.
- **Structured Logging**: correlationId = intent/order/invoice id; события `settlement.resolved`, `ledger.op`, `webhook.processed`, `membership.transition`; **ноль PII/токенов** (PCI DSS Req 10 канон; леджер уже без PII).
- **Health Checks**: существующие probes; cron-джобы репортят lastRun в jobs-метрики Payload.

### Rollback Strategy
- **Rollback Triggers**: webhook error rate > 1% за 15 мин; двойные гранты (алерт на UNIQUE-конфликт леджера); расхождение balance↔ledger (инвариант-чекер в тестах).
- **Rollback Procedure**: 1) деактивировать планы (purchase 409 PLAN_INACTIVE) — движение останавливается без деплоя; 2) откат деплоя (docker image предыдущего тега); 3) `down()` миграции только если откат затрагивает схему (данные членств теряются — потому down() на проде запрещён без подтверждения владельца: money-данные).
- **Data Recovery Bounds**: леджер append-only → восстановление = ручные компенсирующие записи `restore`/`grant` с sourceRef `manual:<ticket>`; PITR канон VPS-бэкапов Restic (Care Standard).

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Нет нарушений конституции — таблица пуста | — | — |

## Phase-контур поставки

- **Wave 1 (shippable)**: Foundational (коллекции/миграция/ledger/settlement) + US1 (конфигуратор) + US2 (пакеты) + US3 (settlement-интеграции booking/shop) + US6 частично (expiry/restore) + US7 верификации.
- **Wave 2**: US4 (подписки/Stripe Billing) + US5 (скидка) + US6 остаток (pause/renewal reminders) — не стартует до пилота W1 на живом мастере (Constitution XIV). **Go-порог W2 (квантифицирован, фикс C1): ≥1 живой мастер инстанса с ≥5 проданными пакетами И ≥2 повторными визитами по пакетам за 2 недели пилота; ниже порога W2 в backlog до L1-сигнала.**
- Разрез волн отражён в tasks.md фазами; каждая волна = независимый shippable инкремент.
