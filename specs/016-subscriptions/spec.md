# 📋 СПЕЦИФИКАЦИЯ (FEATURE SPEC)

**Slug:** `016-subscriptions`
**Репозиторий:** `UnderUndre/undreseller` · **База:** 001–015 (`specs/main/architecture.md`)
**Статус:** **CLARIFIED — v1.3 (2026-11-22; Q1–Q3 резолвлены; remediation analyze#1 + antigravity review `38bf304` 13/13 findings интегрированы: F1 пакет-грант через существующий webhook, F2 UNIQUE(client_id,source_ref,type), F3 партионный учёт grantId, F5 consume-on-HOLD + restore на ВСЕХ точках освобождения, F6 zero-amount checkout FE, F7 jobs enum DDL, F8/F9 users-резолв клиента; готова к implement)**
**Триггер / Signal (L1):** директива владельца 2026-11-22 (brainstorm-сессия, лог: `.ai/dialogs/log/2026-11-22-zcode-brainstorm-016-subscriptions.md`): платформа должна поддерживать все три модели удержания клиентов (скидка-членство, визиты по подписке, разовые пакеты) — **и для услуг, и для товаров**. Честная оговорка Reality Gate: L1-спрос отсутствует (0 клиентов в воронке), фича строится как capability шаблона, не как ответ на клиентский сигнал; пилот-валидация — после Wave 1 на живом мастере.
**Source of truth по бизнесу:** `undreplans/docs/projects/undreseller/undreseller-business-plan.md` v2.7.2. **Business plan: UPDATE REQUIRED (v2.8.0, packaging delta) после clarify, до hardening plan (Constitution VII-B.2):** §3 таблица пакетов получает компонент «членства/пакеты визитов (спека 016)»; §2.4 рекуррентный биллинг = расширение существующего Stripe-шва (PaymentAdapter), НЕ новая внешняя интеграция — Scope Knife «ровно 1 внешняя бизнес-интеграция» не нарушается (ICS Calendar Feed остаётся единственной non-payment интеграцией; ЮKassa-recurring остаётся за швом до L1-сигнала RU).
**Design references:**
* **L2 (vendor docs, прочитаны напрямую):** [Stripe: Design a subscriptions integration](https://docs.stripe.com/billing/subscriptions/designing-integration), [Stripe: How subscriptions work](https://docs.stripe.com/billing/subscriptions/overview) — lifecycle-статусы, 23h incomplete-окно, Smart Retries (рекуррентные попытки ≠ первый чарж), `invoice.paid` как факт оплаты, ACH delayed confirmation, pause_collection, неизменяемость Price.
* **L3 (отраслевой паттерн, [UNRELIABLE: LEVEL 3]):** Mangomint / Vagaro / GlossGenius membership-модели: визиты/мес, rollover ≤1 с капом, expiry ~90 дней, заморозка вместо отмены, notice period 30–60 дней.
* **L1 (репо):** каноны 001 (orders/checkout), 003/012 (deposits, `amountMinor`, PaymentIntent), 007 (BookingIntent non-FSM, trust gate), 014 (composite basket, однородный paymentMode), 004 (client TG bot), 013 (AI triage/GDPR purge), 010 (i18n).

---

## 1. Контекст, Обоснование и Границы

### 1.1. Проблема

Сегодня монетизация инстанса строго транзакционная: разовая запись на услуги (composite-корзина 014, `bookingService.ts`) и разовая покупка товаров (orders/checkout 001, `@payloadcms/plugin-ecommerce`). Повторный клиент платит ту же цену, что и первый: у бизнеса нет механизма удержания (recurring revenue, предсказуемая загрузка, «постоянный клиент платит меньше»). Каждая из трёх отраслевых моделей удержания по отдельности не покрывает запрос владельца: нужны все три, причём применимые к обоим типам позиций (услуги И товары).

Ограничения, которые нельзя ломать: money-канон 003/012/014 (`orders.amount` = списываемая сумма minor units; `assertProviderAmountMatch`; один PaymentIntent на чардж; однородный paymentMode корзины), FSM `bookingFsm.ts` (pure two-track), GiST EXCLUDE + advisory locks (002), 007 trust gate, Visa Core Rules §5.4.2.5 канон депозитов (003), append-only уведомления через durable outbox (004), GDPR purge (013), Expand/Contract миграции (Constitution X).

### 1.2. Решение (единая матрица планов, две волны)

Ключевая декомпозиция: **не три параллельные фичи, а одна сущность плана с двумя осями.**

| | **grantSource: package (разовый чек)** | **grantSource: subscription (рекуррент, Stripe Billing)** |
| :--- | :--- | :--- |
| **kind: visits (визиты)** | **Wave 1:** «Пакет 10 стрижек» / «Набор 5 товаров» | **Wave 2:** «2 стрижки/мес» |
| **kind: discount (скидка)** | ❌ **Запрещено** (см. Via Negativa) | **Wave 2:** «Постоянный клиент: −20%» |

1. **MembershipPlan (версионируемый):** `kind` (`visits|discount`), `grantSource` (`package|subscription`), цена в minor units, период, **eligibility = услуги и/или товары** (ссылки на products: bookable-услуги и товары каталога), правила (`rolloverMax`, `expiryDays`, `minTerm`, `pauseAllowed`, `noticePeriodDays`, `noShowBurnsVisit`, `refundRestoresCredit`). Правка плана создаёт новую **неизменяемую PlanVersion**: Stripe Price неизменяем на уровне API (L2), активные подписки доезжают на старой версии.
2. **CreditLedger (append-only):** журнал визитов клиента: `grant | consume | restore | expire`, каждая запись = сумма + причина + ссылка на источник (заказ пакета / инвойс подписки / бронь / отмена). Двойное списание исключается транзакционностью + advisory lock на клиентский баланс.
3. **Settlement engine (единая точка):** на входе — набор priced-позиций (позиции брони 014 ИЛИ позиции заказа 001), на выходе — решение: какие позиции покрыты визитами, на какие действует member-скидка (best-of, без стакинга), остаток → обычный charge. Канон `amountMinor` сохраняется: позиции, покрытые визитами, не попадают в chargeable-набор; полный покрытием → `orders.amount = 0` (расширение NONE-канона AG-F2 режимом `MEMBERSHIP_CREDIT`).
4. **Две волны (резолв Q1: один спек, ДВЕ волны поставкой отдельными релизами):**
   * **Wave 1:** `visits + package` — леджер, settlement, покупка пакета через **существующие** PaymentIntent-рельсы (вебхуки `payment_intent.*` уже есть, Stripe Billing не нужен), баланс «Мои визиты».
   * **Wave 2:** `subscription` (обе kind) + `discount` — Stripe Checkout mode=subscription, новый webhook-контур (`checkout.session.completed`, `customer.subscription.created/updated/deleted`, `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`), пауза/отмена, напоминания, legal-конверт.

### 1.3. Via Negativa (Strict Taboos)

1. **Клетка `discount + package` запрещена** на уровне валидации конфигурации плана: скидка без временного обязательства = абьюз («купил, снял одну дорогую позицию, бросил»); визиты вперёд без обязательства легальны (пакет), скидка вперёд без обязательства — нет. → `422 DISCOUNT_PACKAGE_INVALID`.
2. **Визиты не начисляются по статусу подписки.** Только `invoice.paid` (ACH/SEPA delayed confirmation: статус `active` приходит раньше денег, L2). Дисконт-привилегии — только при `active` (`past_due`/`unpaid`/`paused` → скидка не применяется).
3. **Стакинг скидок запрещён** (см. Q3): один discount-источник за settlement, best-of.
4. **Никакой второй платёжный провайдер в этой спеке.** ЮKassa-recurring, Stars, NOWPayments — за PaymentAdapter-швом, отдельные спеки по L1-сигналу.
5. **Никаких offline-расчётов баланса на клиенте.** Settlement решает сервер; клиент получает результат, не инпуты скидки.
6. **Не ломать однородность paymentMode** chargeable-подмножества корзины (014); визит-покрытие — отдельная ось, не «четвёртый paymentMode» внутри одного PaymentIntent.
7. **Отмена не сложнее подписки** (legal-инвариант: ROSCA/state ARL/EU; федеральный click-to-cancel в США вакэйтнут 8th Cir. 2026-07-08, но штаты/ЕС действуют): self-serve cancel обязателен.
8. **Ledger без PII:** ссылки на client id + источники; никаких email/телефонов в записях леджера (013 gdprPurge совместимость).

---

## 2. User Stories (Prioritized)

### US1 — Конструктор планов в админке (P0)

Мастер/владелец создаёт план: выбирает тип (визиты или скидка), источник (разовый пакет или подписка), цену и период, отмечает покрытые услуги и/или товары, настраивает правила (rollover, сгорание, минимальный срок, пауза). Правка активного плана создаёт новую версию, не трогая существующие членства.

**Why this priority:** без конфигуратора ничего остального нет; версионность — свойство платёжного API, не опция.

**Independent Test:** создать план «visits+package» на 2 услуги + 1 товар; создать «discount+subscription»; попытаться создать запрещённый «discount+package» и получить отказ.

**Acceptance Scenarios:**

1. **Given** активный план v1 с подписчиками, **When** владелец меняет цену, **Then** создаётся версия v2, активные членства остаются на v1, новые покупки идут на v2.
2. **Given** конфигуратор, **When** выбран `kind=discount, grantSource=package`, **Then** сохранение отклоняется с ошибкой `DISCOUNT_PACKAGE_INVALID`.

### US2 — Клиент покупает пакет и тратит визиты на услуги И товары (P0, Wave 1)

Клиент выбирает пакет на витрине, оплачивает разовым чеком (существующие рельсы), получает визиты на баланс. При записи на услуги визиты списываются; при покупке товаров визиты списываются; баланс виден в клиентском кабинете.

**Why this priority:** это Wave 1 — работает на существующих платёжных рельсах, даёт пилот-валидацию спроса без Stripe Billing.

**Independent Test:** купить пакет (2 визита), записаться на услугу (−1), купить товар (−1), баланс = 0; повторная запись при 0 визитов → обычный charge.

**Acceptance Scenarios:**

1. **Given** клиент с балансом 2, **When** создана бронь с 1 покрытой позицией, **Then** ledger `consume −1`, позиция исключена из chargeable-набора.
2. **Given** клиент с балансом 0, **When** checkout корзины товаров, **Then** полный charge по канону 001, ledger без записей.

### US3 — Settlement смешанной корзины (P0, Wave 1)

Корзина/бронь содержит позиции, покрытые визитами, и не покрытые. Система списывает визиты по покрытым, остальное берёт деньгами по существующему канону.

**Why this priority:** главный шов с 014/001; без него пакеты применимы только к «чистым» корзинам, что разваливает домен.

**Independent Test:** бронь items=[A(покрыта), B(не покрыта)] в режиме FULL_PREPAYMENT: PaymentIntent на B, ledger consume A, `orders.amount = price(B)`; чек-снапшот itemized с пометкой «за счёт пакета».

**Acceptance Scenarios:**

1. **Given** корзина [A покрыт, B не покрыт, C не покрыт], **When** settlement, **Then** визиты списаны на A, charge = B + C, paymentMode chargeable-подмножества однороден.
2. **Given** все позиции покрыты, **When** settlement, **Then** `orders.amount = 0`, PaymentIntent не создаётся, письмо/карточка показывают «за счёт пакета».

### US4 — Клиент подписывается на рекуррентный план (P0, Wave 2)

Клиент выбирает подписку (визиты/мес или скидка-членство), проходит Stripe Checkout с сохранённой картой; далее списания автоматические. При неудачном списании система уведомляет и приостанавливает привилегии; клиент может поставить паузу и отмениться сам-сервис.

**Why this priority:** собственно «подписки»; без этого фича не отвечает запросу владельца.

**Independent Test:** оформить подписку на тестовых ключах; инвойс оплачен → визиты начислены; симулировать payment_failed → скидка не применяется, уведомление ушло; отмена self-serve → привилегии до конца оплаченного периода.

**Acceptance Scenarios:**

1. **Given** подписка `visits+subscription`, **When** `invoice.paid`, **Then** ledger `grant +N` с expiry-границей периода.
2. **Given** подписка в `past_due` после исчерпания ретраев, **When** клиент делает запись, **Then** member-скидка НЕ применяется (визиты предыдущих периодов действуют по своим правилам).
3. **Given** первая оплата не прошла в 23-часовое окно, **When** статус `incomplete_expired`, **Then** членство не создано, денег не списано, клиент может начать заново.

### US5 — Скидка-членство на чеки услуг и товаров (P1, Wave 2)

Активное членство со скидкой уменьшает итог брони и заказа на процент/фикс, с минимальным сроком против абьюза.

**Why this priority:** Wave 2; механика проще леджера, но зависит от lifecycle-контура подписок.

**Independent Test:** членство −20%, бронь на 100 → charge 80; заказ товаров на 50 → charge 40; отмена self-serve доступна всегда (привилегии до конца оплаченного периода, будущие списания остановлены); в первом периоде скидка не действует (`discountAppliesFromPeriod=2`).

**Acceptance Scenarios:**

1. **Given** активное членство −20% и бронь, **When** settlement, **Then** чек −20% на eligibility-позиции, не-eligible позиции по полной.
2. **Given** два discount-членства у клиента, **When** settlement, **Then** применяется ровно одно (best-of: максимальная выгода клиента), второе не расходуется.

### US6 — Жизненный цикл: пауза, rollover, сгорание, возвраты (P1, Wave 1/2)

Клиент ставит подписку на паузу (отпуск); неиспользованные визиты переносятся по правилам плана; просроченные визиты сгорают кроном; отмена брони до cutoff возвращает визиты; no-show сжигает визит по политике плана.

**Why this priority:** Day-2 механика, без которой леджер разваливается в споры, но поверх базовой петли.

**Independent Test:** пауза → списания и grant'ы останавливаются, возобновление → новый период; визит старше expiryDays сгорает записью `expire`; отмена брони до cutoff → `restore`.

**Acceptance Scenarios:**

1. **Given** `noShowBurnsVisit=true`, **When** no-show по брони, оплаченной визитом, **Then** визит не возвращается, событие в ledger с причиной.
2. **Given** подписка на паузе, **When** наступает дата списания, **Then** инвойс не генерируется, grant'ы не начисляются.

### US7 — Совместимость, безопасность и комплаенс (P0, верификационная)

Все существующие гейты зелёные: trust gate (007), депозиты (003/012), composite (014), AI triage/GDPR (013), Telegram outbox (004); webhook-верификация и идемпотентность; legal-конверт Wave 2 (disclosure до оплаты, consent log, self-serve cancel, напоминание до продления, notice period).

**Why this priority:** не-функциональная, но блокирующая: регресс в канонах денег и trust-гейте недопустим.

**Independent Test:** полный int-прогон ≥232 существующих тестов зелёный; adversarial-тест двойного списания визита из двух параллельных сессий; webhooks без подписи отклоняются; replay события не даёт двойного grant'а.

**Acceptance Scenarios:**

1. **Given** одинаковый webhook доставлен дважды, **When** обработка, **Then** второй дамп идемпотентно игнорируется (без двойного grant'а).
2. **Given** Wave 2 чек-аут, **When** клиент оформляет подписку, **Then** условия (цена, период, правила отмены) показаны до оплаты, timestamp консента сохранён.

---

## 3. Edge Cases

- Первая оплата подписки не прошла за 23 часа → `incomplete_expired`: членство не создаётся, повторный старт создаёт новую подписку (L2-канон Stripe; Smart Retries первый чарж не ретраят).
- ACH/SEPA delayed confirmation → статус `active` раньше денег: грант визитов только по `invoice.paid`, скидка — по фактическому статусу оплаты инвойсов.
- Вебхуки вне порядка / повторная доставка → идемпотентность по event id + устойчивые транзишены состояния членства.
- Два параллельных settlement'а на одном клиенте → advisory lock на баланс; CAS на consume; двойное списание невозможно.
- Визитов не хватает на позицию → позиция уходит в chargeable-набор (fallback к деньгам), не блокирует корзину.
- План деактивирован → существующие членства доезжают на своей версии до конца периода; новые покупки недоступны.
- Отмена подписки с неиспользованными визитами → [политика плана] по умолчанию визиты действуют до конца оплаченного периода, потом expire.
- No-show на брони с депозитом И визитами одновременно → депозит-канон 003 на chargeable-позиции, визит-политика на покрытых; двойное наказание одной позиции невозможно (позиция либо покрыта визитом, либо в chargeable).
- Возврат/отмена брони после cutoff → визит не возвращается (канон cutoff 014).
- Промокод vs member-скидка → best-of, без суммирования.
- PERFORMER покидает бизнес → его eligibility-планы деактивируются, активные членства на его услуги уведомляют клиентов (outbox 004).
- Смена часового пояса инстанса → expiry вычисляется по канону TZ инстанса, записи леджера хранят UTC.
- Клиент покупает второй пакет того же плана → второй grant, expiry независимы (банкование допустимо в пределах rollover-капа для подписок; для пакетов — без капа).
- Отмена заказа товаров с визитами → policy `refundRestoresCredit`; деньги-часть по канону refunds 001.

---

## 4. Requirements

### Functional Requirements

* **FR-1601 (Schema — Expand-only, Constitution X):**
  * коллекция `MembershipPlans`: поля `kind` (`visits|discount`), `grantSource` (`package|subscription`), `priceMinor`, `currency`, `interval` (для subscription), `services[]` + `products[]` (eligibility, связь с products), правила: `rolloverMax` (default 1), `expiryDays` (default 90), `minTermMonths` (default 0; для discount-подписок обязателен ≥1), `pauseAllowed` (default true), `noticePeriodDays` (default 30, max 60), `noShowBurnsVisit` (default true), `refundRestoresCredit` (default true), `discountPercent|discountFixedMinor` (только для kind=discount), `active`;
  * коллекция `PlanVersions` — неизменяемые снапшоты конфигурации (write-once); `MembershipPlan` активная версия = указатель;
  * коллекция `Memberships`: client ↔ PlanVersion, `status` (`active|past_due|paused|canceled|unpaid|expired`), зеркала провайдера (subscription id, last invoice id), период-границы;
  * коллекция `CreditLedger`: append-only (`access.update/delete: () => false`), `type` (`grant|consume|restore|expire`), `amount`, `reason`, `sourceRef`, `expiresAt`; миграции только additive (`CREATE TABLE IF NOT EXISTS`-канон 014 + twin-column правило версионных таблиц).
* **FR-1602 (Veto-клетка):** конфигурация `kind=discount` + `grantSource=package` отклоняется на сохранении: `422 DISCOUNT_PACKAGE_INVALID`; kind=discount требует `discountPercent` XOR `discountFixedMinor > 0` и `minTermMonths ≥ 1`.
* **FR-1603 (RBAC планов, резолв Q2):** `OWNER` управляет всеми планами, включая товарную eligibility и кросс-мастерские планы. `PERFORMER` создаёт/правит планы, покрытые ТОЛЬКО собственными услугами (eligibility ⊆ свои services; чужая/товарная eligibility → 403 PLAN_SCOPE_FORBIDDEN). `OPERATOR` планы не трогает (диспетчерский канон). Конфигуратор: /admin для OWNER, app-поверхность для PERFORMER в своих границах.
* **FR-1604 (Витрина и покупка пакета, Wave 1):** планы `visits+package` видны на витрине (страница бизнеса/мастера + товары-секции), покупка = обычный orders-чек (канон 001) с логом источника grant'а; **грант визитов кодируется в существующем обработчике `payment_intent.succeeded`** (фикс F1 antigravity: текущий `applyGatewayEvent` INNER JOIN-ит slot_reservations и отбрасывает заказы без слотов как UNMATCHED — до его диспетчера добавляется пакетная ветка: заказ без slot_reservation И с plan_version_id → транзакционный grant); покупка требует аутентифицированного клиента (гость → register/login); `i18n` ru/en.
* **FR-1605 (CreditLedger — транзакционность):** `grant/consume/restore/expire` пишутся в той же транзакции, что и доменное событие (создание брони / заказ / инвойс); advisory lock на баланс клиента; идемпотентность по **`(client_id, source_ref, type)`** с гранулярным sourceRef (`booking:<intentId>:<positionIndex>`, `cron:expiry:<runId>:<clientId>:<grantId>` — фикс F2 antigravity); **партионный учёт**: consume/restore/expire ссылаются на `grantId` лота (фикс F3 antigravity), expire списывает ТОЛЬКО фактический остаток лота (`grant.amount − Σconsumed − Σexpired`); отрицательный баланс невозможен (consume проверяет и резервирует атомарно).
* **FR-1606 (Settlement engine):** единая функция решения: вход = priced-позиции (booking items 014 / order items 001) + активные членства клиента; выход = `{coveredByCredit[], discounted[], chargeable[], appliedDiscount, ledgerOps[]}` (единицы леджера = `creditsCount` визитов, НЕ деньги; фикс F10 antigravity); результат снапшотится в `settlement_json` интента/заказа; сервер-онли (клиент не присылает discount-инпуты); **clientId резолвится по верифицированному `customerEmail` из `users`** (фикс F9 antigravity: публичная запись неавторизована; гость без зарегистрированного email → чистый chargeable-набор без привилегий); один discount-источник за settlement, best-of (резолв Q3): при нескольких discount-членствах применяется ровно одно с максимальной выгодой клиента, остальные не расходуются; визит-покрытие приоритетнее скидки (скидка считается на остаток, не покрытый визитами).
* **FR-1607 (Booking-интеграция, Wave 1):** `bookingService` вызывает settlement до создания PaymentIntent; chargeable-подмножество сохраняет канон 014 (однородный paymentMode, `orders.amount` = списываемая сумма, `assertProviderAmountMatch`); полное покрытие → `orders.amount = 0` без PaymentIntent (NONE-канон AG-F2 + `MEMBERSHIP_CREDIT` в снапшоте); **consume резервируется в момент создания брони (HELD)**, а restore вызывается на КАЖДОЙ точке освобождения слота (фикс F5 antigravity): `holdSweep` (истечение 15-мин холда), `payment_intent.payment_failed`, `releaseAfterPaymentInitFailure`, `STAFF_REJECT`, `cancelBookingByClientChat` (TG-бот), отмена клиентом до cutoff канона 014; no-show по политике `noShowBurnsVisit` (позиция, покрытая визитом, не может одновременно наказываться депозитом); restore наследует `expiresAt` исходного гранта с полом `GREATEST(original, now + 7 дней)` (защита от мгновенного сгорания, фикс F3).
* **FR-1608 (Shop-интеграция, Wave 1):** checkout товаров проходит тот же settlement; полное покрытие → заказ amount=0 с декрементом инвентаря канона 001; **frontend checkout поддерживает zero-amount путь** (фикс F6 antigravity: `ConfirmOrder.tsx` требует `payment_intent` в searchParams — добавляется подтверждение по `orderId+accessToken` без Stripe; кнопка «Оформить за счёт пакета» вместо `initiatePayment`); частичное → charge остатка; refund заказа → restore визитов по `refundRestoresCredit`.
* **FR-1609 (Баланс клиента):** клиентский кабинет (app-поверхность) показывает активные членства, баланс визитов с expiry-датами, историю ledger (свои записи); клиентский TG-бот (004) — команда баланса (P1).
* **FR-1610 (Expiry):** cron-джоб Payload (канон AutorunCron 004, slugs регистрируются в `payload.config.ts` + enum DDL `ALTER TYPE enum_payload_jobs_task_slug ADD VALUE IF NOT EXISTS` — фикс F7 antigravity, канон 013) помечает просроченные визиты записью `expire` **с партионным расчётом остатка лота** (фикс F3); UTC-вычисление, TZ инстанса для дисплея; за N дней до сгорания — уведомление (email + TG outbox).
* **FR-1611 (Подписка — покупка, Wave 2):** Stripe Checkout `mode=subscription` по PlanVersion; до оплаты отображаются условия (цена, период, правила отмены/паузы/сгорания); timestamp консента логируется; 23h incomplete-окно обрабатывается (`incomplete_expired` → предложение начать заново); ПланВерсия → Stripe Price синхронизируется (Price неизменяем, правка = новая версия + новый Price).
* **FR-1612 (Webhooks, Wave 2):** обязательный набор `checkout.session.completed`, `customer.subscription.created|updated|deleted`, `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`; верификация подписи (канон 003 rawBody); идемпотентность по event id; **grant визитов строго на `invoice.paid`**; скидка-привилегия строго при `active`; `past_due/unpaid/paused/canceled` → зеркалится в `Memberships.status`; `invoice.payment_failed` → уведомление клиенту (email + TG outbox).
* **FR-1613 (Discount-членство, Wave 2):** best-of скидка применяется к booking и order чекам на eligibility-позиции; self-serve отмена ВСЕГДА доступна (legal-паритет; аудиторский фикс G2: `minTermMonths` НЕ блокирует отмену); `minTermMonths` = обязательство, явно подтверждаемое при консенте (дисклеймер «обязательство N мес» до оплаты); анти-абьюз-механика = `discountAppliesFromPeriod` (default 2: первый оплаченный период без скидки, конфигурируемо ≥1); после отмены — `cancel_at_period_end` семантика (привилегии до конца оплаченного периода, последующие списания остановлены).
* **FR-1614 (Пауза/отмена, Wave 2):** `pauseAllowed=true` → пауза маппится на провайдерский pause-механизм (инвойсы и grant'ы останавливаются, возобновление = новый период); self-serve cancel в клиентском кабинете + клиентский бот; `noticePeriodDays ≤ 60` валидируется на конфигурации.
* **FR-1615 (Напоминания и dunning, Wave 2):** напоминание о продлении за 7 дней до списания (email/TG); уведомление о неудачном списании с ссылкой на обновление карты; трекинг ретраев — провайдерский (Smart Retries), состояние — по webhook'ам.
* **FR-1616 (Совместимость 007/013/004):** trust gate/OTP-фаза не меняется (членство не заменяет trust-валидацию записи); aiTriage `item_id` канон не нарушается; `gdprPurge` каскадит членства/леджер клиента (анонимизация, 013-канон); все уведомления через durable outbox (004). Уход/деактивация PERFORMER: его eligibility-планы → `inactive` (новые покупки закрыты), активные членства уведомляются через outbox, уже начисленные визиты действуют по своим `expiresAt` (remediation E1 analyze#1).

### Non-Functional Requirements

* **NFR-1601 (Zero Regression):** `pnpm validate/lint/build` = 0; `pnpm test:int` ≥ 232 существующих зелёных + новые membership-тесты; e2e гейты 015 зелёные.
* **NFR-1602 (Zero New Dependencies):** 0 новых пакетов (Stripe SDK 18.5 покрывает Billing; cron — Payload jobs).
* **NFR-1603 (Settlement Perf):** settlement не добавляет >2 SQL-запросов к существующему чек-пути; p95 накладных ≤ 20 ms.
* **NFR-1604 (Expand-only миграции):** additive-канон 014 (twin-column версионных таблиц); `down()` дропает только новое.
* **NFR-1605 (Fail-closed деньги):** settlement-отказы (недостаточно визитов при заблокированном fallback, невалидная конфигурация плана) происходят ДО создания PaymentIntent/строк БД; ledger-операции транзакционны с доменным событием; расхождение ledger↔домен невозможна по построению.
* **NFR-1606 (Webhook-безопасность):** верификация подписи на rawBody (канон 003), идемпотентность, replay-защита; лог без PII/секретов (PCI DSS Req 10 канон конституции).
* **NFR-1607 (i18n):** все новые поверхности ru/en (канон 010), нет хардкода строк.
* **NFR-1608 (GDPR):** ledger/членства не содержат PII; purge каскад — верификационный тест.
* **NFR-1609 (Money-канон):** `assertProviderAmountMatch`, refunds-идемпотентность 003, NONE-канон 014 — без правок семантики; `MEMBERSHIP_CREDIT` — только метка снапшота, не новый charge-режим PaymentIntent.
* **NFR-1610 (Legal-конверт Wave 2):** disclosure-before-payment, consent log, self-serve cancel parity, renewal reminder ≥7 дней, notice ≤60 дней — покрыты тестами (не юр-консультация: чеклист в плане).

### Security & Threat Mitigation (STRIDE)

* **Spoofing:** webhook-верификация подписи на rawBody; покупка/отмена только от аутентифицированного клиента (канон 001 auth), сессии — канон 001.
* **Tampering:** серверный settlement (клиент не присылает цены/скидки/баланс); PlanVersion write-once; ledger append-only (update/delete access запрещён); идемпотентные ключи от сервера.
* **Repudiation:** consent log (timestamp, версия условий); ledger с причинной цепочкой каждого изменения баланса; outbox-лог уведомлений.
* **Information Disclosure:** ledger без PII; баланс виден только владельцу баланса; staff-поверхности по RBAC канона.
* **Denial of Service:** rate-limit на endpoints покупки/подписки (канон 007 composite RL); кап активных планов на инстанс; expiry-крон ограничен батчами.
* **Elevation of Privilege:** RBAC из FR-1603 (Q2); PERFORMER не видит чужие балансы; discount не применим вне eligibility; IGP-канон max-иерархии `hasMinimumRole`.

### Key Entities

* **MembershipPlan:** конфигурация предложения (тип, источник, цена, eligibility, правила); версионнируется.
* **PlanVersion:** неизменяемый снапшот плана на момент продажи/продаж.
* **Membership:** конкретное членство клиента (статус, период, зеркала провайдера).
* **CreditLedger entry:** атомарное изменение баланса визитов с причиной и источником.
* **SettlementDecision:** решение расчёта по набору позиций (снапшотится в intent/order).
* **ConsentRecord:** факт согласия на рекуррентные условия (timestamp, версия условий).

---

## 5. Success Criteria

* **SC-1601:** мастер конфигурирует и публикует план за < 5 минут на свежем инстансе (руками, без документации).
* **SC-1602:** клиент покупает пакет и тратит визит на услугу за ≤ 2 минут и 2 переходов от витрины.
* **SC-1603:** 0 двойных списаний визитов в adversarial-прогоне (параллельные сессии на одном балансе).
* **SC-1604:** смешанная корзина (покрытые + непокрытые позиции) оформляется без ошибок money-канона (снапшот-тесты 014/001 зелёные).
* **SC-1605:** Wave 2: напоминание о продлении доставляется ≥ 7 дней до списания в 100% активных подписок; отмена self-serve выполняется клиентом без участия staff.
* **SC-1606:** полный int-прогон ≥ 232 существующих тестов зелёный; e2e-гейты 015 не регрессируют.

---

## 6. Предполагаемая карта файлов

| Область | Пути (ожидаемые) |
| :--- | :--- |
| Коллекции | `src/collections/MembershipPlans.ts`, `PlanVersions.ts`, `Memberships.ts`, `CreditLedger.ts` (+ access-конфиги) |
| Домен | `src/lib/memberships/{planService,creditLedger,settlement}.ts` |
| Интеграции | `src/lib/booking/bookingService.ts` (settlement-хук), shop-checkout путь 001 (settlement-хук), `src/lib/payments/webhookHandlers.ts` (Wave 2 events) |
| Jobs | expiry-сweep + reminders (Payload cron, канон 004) |
| Поверхности | витрина (планы на странице бизнеса/мастера), checkout-поверхности, клиентский кабинет «Мои визиты», админ-конфигуратор, клиентский TG-бот (команда баланса) |
| Тесты | `tests/int/memberships/*.spec.ts` (ledger/settlement/webhooks/RBAC), e2e: покупка пакета, подписка (mock-ключи) |

---

## 7. Open Questions / Для этапа `/speckit.plan`

1. Q1–Q3 резолвлены 2026-11-22 (см. Clarifications): волны / RBAC / стакинг.
2. На plan: конфиг идемпотентного ключа grant'а (`invoice.paid` → период подписки), ретеншн consent log, батчинг и мониторинг expiry-крона, конфиг стримов Stripe для white-label (ключи инстанса).
3. Deferred (P2, после L1-сигнала): deferred revenue CSV для бухучёта владельца; ЮKassa-recurring адаптер.

---

## Clarifications

### Session 2026-11-22

- Q: Форма поставки матрицы планов (одна поставка или две волны)? → A: **Две волны, один спек** (Wave 1 пакеты → пилот спроса → Wave 2 Stripe Billing). Owner pre-approved рекомендацию («твои советы и го дальше»).
- Q: Кто управляет планами (RBAC)? → A: **OWNER управляет всеми; PERFORMER создаёт/правит планы только со своими услугами; товарная eligibility — OWNER/OPERATOR-уровень.** Owner pre-approved рекомендацию.
- Q: Семантика стакинга скидок? → A: **Best-of без стакинга**: один discount-источник за settlement (максимальная выгода клиента); визит-покрытие приоритетнее скидки. Owner pre-approved рекомендацию.
- Q: Free trial для Wave 2? → A: **НЕТ в v1** (абьюз-поверхность при 0 клиентов; Stripe trial — задокументированная точка расширения).
- Q: Промокоды как discount-источник? → A: **Вне скоупа v1** (member-discount и промокоды не стакингуются; отдельная спека по L1-сигналу).
- Q: Семейные/групповые членства? → A: **Вне скоупа v1** (одно членство = один клиент).
- Q: Экспорт deferred revenue для бухучёта владельца? → A: **P2, простой CSV** после L1-сигнала.
