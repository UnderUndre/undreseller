# API Contracts: 016-subscriptions

**Канон**: Next.js App Router route handlers + Payload Local API для домена; Zod-валидация инпутов; error-shapes канон 007/014 (`{error: {code, message}}`). Auth = Payload JWT-cookie (001). Webhooks = существующий `/api/payments/stripe/webhooks` (расширяется, новых webhook-роутов нет).

## 1. Публичные (клиентские)

### `GET /api/memberships/plans`
- Query: `?locale=ru|en` (i18n-поля планов), `?performerId?` (фильтр витрины мастера).
- Ответ: `200 {plans: [{id, versionId, kind, grantSource, priceMinor, currency, interval?, discountPercent?, discountFixedMinor?, coveredServiceIds, coveredProductIds, rules:{...}, termsSummary}]}` — только `active` + текущая версия; кап выдачи 50.
- Ошибки: `400 VALIDATION_FAILED`.

### `POST /api/memberships/purchase` (auth client; гостя редиректим на register/login канон 001)
- Body: `{planVersionId: string}` (Zod).
- Логика: `grantSource=package` → создаёт order (канон 001, PaymentIntent обычный чек) + `grant` леджера по факту `payment_intent.succeeded` (sourceRef `order:<id>`); `grantSource=subscription` (W2) → создаёт Stripe Checkout Session mode=subscription по Price версии + ConsentRecord.
- Ответ (с дискриминатором, фикс B1): `201 {type: 'package', orderId, payment: {clientSecret?}}` | `201 {type: 'subscription', checkoutUrl}` (W2).
- Ошибки: `401 UNAUTHENTICATED`, `404 PLAN_NOT_FOUND`, `409 PLAN_INACTIVE`/`PLAN_VERSION_SUPERSEDED`, `422 DISCOUNT_PACKAGE_INVALID` (попытка купить veto-конфиг), `429` rate-limit (канон 007 RL).

### `GET /api/memberships/me` (auth client)
- Ответ: `200 {memberships: [{id, status, kind, planVersion: {…}, currentPeriodEnd?, balance?: {available, nextExpiry: {amount, at}}}], ledger: [{type, amount, reason, at, expiresAt?}] (последние 50)}`.

### `POST /api/memberships/{id}/pause|resume|cancel` (W2, auth client — владелец членства)
- `cancel`: всегда доступна (legal parity); ставит `cancelAtPeriodEnd=true`, возвращает `200 {status, effectiveEnd}`. `pause`: только если `rules.pauseAllowed` и статус `active`. `resume`: новый период.
- Ошибки: `403 MEMBERSHIP_NOT_OWNED`, `409 INVALID_STATE_TRANSITION`, `422 PAUSE_NOT_ALLOWED`.

## 2. Админские (Payload /admin + REST)

- CRUD `MembershipPlans` через access control (FR-1603): OWNER — все; PERFORMER — только планы `ownerRole=performer, performerId=себя` и eligibility ⊆ свои services (`403 PLAN_SCOPE_FORBIDDEN`); OPERATOR — read-only без /admin-доступа (канон ролей).
- Правка активного плана = новая PlanVersion (сервисный хук), старая версия write-once.

## 3. Webhooks (расширение `/api/payments/stripe/webhooks`)

Матрица обработки (все: верификация подписи rawBody канон 003 + идемпотентность по event id через InboxEvent):

| Event | Действие |
| :--- | :--- |
| `payment_intent.succeeded` (**Wave 1, фикс F1 antigravity**) | диспетчер в существующем обработчике: заказ БЕЗ slot_reservation И с plan_version_id → пакетная ветка: транзакционный INSERT membership + `grant` (sourceRef `order:<id>:<posIndex>`); иначе legacy booking-путь `applyGatewayEvent` |
| `checkout.session.completed` | привязка membership к `stripeSubscriptionId`, статус `active` при mode=subscription |
| `customer.subscription.created` | зеркало статуса `active`, период-границы (раздельные обработчики — фикс F11 antigravity) |
| `customer.subscription.updated` | зеркало статуса (`active/past_due/canceled/paused/unpaid`), период-границы |
| `customer.subscription.deleted` | `canceled`, привилегии до конца оплаченного периода |
| `invoice.paid` | **грант визитов** (если версия kind=visits): `grant` с sourceRef `stripe:in_<id>`, expiresAt = конец периода (FR-1612; идемпотент по invoiceId) |
| `invoice.payment_failed` | статус `past_due` + dunning-уведомление через outbox (004) |
| `invoice.payment_action_required` | 3DS-уведомление клиенту (email/TG) |

**Дедупликация (фикс F4 antigravity):** по Stripe **Event ID** (`event.id`, `evt_xxx`) в InboxEvent — НЕ по object id (`sub_123` один на всю цепочку lifecycle-событий подписки и молча глотал бы их через `ON CONFLICT DO NOTHING`).

## 4. Внутренний контракт settlement

```ts
// src/lib/memberships/settlement.ts — PURE + loader
type SettlementItem = { productId: string; priceMinor: number }; // позиции 014 items_json / orders items
type SettlementDecision = {
  coveredByCredit: Array<{ productId: string; creditsCount: number }>; // визиты, НЕ деньги (фикс F10 antigravity)
  discounted: Array<{ productId: string; originalMinor: number; finalMinor: number; membershipId: string }>;
  chargeable: Array<{ productId: string; priceMinor: number }>;
  appliedDiscount: { membershipId: string; percent?: number; fixedMinor?: number } | null; // best-of
  ledgerOps: Array<{ type: 'consume'; clientId: string; sourceRef: string; creditsCount: number }>; // grantId назначает creditLedger при вставке
};
resolveSettlement(items: SettlementItem[], clientId: string, mode: 'booking' | 'shop'): Promise<SettlementDecision>;
```
- Инварианты: `chargeable = items − coveredByCredit`; скидка применяется только к `chargeable ∩ eligibility`; один discount-источник (best-of); consume резервируется атомарно (advisory lock), коммитится транзакционно с доменным событием; `MEMBERSHIP_CREDIT`-метка в settlement_json, не в PaymentIntent; `clientId` резолвится вызывающим (booking: lookup `users` по верифицированному `customerEmail`, гость → `null` → чистый chargeable; shop: auth-клиент сессии — фикс F9 antigravity).

## 5. Коды ошибок (новые, error-shapes снапшот расширяется)

`DISCOUNT_PACKAGE_INVALID (422)`, `PLAN_SCOPE_FORBIDDEN (403)`, `PLAN_NOT_FOUND (404)`, `PLAN_INACTIVE (409)`, `PLAN_VERSION_SUPERSEDED (409)`, `MEMBERSHIP_NOT_OWNED (403)`, `INVALID_STATE_TRANSITION (409)`, `PAUSE_NOT_ALLOWED (422)`, `SETTLEMENT_INVALID (422)`.

Fallback-инвариант: недостаток визитов НЕ ошибка — позиция уходит в `chargeable` (деньги); `SETTLEMENT_INVALID` только на невалидной конфигурации/данных.
