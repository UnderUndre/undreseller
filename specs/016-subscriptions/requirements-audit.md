# Requirements Audit Report: 016-subscriptions

- **Standard**: ISO/IEC/IEEE 29148:2018 (Clauses 5.2.5 & 5.2.6)
- **Status**: **PASS** (run #1, 1 remediation applied in-place до коммита аудита)
- **Audit Date**: 2026-11-22
- **Audited**: `specs/016-subscriptions/spec.md` rev CLARIFIED v1.1 (`FR-1601..1616`, `NFR-1601..1610`, `SC-1601..1606`, 7 US, 14 edge cases)
- **Clarification state**: Q1–Q3 резолвлены владельцем (делегация рекомендациям), clarify-дефолты закодированы; 0 маркеров [NEEDS CLARIFICATION].

---

### 1. Стоп-слова и неквантованные метрики (Gate 1: Verifiability)

- Обнаружено нарушений: **0** (после резолва маркеров).
- Ключевые квантования:
  - `FR-1601`: правила плана с дефолтами (`rolloverMax=1`, `expiryDays=90`, `minTermMonths≥1` для discount, `noticePeriodDays ∈ [0..60]`), append-only леджер (`access.update/delete: () => false`), Expand-only миграции.
  - `FR-1602`: детерминированный отказ `422 DISCOUNT_PACKAGE_INVALID`; `kind=discount` требует `discountPercent` XOR `discountFixedMinor > 0`.
  - `FR-1603`: RBAC-границы с кодом `403 PLAN_SCOPE_FORBIDDEN` (PERFORMER ⊆ свои services).
  - `FR-1605`: идемпотентность `(sourceRef, type)`, advisory lock на баланс, отрицательный баланс невозможен.
  - `FR-1607/1608`: канон `orders.amount` minor units, полное покрытие → `orders.amount = 0` без PaymentIntent, `assertProviderAmountMatch` без правок.
  - `FR-1611/1612`: 23h incomplete-окно, грант **только** на `invoice.paid`, обязательный webhook-сет из 7 событий, верификация подписи, идемпотентность event id.
  - `FR-1613`: `discountAppliesFromPeriod` (default 2, конфиг ≥1); self-serve отмена всегда доступна.
  - `NFR-1601..1610`: ≥232 int-тестов, 0 новых deps, settlement p95 ≤ 20 ms накладных, Expand-only с `down()`, fail-closed ДО PaymentIntent, i18n ru/en, GDPR-каскад, legal-конверт покрыт тестами.

### 2. Матрица конфликтов (Gate 2: Consistency Cross-Check)

| ID 1 | ID 2 | Суть потенциального конфликта | Вердикт |
| :--- | :--- | :--- | :--- |
| FR-1613 (`minTermMonths` блокирует отмену) | Via Negativa #7 + NFR-1610 (cancel parity, legal) | **НАЙДЕНО (remediated)**: блокировка self-serve отмены нарушает legal-инвариант «отмена не сложнее подписки» | ✅ **Исправлено в spec v1.1**: minTerm = обязательство с дисклеймером при консенте, отмена всегда доступна; анти-абьюз перенесён на `discountAppliesFromPeriod` (default 2) |
| FR-1606/1607 (визит-покрытие) | 014 канон (однородный paymentMode корзины) | Риск «четвёртого paymentMode» внутри одного PaymentIntent | ✅ Разрешено: покрытые позиции исключаются из chargeable-набора ДО расчёта paymentMode; `MEMBERSHIP_CREDIT` — метка снапшота, не charge-режим (NFR-1609) |
| FR-1612 (грант на `invoice.paid`) | FR-1612 (привилегии при `active`) + ACH delayed confirmation | Статус `active` приходит раньше денег | ✅ Разрешено: две независимые оси — визиты = факт оплаты инвойса; скидка = статус оплаты (`past_due/unpaid` → suspended); edge case зафиксирован в §3 |
| FR-1605 (advisory lock на баланс) | Payload ORM-канон (спеки 002+: raw-SQL кастомные миграции) | Риск вернуть double-spend через ORM-уровень | ⚠️ План обязан определить: lock на уровне PG (`pg_advisory_xact_lock`) + CAS на consume; не ORM-конфиг (переносится в Open Questions plan) |
| FR-1603 (PERFORMER свои планы) | Key Entities (eligibility ⊆ services) | Риск эскалации через правку services после создания плана | ✅ Разрешено: PlanVersion write-once; изменение services владельцем = новая версия; PERFORMER-версия пересчитывает scope при каждом сохранении |
| US3 (полное покрытие → amount=0) | 003 канон депозитов (депозит ДО брони) | Позиция за визитом не должна требовать депозит | ✅ Разрешено: депозит применяется только к chargeable-подмножеству; no-show политика визит-позиций = `noShowBurnsVisit` (двойное наказание одной позиции невозможно) |
| FR-1614 (notice ≤60d) | SC-1605 (self-serve cancel без staff) | Отмена с notice-периодом может выглядеть как блокировка | ✅ Разрешено: notice-период определяет ДАТУ окончания привилегий, не блокирует кнопку отмены (cancel → привилегии до конца notice-периода) |

### 3. Анализ полноты (Gate 3: Completeness & Boundary Coverage)

- **Edge-cases**: **ДА** — 14 зафиксированных (23h incomplete_expired, ACH delayed, webhook reorder/replay, параллельный settlement, недостаток визитов → fallback к деньгам, деактивация плана, отмена с неиспользованными визитами, no-show×депозит×визит, cutoff-отмена, промо×скидка, уход PERFORMER, TZ-сдвиг, повторная покупка пакета, refund заказа).
- **Fallback-стратегии**: **ДА** — fail-closed settlement ДО intent (NFR-1605), fallback визит→деньги, incomplete_expired → рестарт, dunning-уведомления → пауза привилегий.
- **Границы**: `noticePeriodDays ≤ 60`, `minTermMonths ≥ 1` (discount), `rolloverMax=1` default, `expiryDays=90` default, `discountAppliesFromPeriod ≥ 1`. **Дефицит (Medium, не блокирует):** не задан кап активных планов на клиенте и на инстансе (DoS-поверхность витрины) — уточнить на plan (предложение: MAX_ACTIVE_PLANS_PER_CLIENT = 10, MAX_PLANS_PER_INSTANCE = 50).

### 4. Однозначность терминологии (Gate 4: Unambiguity)

- Единый словарь: «план» (MembershipPlan) ↔ «версия плана» (PlanVersion, write-once) ↔ «членство» (Membership, экземпляр у клиента) ↔ «визит» (единица леджера) ↔ «покрытие» (settlement-оси). Термин «кредиты» не используется (канон «визиты»). «Скидка» = только kind=discount членство; «промокоды» вне скоупа. Нарушений: **0**.

### 5. Итоговый статус гейта

- **GATE VERDICT**: **PASS**
- **Risk-профиль**: 3 требования с Risk = 20 (FR-1605, FR-1606, FR-1612 — деньги/леджер/вебхуки) → по Constitution XII обязаны получить Decision Table + State Transition + Exploratory Charter + UAT покрытие на этапе `/speckit.test-design`; 8 High/Medium, 4 Low. Draft RTM: [qa/preliminary-rtm.md](./qa/preliminary-rtm.md).
- **Business plan**: `UPDATE REQUIRED (v2.8.0, packaging delta)` после clarify до plan hardening (VII-B.2); дельта = компонент «членства/пакеты» в §3 + рекуррент как расширение Stripe-шва (не новая интеграция).
- **Next step**: `/speckit.plan`.
