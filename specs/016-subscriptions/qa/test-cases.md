# Test Cases: 016-subscriptions

**ISO/IEC/IEEE 29119-4 techniques**: BVA, EP, Decision Table (DT), State Transition (ST), Error Guessing (EG) + Exploratory Charters (EC) для Risk ≥ 20. Уровни: Sanity / Smoke / Regression / Negative / Perf.

## 1. Schema & миграция (FR-1601, NFR-1604)

- **TC-016-001** [Sanity, EP]: создание плана каждой легальной клетки матрицы (visits+package, visits+subscription, discount+subscription) → записи в 5 коллекциях корректны. **Expected**: текущая версия = указатель, снапшот полный.
- **TC-016-002** [Migration smoke, BVA]: `up()` идемпотентен (двойной прогон exit 0), `down()` дропает ровно 5 таблиц + 2 колонки + индексы, повторный `up()` восстанавливает.

## 2. Конфигуратор и RBAC (FR-1602, FR-1603)

- **TC-016-003** [Negative, DT]: конфигурация `discount+package` → `422 DISCOUNT_PACKAGE_INVALID`; `discount` без `discountPercent` XOR `discountFixedMinor` → 422; `noticePeriodDays=61` → 422 (BVA граница 60/61).
- **TC-016-004** [Smoke, RBAC matrix]: OWNER создаёт/правит все планы ✅; OPERATOR — deny ✅.
- **TC-016-005** [Negative, RBAC]: PERFORMER создаёт план с eligibility ⊆ свои services → 201; с чужой услугой → `403 PLAN_SCOPE_FORBIDDEN`; с товаром → 403.
- **TC-016-006** [Regression]: правка активного плана → новая PlanVersion, старые членства читают старую версию; повторное сохранение без изменений НЕ создаёт версию (BVA idempotency).

## 3. Покупка пакета (FR-1604)

- **TC-016-007** [Smoke]: аутентифицированный клиент покупает visits+package → order канон 001, после `payment_intent.succeeded` → ledger `grant` (sourceRef `order:<id>`), balance = N.
- **TC-016-008** [Negative]: гость POST purchase → 401; неактивный план → `409 PLAN_INACTIVE`; superseded versionId → `409 PLAN_VERSION_SUPERSEDED`; 11-й активный план клиента → 422 (кап, BVA 10/11).

## 4. CreditLedger (FR-1605, Risk 20 — полный набор)

- **DT-1 (Decision Table: операция × состояние баланса)**: правила grant/consume/restore/expire × {достаточно визитов, недостаточно, баланс 0, expired-записи в FIFO}: consume всегда успешен или уходит в chargeable (fallback), отрицательный баланс невозможен; `UNIQUE(sourceRef,type)` дубликат → no-op.
- **TC-016-009** [Smoke]: grant → consume → restore → balance корректен на каждом шаге; consume списывает FIFO (ближайший expiresAt первым).
- **TC-016-010** [Concurrency, adversarial]: два параллельных consume на одном клиенте (2 позиции, баланс 1) → ровно один consume успешен, второй item уходит в chargeable; advisory lock сериализует.
- **TC-016-011** [Negative]: прямой UPDATE credit_ledger через access-слой → отказ (append-only); `amount` со знаком противоречащим типу → 422.
- **TC-016-012** [EG]: повторная доставка того же sourceRef (webhook retry симуляция) → дубликат grant отсутствует.

## 5. Settlement engine (FR-1606, Risk 20 — полный набор)

- **DT-2 (Decision Table: покрытие × скидка × eligibility)**: {полное покрытие, частичное, отсутствие} × {скидка active, past_due, отсутствует} × {позиция в eligibility, вне} → 12 комбинаций: expected coveredByCredit/discounted/chargeable/appliedDiscount (best-of: ровно один discount-источник, максимум выгоды клиента).
- **TC-016-013** [Smoke]: mixed корзина [A покрыт, B нет] → PaymentIntent только на B, ledger consume A, `settlement_json` снапшот в intent.
- **TC-016-014** [Smoke]: полное покрытие → `orders.amount=0`, PaymentIntent не создаётся, `MEMBERSHIP_CREDIT` в снапшоте (NONE-канон AG-F2).
- **TC-016-015** [Exploratory Charter EC-2]: 30 мин на комбинаторику eligibility: пересечение услуг двух планов у одного клиента, товар+услуга в одной корзине, скидка на остаток после визит-покрытия; дефекты фиксируются по шаблону finding.
- **TC-016-016** [ST-2 State Transition]: lifecycle решения settlement при переходах интента (hold→BOOKED→cancel): **consume резервируется на HELD** (фикс F5 antigravity), restore на КАЖДОЙ точке освобождения (holdSweep, payment_failed, releaseAfterPaymentInitFailure, STAFF_REJECT, TG-отмена, cancel до cutoff), никакого consume при 409 гонке слота; restore наследует expiresAt гранта с полом now+7d.

## 6. Booking-интеграция (FR-1607, Risk 15)

- **TC-016-017** [Smoke]: бронь с покрытой+непокрытой позициями в DEPOSIT режиме: PaymentIntent = Σ deposit непокрытых; однородность chargeable-подмножества сохранена (014 канон).
- **TC-016-018** [Negative]: попытка смешать непокрытые позиции разных paymentMode → `422 MIXED_PAYMENT_MODES` (канон 014 не расширяется).
- **TC-016-019** [BVA]: cancel ровно на cutoff-границе → restore не применяется (канон 014 cutoff); за минуту до → restore применён с expiresAt = GREATEST(исходный грант, now+7d) (фикс F3).
- **TC-016-020** [Smoke]: no-show брони с `noShowBurnsVisit=true`: визит сгорает (ledger consume с reason no-show), депозит-канон на chargeable позиции не дублируется.

## 7. Shop-интеграция (FR-1608)

- **TC-016-021** [Smoke]: заказ [товар из пакета, товар вне] → charge второго; инвентарь декремент канон 001.
- **TC-016-022** [Smoke]: refund заказа с покрытыми визитами → `restore` по `refundRestoresCredit=true`; =false → визиты не возвращаются (ledger без записи).

## 8. Баланс клиента (FR-1609)

- **TC-016-023** [Sanity]: `GET /api/memberships/me` → только свои членства/леджер; чужой id недоступен (IDOR-гейт T030).

## 9. Expiry (FR-1610)

- **TC-016-024** [BVA]: визит с `expiresAt = now-1s` → expire кроном; `= now+1s` → жив; consume просроченного невозможен.
- **TC-016-025** [Smoke]: pre-expiry notify за 7 дней уходит один раз (идемпотент), через outbox 004; батч 500 → корректный проход.

## 10. Подписки (FR-1611, FR-1612 Risk 20, FR-1613, FR-1614)

- **TC-016-026** [ST-3, Smoke]: checkout subscription → `checkout.session.completed` → membership active + ConsentRecord записан; неоплата 23h → `incomplete_expired`, рестарт создаёт новую сессию (L2 канон).
- **TC-016-027** [Smoke]: правка цены плана → новый Stripe Price (D7), старые подписки доезжают на старом Price.
- **DT-3 (Decision Table: webhook × состояние membership)**: 7 событий × {active, past_due, paused, canceled} → ожидаемые переходы/нет-опы; grant ТОЛЬКО на `invoice.paid` (kind=visits); скидка только при `active`.
- **TC-016-028** [Smoke]: `invoice.paid` → grant (sourceRef `stripe:in_<id>`, expiresAt = конец периода).
- **TC-016-029** [Negative, replay]: повтор `invoice.paid` → второй grant отсутствует; out-of-order `updated` перед `completed` → состояние консистентно.
- **TC-016-030** [Security]: tampered signature → 400; отсутствующая подпись → 400; логи без токенов (grep-аудит).
- **TC-016-031** [ST]: `invoice.payment_failed` → past_due → скидка НЕ применяется к новой брони (визиты прошлых периодов живут по expiresAt) → recovery `invoice.paid` → active.
- **TC-016-032** [EG]: ACH delayed confirmation симуляция: subscription `active` при неоплаченном инвойсе → гранта нет до `invoice.paid` (L2-канон D3).
- **TC-016-033** [DT-2 рет]: два discount-членства → best-of (max выгода), второе не расходуется; `discountAppliesFromPeriod=2` → период 1 без скидки (BVA 1/2).
- **TC-016-034** [Smoke]: скидка на mixed корзину: применяется к chargeable-остатку, НЕ к покрытым визитами позициям.
- **TC-016-035** [ST]: pause → инвойсы/гранты остановлены; resume → новый период; pause при `pauseAllowed=false` → `422 PAUSE_NOT_ALLOWED`.
- **TC-016-036** [Negative, legal]: self-serve cancel при minTerm 3 мес → доступна ВСЕГДА (cancelAtPeriodEnd); notice 30d → привилегии до effectiveEnd.
- **TC-016-037** [Sanity]: renewal reminder за 7 дней до `currentPeriodEnd` → один раз, через outbox.

## 11. Компатибилити и perf (FR-1616, NFR-1603/1605/1609)

- **TC-016-038** [Regression]: GDPR purge → memberships anonymized, леджер удалён; уход PERFORMER → его планы inactive, активные членства уведомлены (outbox), визиты живут по expiresAt (фикс E1); 007/013/004 suites зелёные без правок.
- **TC-016-039** [Perf]: settlement в чек-пути: query-count assert ≤2 доп. SQL; p95 накладных ≤20 ms (харнесс T033).
- **TC-016-040** [Negative]: невалидная конфигурация плана в settlement → `422 SETTLEMENT_INVALID` ДО создания PaymentIntent/строк (fail-closed).
- **TC-016-041/042** [Security]: см. TC-016-030 + IDOR/rate-limit suite T030.
- **TC-016-043** [Golden-path regression]: однопозиционная бронь без членств побитово идентична до-фичевому поведению (014 parity), `assertProviderAmountMatch` без правок.
- **TC-016-044** [Compliance, UAT-3]: disclosure до оплаты, consent timestamp, cancel parity, reminder ≥7d, notice ≤60d — чеклист NFR-1610.

## Exploratory Charters (Risk ≥ 20, Constitution XII.4)

- **EC-1 (FR-1605, 30 мин)**: «Убить баланс». Миссия: найти любой путь к отрицательному балансу/двойному списанию через параллельные сессии, ретраи вебхуков, cancel/restore комбинации. Риски: lock-обход через ORM-слои, race restore-vs-consume.
- **EC-2 (FR-1606, 30 мин)**: «Сломать расчёт». Миссия: комбинаторика eligibility (услуги×товары×2 плана×скидка), поиск позиций с двойной выгодой (визит+скидка на одну позицию) — инвариант: позиция либо covered, либо discounted, либо chargeable.
- **EC-3 (FR-1612, 30 мин)**: «Обмануть биллинг». Миссия: бесплатные гранты (статусы без оплаты), пропущенные переходы (unpaid→active без оплаты), дубли грантов через переименование sourceRef.

## UAT-сценарии → [uat-scenarios.md](./uat-scenarios.md): UAT-1 мастер-конфигурация, UAT-2 клиент-пакет+бронь (EC-1/EC-2 evidence), UAT-3 подписка lifecycle (EC-3, NFR-1610), UAT-4 no-show/возвраты.
