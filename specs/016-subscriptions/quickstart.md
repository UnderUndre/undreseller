# Quickstart: 016-subscriptions

**Цель**: разработчик за 15 минут поднимает фичу локально и прогоняет сценарии Wave 1 + Wave 2 (mock).

## 1. Предусловия

```bash
cd repos/undreseller
pnpm install
cp .env.example .env   # DATABASE_URI, PAYLOAD_SECRET, STRIPE_SECRET_KEY (test), STRIPE_WEBHOOKS_SIGNING_SECRET (имя канон .env.example, фикс F13)
pnpm dev               # localhost:3000, /admin
```

## 2. Seed

В `/admin`: создать 2 услуги (Product, bookable, `priceInUSD` 50/80, разным PERFORMER если есть) + 1 товар (shop-продукт, price 30). Создать планы через админ-конфигуратор:
- «Пакет 2 визита» (visits+package, priceMinor 8000, eligibility: услуга A + товар).
- «Постоянный −20%» (discount+subscription, discountPercent 20, minTermMonths 3) — для W2.

## 3. Wave 1 сценарий (без Stripe Billing)

1. Клиент: регистрация/логин → `/memberships` → купить «Пакет 2 визита» (обычный чек 001).
2. `GET /api/memberships/me` → `balance.available = 2`.
3. Запись на услугу A (composite-флоу 014) → чек показывает «за счёт пакета», PaymentIntent на 0 → `balance = 1`.
4. Корзина товаров: [товар из пакета, товар не из пакета] → частичное покрытие: charge = второй товар; `settlement_json` в заказе показывает split.
5. Отмена брони до cutoff → `restore`, `balance = 2`.

## 4. Wave 2 сценарий (Stripe Billing, mock/test keys)

```bash
pnpm stripe-webhooks   # отдельный терминал: stripe listen --forward-to localhost:3000/api/payments/stripe/webhooks
```

1. Купить «Постоянный −20%» → redirect на Stripe Checkout (test card `4242…`) → webhook `checkout.session.completed` → membership `active`.
2. `stripe trigger invoice.paid` → ledger `grant` (kind=visits планы) / скидка применяется к следующим броням и заказам.
3. `stripe trigger invoice.payment_failed` → статус `past_due`, скидка НЕ применяется, dunning-уведомление.
4. Self-serve cancel в кабинете → `cancelAtPeriodEnd`, привилегии до конца периода.

## 5. Тесты

```bash
pnpm validate                      # tsc 0
pnpm test:int                      # vitest: ≥232 существующих + memberships-набор
pnpm test:e2e -- memberships.e2e   # W1-петля на mock-рельсах (E2E_GATEWAY=fake канон 015)
```

## 6. Частые грабли

- Вебхуки не приходят: проверь `STRIPE_WEBHOOK_SECRET` и что тестируем события из матрицы contracts §3.
- «Грант не пришёл»: грант только на `invoice.paid` (D3), не на статусе подписки.
- Отрицательный баланс/двойной consume: advisory lock в creditLedger — не обходить ORM-слоем (D6).
- Deact плана не убивает членства: версионность — активные доезжают на своей PlanVersion.
