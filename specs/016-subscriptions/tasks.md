# Tasks: 016-subscriptions

**Branch**: `specs/016-subscriptions` · **Date**: 2026-11-22 · **Spec**: v1.1 · **Plan**: v1
**Волны**: Wave 1 = Phase 1–5 + T029/T031/T033/T034/T035 (shippable пилот) · Wave 2 = Phase 6–8 + T032 (не стартует до пилота W1, Constitution XIV).

## Phase 1 — Setup (sync barrier)

- [ ] T001 [SETUP] Supply-chain audit: diff `package.json` → 0 новых runtime deps (NFR-1602), `pnpm audit` 0 High/Critical, лицензии MIT/Apache-2.0 only; evidence в `specs/016-subscriptions/qa/rtm-matrix.md` (NFR-1602 row)
- [ ] T002 [SETUP] Fixture builder `tests/helpers/memberships.ts`: фабрики plan/planVersion/membership/ledger-записей + targeted cleanup (канон seed-booking 015, unique ключи)

## Phase 2 — Foundational (sync barrier; блокирует все US)

- [ ] T003 [DB] 5 Payload-коллекций `src/collections/MembershipPlans.ts`, `PlanVersions.ts`, `Memberships.ts`, `CreditLedger.ts`, `ConsentRecords.ts`: `versions:false/drafts:false`, access-control заглушки (FR-1603), Zod-валидация полей в hooks (правила data-model §4.1–4.4)
- [ ] T004 [DB] Expand-миграция `src/migrations/20261122_000003_memberships.ts`: CREATE TABLE ×5 (FK `client_id REFERENCES "users"(id)` — канон F8, коллекции `customers` нет) + `ADD COLUMN IF NOT EXISTS settlement_json jsonb` ×2 (booking_intents, orders) + `UNIQUE(credit_ledger(client_id,source_ref,type))` + `INDEX(client_id,expires_at)` + partial unique активных subscription-членств + self-FK `grant_id` леджера + **enum DDL jobs**: `ALTER TYPE enum_payload_jobs_task_slug/_log ADD VALUE IF NOT EXISTS 'expiry-sweep'/'pre-expiry-notify'/'renewal-reminders'` (фикс F7 antigravity, канон 013) + идемпотентный `down()`; raw-SQL через parameterized queries (канон 002/014, Constitution X)
- [ ] T005 [BE] `src/lib/memberships/creditLedger.ts`: grant/consume/restore/expire с `pg_advisory_xact_lock(hashtext('membership:'||client_id))` + **партионный FIFO**: consume списывает из лота grantId по expiresAt, expire = остаток лота (`grant.amount − Σconsumed − Σexpired`), restore наследует expiresAt гранта с полом `now+7d` (фиксы F2/F3 antigravity) + идемпотентность `(client_id, source_ref, type)` + гранулярный sourceRef + typed inputs/outputs (never `as any`); int-тесты `tests/int/memberships-ledger.int.spec.ts` (adversarial: 2 параллельных consume, лот с частичным расходом не сгорает дважды, мульти-позиционная корзина под одним sourceRef)
- [ ] T006 [BE] `src/lib/memberships/settlement.ts`: PURE `resolveSettlement` + loader ≤2 SQL (NFR-1603); best-of скидка, визит-приоритет, chargeable-остаток, `MEMBERSHIP_CREDIT` снапшот-метка; int-тесты `tests/int/memberships-settlement.int.spec.ts` (Decision Table: покрытие full/partial/none × скидка present/absent × eligibility in/out)

## Phase 3 — US1: Конструктор планов (P0) [Story: US1]

**Story goal**: мастер/владелец конфигурирует планы с версионностью и RBAC. **Independent test**: создать visits+package и discount+subscription, получить отказ на discount+package, убедиться что правка = новая версия.

- [ ] T007 [BE] [US1] `src/lib/memberships/planService.ts`: CRUD + write-once версионирование (правка = INSERT новой PlanVersion) + валидация конфига (`422 DISCOUNT_PACKAGE_INVALID`, `minTermMonths≥1` для discount, `discountAppliesFromPeriod≥1`, капы `MAX_PLANS_PER_INSTANCE=50`/`MAX_ACTIVE_PLANS_PER_CLIENT=10`) with typed inputs/outputs
- [ ] T008 [BE] [US1] RBAC в collections access control: OWNER — все планы; PERFORMER — `ownerRole=performer AND performerId=self AND eligibility ⊆ свои services` иначе `403 PLAN_SCOPE_FORBIDDEN`; OPERATOR — deny; Zod-схемы для admin/local API
- [ ] T009 [FE] [US1] Админ-конфигуратор: conditional fields (kind/grantSource/правила) в `src/admin/` + custom components для матрицы; i18n ru/en словари фичи
- [ ] T010 [BE] [US1] Int-тесты `tests/int/memberships-plans-rbac.int.spec.ts`: иммутабельность версий, veto-клетка, RBAC-матрица (roles × операций), капы, `PLAN_VERSION_SUPERSEDED`

## Phase 4 — US2: Пакеты (P0, Wave 1) [Story: US2]

**Story goal**: клиент покупает пакет и видит баланс. **Independent test**: купить пакет (2 визита) → balance=2; гость получает 401.

- [ ] T011 [BE] [US2] `src/app/api/memberships/plans/route.ts`: GET публичный список активных планов (locale, performerId-фильтр, cap 50) с Zod validation and structured error handling
- [ ] T012 [BE] [US2] `src/app/api/memberships/purchase/route.ts`: package → order канон 001 (PaymentIntent обычный чек, plan_version_id в метаданных заказа) + **диспетчер пакетной ветки в `webhookHandlers.ts`/`applyGatewayEvent`** (фикс F1 antigravity: заказ без slot_reservation + с plan_version_id → membership + grant, sourceRef `order:<id>:<posIndex>`; BEFORE записи UNMATCHED) ; auth client required; rate-limit канон 007
- [ ] T013 [FE] [US2] Витрина планов на странице бизнеса/мастера + кабинет «Мои визиты» (баланс, next expiry, история леджера 50 записей) в `src/app/[locale]/memberships/` + **zero-amount checkout-путь** (фикс F6 antigravity): `CheckoutPage.tsx` кнопка «Оформить за счёт пакета» при полном покрытии (мимо `initiatePayment`), `ConfirmOrder.tsx` подтверждение по `orderId+accessToken` без `payment_intent` в searchParams; i18n ru/en
- [ ] T014 [BE] [US2] Int-тесты: purchase→grant→balance; гость 401; `PLAN_INACTIVE`/`PLAN_VERSION_SUPERSEDED`; второй пакет того же плана = второй независимый grant

## Phase 5 — US3: Settlement-интеграции (P0, Wave 1) [Story: US3]

**Story goal**: смешанные корзины booking 014 и shop 001 считаются через единый settlement. **Independent test**: бронь [A покрыт, B нет] → PaymentIntent на B, consume A; полный покрытие → amount=0 без PaymentIntent.

- [ ] T015 [BE] [US3] Settlement-хук в `src/lib/booking/bookingService.ts`: **резолв clientId lookup `users` по верифицированному `customerEmail`** (фикс F9 antigravity; гость → чистый chargeable), chargeable-подмножество ДО расчёта PaymentIntent, `orders.amount` канон 003/012/014, **consume-резервирование при создании брони (HELD)** (фикс F5: иначе 5 параллельных холдов на один баланс), снапшот `settlement_json`
- [ ] T016 [BE] [US3] Restore на КАЖДОЙ точке освобождения слота (фикс F5 antigravity, полный список): `holdSweep.ts` (15-мин холд), `payment_intent.payment_failed` (applyGatewayEvent), `releaseAfterPaymentInitFailure`, `STAFF_REJECT` (requiresApproval), `cancelBookingByClientChat` (TG-бот), отмена клиента до cutoff (канон 014); + no-show сжигает визит по `noShowBurnsVisit` (позиция покрытая визитом не наказывается депозитом)
- [ ] T017 [BE] [US3] Shop checkout settlement-хук (orders 001): частичное/полное покрытие, amount=0 при полном (инвентарь декремент канон), refund → restore по `refundRestoresCredit`
- [ ] T018 [BE] [US3] Int-тесты `tests/int/memberships-settlement.int.spec.ts` (dopолнение): mixed booking+shop, full coverage amount=0 без PaymentIntent, adversarial double-spend race, golden-path parity 014 (однопозиционная бронь без членств побитово идентична)

## Phase 6 — US4: Подписки Stripe Billing (P0, Wave 2) [Story: US4]

**Story goal**: рекуррентные членства с грантом строго на `invoice.paid`. **Independent test**: checkout → `checkout.session.completed` → active; `invoice.paid` → grant; replay события не даёт второго grant.

- [ ] T019 [BE] [US4] `src/lib/memberships/subscriptionService.ts`: Price-синк per PlanVersion (D7), Checkout session `mode=subscription` через `stripeGateway.ts` delta, ConsentRecord запись, обработка 23h incomplete/`incomplete_expired` (typed contract)
- [ ] T020 [BE] [US4] Расширение `src/lib/payments/webhookHandlers.ts` на события W2 (contracts §3): rawBody signature verify + **InboxEvent dedup по `event.id` (`evt_xxx`), НЕ object id** (фикс F4 antigravity: `sub_123` один на lifecycle-цепочку и глотал события через ON CONFLICT) + гранты **только** на `invoice.paid` + статус-зеркало Membership; `customer.subscription.created` и `.updated` — раздельные обработчики (фикс F11)
- [ ] T021 [FE] [US4] Subscribe-поверхность: disclosure-блок условий ДО оплаты, обработка `incomplete_expired` (рестарт), карточка статуса членства в кабинете; i18n ru/en
- [ ] T022 [BE] [US4] Int-тесты с mock-Stripe harness `tests/int/memberships-webhooks.int.spec.ts`: lifecycle State Transition (incomplete→active→past_due→unpaid/canceled), replay/out-of-order events, ACH delayed (active до оплаты → гранта нет до `invoice.paid`)

## Phase 7 — US5: Скидка-членство (P1, Wave 2) [Story: US5]

**Story goal**: best-of скидка на брони и заказы, отмена всегда доступна. **Independent test**: −20% членство: бронь 100 → 80; два discount-членства → применяется ровно одно; cancel в периоде 1 доступна.

- [ ] T023 [BE] [US5] Discount-применение в settlement resolver: best-of из активных discount-членств (статус строго `active`), `discountAppliesFromPeriod` (период 1 без скидки при default 2), eligibility-фильтр
- [ ] T024 [BE] [US5] `src/app/api/memberships/[id]/pause|resume|cancel/route.ts`: `cancelAtPeriodEnd` семантика (привилегии до конца оплаченного периода), pause маппинг `pause_collection` (D8) если `pauseAllowed`, notice ≤60d валидация, Zod + ownership
- [ ] T025 [BE] [US5] Int-тесты: best-of при нескольких членствах, период-1 без скидки, self-serve cancel доступна при minTerm (дисклеймер), привилегии до effectiveEnd

## Phase 8 — US6: Lifecycle-механика (P1, Wave 2) [Story: US6]

**Story goal**: сгорание/перенос/пауза/напоминания без ручной бухгалтерии. **Independent test**: визит старше expiryDays сгорает кроном; пауза останавливает гранты; reminder уходит раз.

- [ ] T026 [BE] [US6] Expiry cron (Payload jobs, батчи ≤500, slugs зарегистрированы в `payload.config.ts` + enum DDL из T004): `expire`-записи по **остатку лота** (фикс F3, `grant.amount − Σconsumed − Σexpired`, sourceRef `cron:expiry:<runId>:<clientId>:<grantId>`) по `expiresAt` (UTC) + pre-expiry notify за 7 дней через durable outbox (004)
- [ ] T027 [BE] [US6] Renewal reminders (7 дней до `currentPeriodEnd`) + dunning-уведомления на `invoice.payment_failed` (email + TG outbox канон)
- [ ] T028 [BE] [US6] Int-тесты: BVA expiry (expiresAt ±1s), пауза останавливает гранты и возобновление = новый период, reminder/fire-once идемпотентность

## Phase 9 — US7: Компатибилити, безопасность, гейт Wave 2 (P0) [Story: US7]

**Story goal**: регресс-каноны зелёные, security-поверхность закрыта, W2-гейт документирован. **Independent test**: ≥232 существующих int зелёных; tampered webhook отклонён; W2-чеклист заполнен.

- [ ] T029 [E2E] [US7] `tests/e2e/memberships.e2e.spec.ts`: W1-петля (купил пакет → записался с визитом → баланс) на `E2E_GATEWAY=fake` (канон 015), seed через `tests/helpers/seed-booking.ts`
- [ ] T030 [SEC] [US7] Security negative suite (int): tampered/replayed webhook signatures, IDOR `memberships/me`, RBAC-эскалация PERFORMER→чужие планы, rate-limit enforcement на purchase/cancel
- [ ] T031 [BE] [US7] GDPR purge каскад (013 канон: anonymize memberships, hard-delete леджера) + каскад ухода PERFORMER: его eligibility-планы → inactive, уведомления активных членств через outbox, визиты живут по expiresAt (фикс E1, TC-016-038) + regression run: 007 trust gate / 013 aiTriage / 004 outbox suites зелёные без правок
- [ ] T032 [OPS] [US7] Wave 2 go/no-go checklist `specs/016-subscriptions/qa/wave2-gate.md`: **Go-порог (фикс C1): ≥1 живой мастер инстанса с ≥5 проданными пакетами И ≥2 повторными визитами по пакетам за 2 недели пилота**; ниже порога W2 в backlog до L1-сигнала (Constitution XIV; Signal ≠ diagnosis)

## Phase 10 — Polish (sync barrier)

- [ ] T033 [PERF] Settlement perf smoke: query-count assert (≤2 доп. SQL) + p95 накладных ≤20 ms в int harness (NFR-1603 evidence)
- [ ] T034 [DOC] Error-shapes снапшот update (новые коды contracts §5) + README feature section + quickstart sync
- [ ] T035 [FE] i18n audit ru/en: ноль хардкод-строк в новых поверхностях (NFR-1607)

## Dependency Graph

```
T003 → T004
T002 → T005, T006
T004 → T005, T006
T004 → T007
T007 → T008
T008 → T009
T007 + T008 → T010
T007 → T011
T005 + T011 + T008 → T012
T011 + T012 → T013
T012 → T014
T005 + T006 → T015
T015 → T016
T005 + T006 → T017
T015 + T016 + T017 → T018
T004 + T008 → T019
T012 + T019 + T005 → T020
T019 → T021
T019 + T020 → T022
T006 + T020 → T023
T019 + T008 → T024
T023 + T024 → T025
T005 + T004 → T026
T020 → T027
T026 + T027 → T028
T013 + T017 → T029
T012 + T020 + T024 → T030
T017 + T020 → T031
T029 + T031 → T032
T029 + T006 → T033
T012 + T020 → T034
T013 + T021 → T035
```

**Graph self-validation**: ✅ все ID существуют; циклов нет; fan-out через `,`, fan-in через `+`; chained arrows на одной линии нет.

## Parallel Lanes

| Lane | Agent | Задачи (последовательность в lane) | Старт |
| :--- | :--- | :--- | :--- |
| L1 | BE-core | T005 → T006 → T007 → T008 → T012 → T015 → T016 → T017 | после T004 |
| L2 | FE | T009 → T013 → T021 → T035 | после T008 |
| L3 | BE-sub (W2) | T019 → T020 → T023 → T024 → T025 → T026 → T027 → T028 | после T005+T008 (W2 гейт: T032) |
| L4 | Cross | T029 (E2E) → T030 (SEC) → T031 (BE) → T032 (OPS) | после L1 core |
| L5 | Polish | T033 (PERF) ∥ T034 (DOC) ∥ T035 (FE) | после соответствующих dep |

## Agent Summary

| Agent | Задач | Start condition |
| :--- | :---: | :--- |
| [SETUP] | 2 | сразу |
| [DB] | 2 | сразу (T003→T004) |
| [BE] | 22 | после T004 |
| [FE] | 4 | после T008 |
| [E2E] | 1 | после T013+T017 |
| [SEC] | 1 | после T012+T020+T024 |
| [OPS] | 1 | после T029+T031 |
| [PERF] | 1 | после T006 |
| [DOC] | 1 | после T012+T020 |

## Agent Dispatch Plan

| Agent | Command / skills | Input context | Task IDs | Target files |
| :--- | :--- | :--- | :--- | :--- |
| [SETUP] | orchestrator; skills: architecture, clean-code | plan.md (NFR-1602), contracts §5 | T001, T002 | `package.json` diff, `tests/helpers/memberships.ts` |
| [DB] | database-architect; skills: database-design, clean-code | data-model.md, plan.md (X) | T003, T004 | `src/collections/*.ts`, `src/migrations/20261122_000003_memberships.ts` |
| [BE] | backend-specialist; skills: api-patterns, nodejs-best-practices, typescript-expert, clean-code | plan.md, data-model.md, contracts, research D1–D10 | T005–T008, T010–T012, T014–T017, T019–T020, T022–T028, T031 | `src/lib/memberships/*`, `src/app/api/memberships/*`, `webhookHandlers.ts`, `bookingService.ts` |
| [FE] | frontend-specialist; skills: react-patterns, nextjs-best-practices, i18n-localization | contracts §1, quickstart | T009, T013, T021, T035 | `src/admin/*`, `src/app/[locale]/memberships/*`, `src/i18n/*` |
| [E2E] | test-engineer; skills: testing-patterns, webapp-testing | quickstart, 015 canon | T029 | `tests/e2e/memberships.e2e.spec.ts` |
| [SEC] | security-auditor; skills: vulnerability-scanner, ai-engineering-hygiene | plan STRIDE, contracts §5 | T030 | int security suite |
| [OPS] | devops-engineer; skills: deployment-procedures | plan Observability, XIV | T032 | `qa/wave2-gate.md` |
| [PERF] | performance-optimizer; skills: performance-profiling | NFR-1603 | T033 | int perf harness |
| [DOC] | documentation-writer; skills: documentation-templates | contracts, quickstart | T034 | error-shapes, README |

**Shared files**: `package.json` — только T001 (SETUP, до форка lanes); `bookingService.ts` — только BE (T015→T016 последовательны в L1); конфликтов нет.

## Critical Path

T003 → T004 → T007 → T008 → T012 → T015 → T016 → T018 → T031 → T032 (10 задач, каждая ≤30 мин оценки — см. Micro-Decomposition)

## Implementation Strategy

- **MVP** = Wave 1 (T001–T018 + T029/T031/T033): пакеты на услугах и товарах, пилот-готово.
- **Инкрементальность**: каждая фаза = зелёный int-прогон (TDD-Lite: тест до/сразу после реализации); Wave 2 фазы не стартуют до T032 evidence (Constitution XIV).
- **Параллель**: L1/L2 после T004+T008; W2 lane (L3) активируется решением владельца.
- **Проверка соответствия стандартам**: все BE-задачи с Zod/typed contracts; DB — parameterized SQL; никаких `as any`/`console.log`/`dangerouslySetInnerHTML` (Coding Standards).
