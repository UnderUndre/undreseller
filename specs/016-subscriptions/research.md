# Research: 016-subscriptions

**Date**: 2026-11-22 · **Method**: L2 vendor docs (прочитаны напрямую) + L1 repo canon + owner decisions. L3 отраслевые паттерны помечены явно.

## D1. Единая матрица планов вместо трёх фич

- **Decision**: одна сущность `MembershipPlan` с осями `kind: visits|discount` × `grantSource: package|subscription`; клетка `discount+package` запрещена.
- **Rationale**: модели Б (визиты по подписке) и В (разовые пакеты) разделяют один CreditLedger; скидка — независимый резолвер. Три параллельные фичи = тройная дублированная сантехника (owner decision 2026-11-22 + brainstorm).
- **Alternatives**: три отдельных фичи (отклонено: дублирование settlement/ledger), только discount (отклонено владельцем).
- **Spike Disposal Path**: n/a — решено архитектурно, PoC не требуется.

## D2. Локальный CreditLedger как source of truth визитов

- **Decision**: баланс визитов живёт в локальной append-only таблице, Stripe ведёт только деньги.
- **Rationale**: Stripe не знает про домен «визиты»; статус подписки может расходиться с фактом оплаты (ACH delayed: `active` раньше денег, L2 docs.stripe.com/billing/subscriptions/overview); леджер обязан быть транзакционным с доменными событиями (consume в той же транзакции, что BOOKED).
- **Alternatives**: Stripe Entitlements/метаданные (отклонено: нет транзакционной связи с booking/order доменом).
- **Spike Disposal Path**: n/a.

## D3. Грант визитов строго на `invoice.paid`

- **Decision**: начисление визитов = обработчик `invoice.paid` (грант с `expiresAt` = конец периода); скидка-привилегия = `active`-статус подписки.
- **Rationale**: L2: payment methods с delayed confirmation (ACH/SEPA) дают `active` ДО фактической оплаты; грант по статусу = бесплатный кредит. Идемпотентный ключ гранта = `(stripe:in_<invoiceId>, grant)`.
- **Alternatives**: грант на `invoice.created` (отклонено: инвойс ≠ оплата), на `customer.subscription.updated` (отклонено: не факт оплаты).
- **Spike Disposal Path**: n/a.

## D4. Stripe Checkout (hosted, mode=subscription) для Wave 2

- **Decision**: покупка подписки через Stripe-hosted Checkout; сохранение карты и SCA/3DS внутри Stripe.
- **Rationale**: L2: Checkout автоматически стартует подписку и обрабатывает SCA; 23h `incomplete`-окно и `incomplete_expired` обрабатываются документированным флоу; минимальный код против кастомного Payment Element (012 использовал Elements для депозитов — для off-session рекуррента Checkout безопаснее).
- **Alternatives**: кастомный Elements+SetupIntent (отклонено: больше поверхности SCA-обработки при нуле клиентов).
- **Spike Disposal Path**: n/a.

## D5. Единый settlement engine для booking и shop

- **Decision**: один pure-резолвер `resolveSettlement(items, memberships)`; bookingService (014) и shop checkout (001) вызывают его до расчёта PaymentIntent; решение снапшотится в `settlement_json`.
- **Rationale**: покрытые позиции исключаются из chargeable-набора ДО расчёта paymentMode → канон однородности 014 сохраняется без «четвёртого paymentMode»; двойная реализация = рассинхрон money-канона.
- **Alternatives**: два пер-доменных резолвера (отклонено: дрейф канона).
- **Spike Disposal Path**: n/a.

## D6. Advisory lock PG-уровня + CAS для баланса

- **Decision**: `pg_advisory_xact_lock(hashtext('membership:'+clientId))` внутри транзакции операции леджера + CAS-проверка баланса на consume; НЕ ORM-конфиг.
- **Rationale**: requirements-audit G2 ⚠️: гонка двух settlement'ов на одном клиенте; ORM-транзакции не защищают от lost update на балансе-агрегате; raw-SQL канон 002/003.
- **Alternatives**: SELECT FOR UPDATE на агрегатной строке (отклонено: баланс = производная леджера, а не строка; хранить строку-баланс = второй source of truth).
- **Spike Disposal Path**: n/a.

## D7. Stripe Price на каждую PlanVersion

- **Decision**: при создании/правке версии плана (W2) синхронизируется новый Stripe Price (`unit_amount=priceMinor`, `currency`, `recurring.interval`); цена версии иммутабельна.
- **Rationale**: L2: Stripe Price immutable; правка цены = новый Price (canonical); версии планов уже нужны для snapshot-канона.
- **Alternatives**: `price_data` inline в Checkout (отклонено: нет переиспользования, грязные отчёты Stripe).
- **Spike Disposal Path**: n/a.

## D8. Пауза через Stripe `pause_collection` + локальное зеркало

- **Decision**: пауза W2 маппится на `pause_collection` (behavior по умолчанию: invoices не создаются); локальный статус `paused`; возобновление = новый период, гранты останавливаются на паузе.
- **Rationale**: L2 pause-payment docs; уже начисленные визиты действуют по своим `expiresAt` (не замораживаются в v1 — задокументировано как ограничение).
- **Alternatives**: локальная заморозка с ручной остановкой инвойсов (отклонено: рассинхрон с биллингом).
- **Spike Disposal Path**: n/a.

## D9. Cron через Payload jobs (004 канон)

- **Decision**: expiry sweep + pre-expiry notify (7d) + renewal reminders (W2, 7d) = Payload jobs queue, батчи ≤500.
- **Rationale**: 004 discovery: AutorunCron limits известны; durable outbox (004) уже гоняет уведомления; новый планировщик = новая зависимость-поверхность.
- **Alternatives**: node-cron отдельным процессом (отклонено: NFR-1602 zero deps + RAM fencing ≤500MB).
- **Spike Disposal Path**: n/a.

## D10. Локальный ConsentRecord + Stripe TOS acceptance

- **Decision**: факт согласия на рекуррентные условия хранится локально (`ConsentRecord`: client, planVersion, termsVersion, timestamp, channel); в Checkout передаётся `subscription_data.metadata` + где доступно TOS acceptance.
- **Rationale**: legal-конверт (ROSCA/state ARL/EU) не покрывается дефолтами Stripe полностью (reminder/notice — наша логика); consent log = Repudiation-митигация STRIDE.
- **Alternatives**: полагаться только на Stripe logs (отклонено: недостаточно для notice-периода и напоминаний).
- **Spike Disposal Path**: n/a.

## L3-паттерны (усвоены, не канон)

[UNRELIABLE: LEVEL 3] Mangomint/Vagaro/GlossGenius: rollover ≤1 визит/мес с капом, expiry ~90 дней, заморозка вместо отмены, notice 30–60 дней. Взяты как дефолты правил плана (FR-1601), каждый переопределяем мастером.

## Нерешённое → plan/tasks

- Капы активных планов (DoS-поверхность витрины): `MAX_ACTIVE_PLANS_PER_CLIENT=10`, `MAX_PLANS_PER_INSTANCE=50` — валидация в planService (fix дефицита Gate 3 аудита).
- Stripe webhooks локально: `stripe listen --forward-to` (скрипт уже в package.json `stripe-webhooks`).
