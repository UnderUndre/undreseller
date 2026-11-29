# SpecKit Code Review Report (whole-repo audit)

**Reviewer**: `copilot` (4 параллельных потока по доменам + глубокая ручная ground-truth верификация всех критических путей)  
**Reviewed at**: `2026-11-26T10:35:00+04:00`  
**Mode**: `Whole repo` (`HEAD 814a55b`, `main`; расширенный режим — весь `src/` (364 файла), `tests/` (38 файлов), миграции, конфиги, infra)  
**Specialist Lenses Applied** (`UndeRoute/.claude/commands/`): `speckit.code-review` (6-pass pipeline, confidence ≥ 80), `speckit.database-architect`, `speckit.security-auditor`, `speckit.backend-specialist`, `speckit.devops-engineer`, `speckit.frontend-specialist`, `speckit.performance-optimizer`, `speckit.seo-specialist`, `speckit.test-engineer`  
**Inspected Files**: ~180 (все доменные сервисы, все API-роуты, все коллекции, все миграции, все джобы, конфиги, ключевые UI/i18n/test файлы)  
**Baseline Tool Checks**:
- `tsc --noEmit` (прямой вызов): **PASS (exit 0)**
- `eslint .` (прямой вызов): **0 errors, 276 warnings** (в основном `@typescript-eslint/no-explicit-any` и `no-unused-vars`)
- `pnpm validate` / `pnpm lint`: **FAIL (exit 1)** из-за `[ERR_PNPM_IGNORED_BUILDS]` (`@parcel/watcher@2.6.0`, `@swc/core@1.16.22` не одобрены в pnpm 11)
- `pnpm audit --audit-level=high`: **0 High/Critical, 13 moderate**

**Pass Status**: `BLOCKER: 6 | CRITICAL: 12 | WARNING: 7 | SUGGESTION: 0`

---

## 1. 🚨 Critical Findings ([BLOCKER] / [CRITICAL])

### [F-01] [BLOCKER] (Confidence: 99/100) Миграция 016 не создаёт таблицы коллекций — свежий деплой падает с `42P01`

- **Specialist:** `database-architect` · **Pass:** 1 & 5 (Constitution Principle X)
- **Location:** `src/migrations/20261122_000003_memberships.ts:16-35`, `src/collections/{MembershipPlans,PlanVersions,Memberships,CreditLedger,ConsentRecords}.ts`
- **Failure Scenario:** В `payload.config.ts` зарегистрированы 5 новых коллекций (`membership_plans`, `plan_versions`, `memberships`, `credit_ledger`, `consent_records`), но ни одна миграция в `src/migrations/` не содержит `CREATE TABLE` для них, их enum-типов, FK и rel-таблиц (`plan_versions_rels`). При этом `20261122_000003_memberships.ts:19-26` сразу выполняет `CREATE UNIQUE INDEX ... ON "credit_ledger"` и `ON "memberships"`. На чистой БД `payload migrate` гарантированно падает с PostgreSQL `42P01: relation "credit_ledger" does not exist`. Схема живёт только за счёт dev-push.
- **Proposed Fix:** Добавить Expand-only миграцию (до индексной или объединённой с `IF NOT EXISTS`), создающую все 5 таблиц 016, их enum-типы, FK, rel-таблицы и `down()`; закрепить fresh-migrate smoke-гейт в тестах/CI.

---

### [F-02] [BLOCKER] (Confidence: 99/100) Отсутствует колонка `slot_reservations.settlement_json` — падение `FULL_PREPAYMENT` броней и всех restore-путей

- **Specialist:** `database-architect` / `backend-specialist` · **Pass:** 1
- **Location:** `src/lib/memberships/bookingIntegration.ts:57-59, 80-81, 99`, `src/collections/SlotReservations.ts`, `src/migrations/20261122_000003_memberships.ts:16-18`
- **Failure Scenario:** `20261122_000003_memberships.ts` добавляет `settlement_json` только в `booking_intents` и `orders`, а в `SlotReservations.ts` поля `settlementJson` нет вовсе. При этом `settleBookingItems` (вызываемый из `createBooking` для зарегистрированного клиента на `FULL_PREPAYMENT`) выполняет `UPDATE slot_reservations SET settlement_json = ...`, а `restoreBookingCredits` (вызываемый на всех 5 точках освобождения слота) выполняет `SELECT settlement_json FROM slot_reservations`. На любой БД с миграциями это гарантированный PostgreSQL `42703: column "settlement_json" of relation "slot_reservations" does not exist`.
- **Proposed Fix:** Добавить `settlementJson` (`type: 'json'`, field-level write `() => false`) в `SlotReservations.ts`, добавить `ALTER TABLE "slot_reservations" ADD COLUMN IF NOT EXISTS "settlement_json" jsonb` в Expand-миграцию и перегенерировать `src/payload-types.ts`.

---

### [F-03] [BLOCKER] (Confidence: 99/100) Несовпадение колонки `grant_ref_id` vs `grant_id` в `credit_ledger` — все операции леджера падают с `42703`

- **Specialist:** `database-architect` / `backend-specialist` · **Pass:** 1
- **Location:** `src/collections/CreditLedger.ts:34`, `src/payload-types.ts` (`grantRef`), `src/lib/memberships/creditLedger.ts:74-77, 101, 148, 189, 233`, `src/jobs/expirySweep.ts:31`
- **Failure Scenario:** В `CreditLedger.ts:34` relationship-поле названо `grantRef`, для которого `@payloadcms/db-postgres` создаёт колонку `grant_ref_id`. Весь raw SQL в `creditLedger.ts` (`lotBalanceSql`, `grantCredits`, `consumeCredits`, `restoreCredits`, `expiredLotRemainders`) и `expirySweep.ts` обращается к колонке `grant_id`. Любой вызов леджера или `expiry-sweep` падает с `42703: column "grant_id" does not exist`.
- **Proposed Fix:** Синхронизировать имя поля и колонки: либо переименовать поле коллекции в `grant` (Payload → `grant_id`) / явно задать `dbName: 'grant_id'` на поле + зафиксировать в миграции, либо перевести все raw SQL-запросы на `grant_ref_id`. Зафиксировать тестом против реальной мигрированной БД.

---

### [F-04] [BLOCKER] (Confidence: 99/100) Исходящий Telegram-пейджер полностью неработоспособен: `t.action_type` vs `row.actionType`

- **Specialist:** `backend-specialist` · **Pass:** 3 & 6
- **Location:** `src/lib/telegram/outbox.ts:65, 86-90, 147-155`, `tests/int/telegram-outbox.int.spec.ts:10-12`
- **Failure Scenario:** `claimBatch` выполняет `RETURNING t.id, t.bot, t.action_type, ...` без алиаса `AS "actionType"`, поэтому `pg` возвращает поле `row.action_type`. В `dispatchBatch:147-155` код проверяет `if (row.actionType === 'sendMessage')` и `else if (row.actionType === 'editMessageText')` — оба условия всегда `false` (`undefined`), и **каждое** сообщение (карточки броней 004/014, AI-триаж 013, уведомления об отменах) уходит в ветку `else` → `bot.api.editMessageReplyMarkup(row.to_chat_id, undefined, markup)` и падает до `dead`. Баг был скрыт тем, что `telegram-outbox.int.spec.ts` тестирует только ветку без токена (`getBot() === null`).
- **Proposed Fix:**

```diff
- RETURNING t.id, t.bot, t.action_type, t.to_chat_id, t.text, t.message_id,
+ RETURNING t.id, t.bot, t.action_type AS "actionType", t.to_chat_id, t.text, t.message_id,
```

Добавить integration-тест `dispatchBatch` с инъекцией mock `BotLike`, проверяющий вызовы `sendMessage`, `editMessageText` и `editMessageReplyMarkup`.

---

### [F-05] [BLOCKER] (Confidence: 99/100) Коллизия дедупликации Stripe-вебхуков: `charge.refunded` и повторный `succeeded` молча дропаются; риск double-grant пакетов

- **Specialist:** `backend-specialist` / `security-auditor` · **Pass:** 2 & 3
- **Location:** `src/lib/payments/webhookHandlers.ts:27-75`, `src/lib/booking/bookingService.ts:749-755`, `src/lib/memberships/packageFulfillment.ts:57-64`, `src/lib/payments/stripeGateway.ts:86-103`
- **Failure Scenario:**
  1. `applyGatewayEvent` вставляет в `inbox_events (provider, provider_ref)` значение `input.providerRef` = `payment_intent.id` (`pi_...`), а не `event.id` (`evt_...`). После успешной обработки `payment_intent.succeeded` для `pi_123` последующий вебхук `charge.refunded` передаёт тот же `providerRef = 'pi_123'` → `ON CONFLICT DO NOTHING` возвращает 0 строк → `charge.refunded` **всегда** игнорируется как дубликат.
  2. Если первая попытка оплаты по `pi_123` вернула `payment_intent.payment_failed`, а повторная попытка клиента прошла успешно (`payment_intent.succeeded` с тем же `pi_123`), успешный платёж **молча дропается как дубликат** — деньги списаны, бронь остаётся `RELEASED`.
  3. Для покупки пакета (016) оба хендлера `payment_intent.succeeded` (`pi_...`) и `checkout.session.completed` (`cs_...`) вызывают `fulfillPackagePurchase` с разными `providerRef` (`pi_...:pkg` vs `cs_...:pkg`). Если метаданные попадут в оба объекта (например, через `payment_intent_data.metadata`), клиент получит **×2 визитов** за один платёж.
- **Proposed Fix:** Дедуплицировать вебхуки в `inbox_events` строго по `event.id` (`evt_...`), передавая `paymentIntentId` отдельным полем для поиска заказа. Для `fulfillPackagePurchase` использовать единый канонический ключ (например `payment_intent` ID в `source_ref: order:<pi_id>` + `event.id` в `inbox_events`) и обрабатывать только один канонический тип события для Checkout-пакетов.

---

### [F-06] [BLOCKER] (Confidence: 98/100) `restoreBookingCredits` + `restoreCredits` полностью сломаны — клиент навсегда теряет визиты при отмене/релизе

- **Specialist:** `backend-specialist` / `database-architect` · **Pass:** 3
- **Location:** `src/lib/memberships/bookingIntegration.ts:79, 106-114`, `src/lib/memberships/settlement.ts:27-33`, `src/lib/memberships/creditLedger.ts:74-77, 189-194`
- **Failure Scenario:** Двойной дефект делает возврат визитов математически невозможным:
  1. `settleBookingItems` сохраняет `SettlementDecision` в `settlement_json`, где **нет** поля `clientId` на верхнем уровне; `restoreBookingCredits:108` читает `snapshot.clientId` → `undefined` → падение NOT NULL / отказ восстановления (тихо проглатывается `try/catch` во всех 5 точках релиза).
  2. `restoreCredits:189` вставляет строку `'restore'` с `grant_id = NULL`, тогда как `lotBalanceSql:74-77` суммирует `restore` только в CTE `draw` с фильтром `WHERE l.grant_id IS NOT NULL`. Восстановленные визиты никогда не попадают обратно в `availableBalance` и не могут быть потрачены.
- **Proposed Fix:** Сохранять `clientId` в `SettlementSnapshot` (и/или брать из `covered.lots` / `ledgerOps`). В `restoreCredits` принимать `grantId` и восстанавливать по каждому исходному лоту `covered.lots[]` (сохраняя `grant_id` и учитывая правило floor `now + 7d` для истёкших исходных лотов — например, через новый мини-грант или учёт live-restore в `lotBalanceSql`).

---

### [F-07] [CRITICAL] (Confidence: 98/100) `settleBookingItems` не передаёт `trx` в `consumeCredits` — потеря визитов при откате брони

- **Specialist:** `backend-specialist` · **Pass:** 3
- **Location:** `src/lib/memberships/bookingIntegration.ts:62-66`, `src/lib/memberships/settlement.ts:107-140`
- **Failure Scenario:** `settleBookingItems(..., trx)` вызывает `resolveSettlement` без передачи `trx`, а `resolveSettlement` вызывает `consumeCredits` без `trx` — в отдельной транзакции! Если основная транзакция брони откатывается (например, срабатывает GiST `23P01` или ошибка после `settleBookingItems`), списание кредитов уже закоммичено отдельно → визиты клиента сожжены без созданной брони. Дополнительно, флаг `options.reserve` (`settlement.ts:107`) вообще не проверяется: даже вызов с `reserve: false` списывает кредиты.
- **Proposed Fix:** Прокинуть `trx?: TrxLike` через `resolveSettlement` в `consumeCredits`; при `reserve === false` выполнять только read-only расчёт баланса без вставки строк в `credit_ledger`.

---

### [F-08] [CRITICAL] (Confidence: 98/100) Полностью покрытая визитами `FULL_PREPAYMENT` бронь зависает в `HELD` и отменяется через 15 минут

- **Specialist:** `backend-specialist` · **Pass:** 3
- **Location:** `src/lib/booking/bookingService.ts:386-408, 449-455`, `src/jobs/holdSweep.ts:18-68`
- **Failure Scenario:** Для `FULL_PREPAYMENT` `createBooking` создаёт бронь с `track = 'PREPAID'` → `status = 'HELD'`, `hold_expires_at = now + 15m`, `orders.status = 'processing'`. Затем `settleBookingItems` покрывает всю сумму кредитами (`amountMinor = 0`). После транзакции `if (amountMinor > 0 && ...)` пропускает создание PaymentIntent — Stripe webhook никогда не придёт. Через 15 минут `holdSweep` находит `HELD` с истёкшим `hold_expires_at` и отменяет оплаченную визитами бронь!
- **Proposed Fix:** Если после `settleBookingItems` внутри транзакции `amountMinor === 0` (полное покрытие кредитами), переводить бронь через FSM в `BOOKED` (или `PENDING_APPROVAL` для `OUT_CALL`) со сбросом `hold_expires_at = NULL` и `orders.status = 'completed'` (для IN_CALL), возвращая клиенту актуальный статус и `paymentMode: 'NONE'` (или `settlement` summary).

---

### [F-09] [CRITICAL] (Confidence: 98/100) Сломанная идемпотентность `consumeCredits` (`:lot0`) и `expirySweep` (`Date.now()`), а сама джоба `expiry-sweep` не имеет `schedule`

- **Specialist:** `backend-specialist` / `database-architect` · **Pass:** 3 & 4
- **Location:** `src/lib/memberships/creditLedger.ts:132-138, 149`, `src/jobs/expirySweep.ts:32, 43-55`
- **Failure Scenario:**
  1. `consumeCredits` вставляет `source_ref = input.sourceRef + ':lot' + lot.id` (PK ≥ 1), но replay-проверка ищет `source_ref = input.sourceRef + ':lot0'` (не существует никогда). Повторный вызов либо падает на UNIQUE violation (500), либо при исчерпании первого лота списывает **повторно** со следующего лота (double-spend).
  2. `expirySweep` строит `source_ref = 'cron:expiry:' + runId + ':' + clientId + ':' + grantId`, где `runId = Date.now()` — разный на каждом запуске/ретрае. При параллельном или повторном прогоне `ON CONFLICT` не срабатывает → двойное списание остатка лота (отрицательный баланс).
  3. `expirySweepTask` не содержит свойства `schedule` (в отличие от `holdSweepTask`, `gdprPurgeTask`), и нигде не вызывается через `payload.jobs.queue('expiry-sweep')` — сгорание кредитов никогда не запускается автоматически.
- **Proposed Fix:** В `consumeCredits` проверять существование `source_ref LIKE ${input.sourceRef + ':lot%'}` (или возвращать уже списанные лоты); в `expirySweep` убрать `runId` из `source_ref` (`cron:expiry:${lot.clientId}:${lot.grantId}`) и перечитывать остаток лота ВНУТРИ транзакции после advisory lock; добавить `schedule: [{ cron: '0 2 * * *', queue: 'default' }]` в `expirySweepTask`.

---

### [F-10] [CRITICAL] (Confidence: 97/100) API-роуты 016 сломаны в базовых сценариях (`purchase`, `checkout-confirm`, `buy`, `me`)

- **Specialist:** `backend-specialist` / `security-auditor` · **Pass:** 1 & 2
- **Location:** `src/app/api/memberships/purchase/route.ts:43-53`, `src/app/api/memberships/checkout-confirm/route.ts:34-55`, `src/app/api/memberships/buy/route.ts:10-49`, `src/app/api/memberships/me/route.ts:43`
- **Failure Scenario:**
  1. `POST /api/memberships/purchase`: `findByID(..., depth: 1)` возвращает `plan.currentVersion` как raw numeric ID (глубина 2), а код читает `(plan.currentVersion as { id?: number })?.id ?? 0` → `0 !== version.id` → **всегда 409 `PLAN_VERSION_SUPERSEDED`**. Плюс нет `try/catch` вокруг `findByID` (несуществующий ID → 500).
  2. `GET /api/memberships/me`: на строке 43 `(v.plan as Record<string, unknown>)?.title` при `depth: 1` также читает свойство у numeric ID → `planTitle` всегда `""`.
  3. `POST /api/memberships/checkout-confirm`: проверяет `settlement?.applied === true`, но `SettlementDecision` не содержит поле `applied` → **всегда 422 `NOT_A_CREDIT_ORDER`**. Плюс: сравнение `row.access_token !== accessToken` не timing-safe, отсутствует rate-limit, отсутствует CAS `AND status = 'processing'` в `UPDATE orders`.
  4. `GET /api/memberships/buy`: создаёт Stripe Checkout Session на **GET** (мутация/внешняя API-квота на идемпотентном методе, уязвим к link-prefetching/CSRF/ботам) без rate limit, без `try/catch` на `findByID`, и без проверки `currentVersion === versionId` (клиент может купить старую дешёвую superseded-версию пакета!).
- **Proposed Fix:** Нормализовать nested ID (`typeof x === 'object' ? x?.id : x`) во всех роутах (или использовать `depth: 2` в `me`); в `checkout-confirm` проверять `Array.isArray(settlement?.coveredByCredit) && settlement.coveredByCredit.length > 0 && amount === 0`, добавить `timingSafeEqual`, rate limit и CAS `AND status = 'processing'`; перевести покупку на `POST /api/memberships/purchase` (или проверять `currentVersion === versionId` + rate limit + `try/catch` и убрать GET-мутацию).

---

### [F-11] [CRITICAL] (Confidence: 96/100) `E2E_GATEWAY=fake` не защищён production guard'ом

- **Specialist:** `security-auditor` / `backend-specialist` · **Pass:** 2
- **Location:** `src/lib/payments/stripeGateway.ts:56-71`, `src/instrumentation.ts`
- **Failure Scenario:** `const isFakeGateway = process.env.E2E_GATEWAY === 'fake'` выбирает `fakeGateway` без проверки `NODE_ENV`. При ошибочном переносе `E2E_GATEWAY=fake` в прод-окружение все платежи, депозиты, пакеты и возвраты тихо подменяются фейковыми ID (`pi_e2e_*`, `re_e2e_*`) без единого обращения в Stripe.
- **Proposed Fix:** В `instrumentation.ts` (boot) и `stripeGateway.ts` падать fail-closed (`throw new Error(...)`), если `process.env.E2E_GATEWAY === 'fake' && process.env.NODE_ENV === 'production'`.

---

### [F-12] [CRITICAL] (Confidence: 97/100) `cancelBooking` не выбирает `resource_id` и `end_time` — waitlist сломан на каждой клиентской отмене

- **Specialist:** `backend-specialist` · **Pass:** 3 & 6
- **Location:** `src/lib/booking/bookingService.ts:565-586, 661-665`
- **Failure Scenario:** SQL-запрос в `cancelBooking` выбирает `sr.start_time, sr.item_id`, но пропускает `sr.resource_id` и `sr.end_time` (скрыто TypeScript-кастом `as { ..., end_time: string; resource_id: string }`). На строках 661-665 в `notifySlotFreed` уходят `resourceId: undefined` и `slotEnd: Invalid Date` → ошибка `toISOString()` → waitlist-автозаполнение никогда не срабатывает при отменах клиентов.
- **Proposed Fix:** Добавить `sr.resource_id, sr.end_time` в SELECT-список `cancelBooking:565` и покрыть тестом `cancelBooking → waitlist-match`.

---

### [F-13] [CRITICAL] (Confidence: 95/100) Обход rate-limiter через спуфинг `cf-connecting-ip`, регистр email и OOM/CPU DoS

- **Specialist:** `security-auditor` / `performance-optimizer` · **Pass:** 2 & 4
- **Location:** `src/lib/security/rateLimiter.ts:27-32, 61-86`, `src/app/api/booking/route.ts:95, 144`, `src/lib/booking/intentService.ts:154-205, 275`
- **Failure Scenario:**
  1. `clientIpFrom` безусловно доверяет заголовку `cf-connecting-ip` (нарушение 008 US8c). Атакующий на origin/не-CF-прокси шлёт случайный `cf-connecting-ip` в каждом запросе и полностью обходит все rate limits (OTP-спам, booking, waitlist, availability, calendar-feed, purchase).
  2. При `buckets.size > 10_000` удаляются только истекшие ключи; при флуде с уникальными ключами за 60s `Map` растёт неограниченно (OOM в 500 MB контейнере) и выполняет O(N) проход на каждый входящий запрос (CPU DoS).
  3. `customerEmail` не нормализуется к `.toLowerCase()` → смена регистра (`User@x.com`, `uSer@x.com`) обходит `RL_EMAIL_MAX`, `LIVE_CAP_PER_EMAIL`, `booking_intent` advisory lock и case-sensitive сравнение `trust.email === customerEmail`.
- **Proposed Fix:** Доверять `cf-connecting-ip` только при явном `process.env.TRUST_CF_HEADER === 'true'`; ввести жёсткий LRU/FIFO cap (evict oldest при превышении `MAX_TRACKED_KEYS`) с амортизированной очисткой; нормализовать `customerEmail` через `.trim().toLowerCase()` на входе `route.ts`, `intentService.ts` и `trustCookie.ts`.

---

### [F-14] [CRITICAL] (Confidence: 94/100) Composite/trust-cookie баги валидации и сломанный idempotent replay оплаты

- **Specialist:** `backend-specialist` / `security-auditor` · **Pass:** 2 & 3
- **Location:** `src/app/api/booking/route.ts:154, 168-205`, `src/app/api/availability/route.ts:32, 41, 77-107`, `src/lib/booking/bookingService.ts:91-125, 499`
- **Failure Scenario:**
  1. В `booking/route.ts:168-181` и `availability/route.ts:77-94` при `items.length > 1` отсутствующие, не-`bookable` и удалённые (`deletedAt`) продукты молча заменяются на `{ durationMin: 0 }` вместо ошибки, а в `resolveAvailability` передаётся `items[0]` вместо `derived.composite.primaryItemId` (ломает легальный порядок `[addOnId, primaryId]` из 014 AG-F5).
  2. В `booking/route.ts:154` невалидный `start` на trust-cookie пути бросает `RangeError` в `new Date(start).toISOString()` → 500 вместо 422.
  3. В `bookingService.ts:499` `catch (pgCode === '23505')` проверяет `input.idempotencyKey` вместо `effectiveIdempotencyKey` → при конкурентном дубле отдаёт 500 вместо существующей брони; а `findBookingByIdempotencyKey` всегда возвращает `paymentMode: 'NONE'` без `paymentIntentId`/`clientSecret`, ломая отображение оплаты при сетевом ретрае `FULL_PREPAYMENT`/`DEPOSIT`.
- **Proposed Fix:** Вынести единый helper `fetchAndDeriveBasket` (с проверкой существования, `bookable === true`, `!deletedAt`) и использовать его в `booking/route.ts`, `availability/route.ts`, `intentService.ts`, `bookingService.ts`; передавать `derived.composite.primaryItemId` в `resolveAvailability`; проверять `Number.isNaN(startDate.getTime())` перед `.toISOString()`; в `bookingService.ts:499` использовать `effectiveIdempotencyKey`, а в `findBookingByIdempotencyKey` возвращать реальный `stripe_payment_intent_ref`, `paymentMode` и `retrieveClientSecret`.

---

### [F-15] [CRITICAL] (Confidence: 93/100) Telegram webhooks без `update_id` дедупликации (обход two-press barrier) + игнорируемый `scheduleVersion` в `staffBot`

- **Specialist:** `security-auditor` / `backend-specialist` · **Pass:** 2 & 3
- **Location:** `src/app/api/telegram/staff/webhook/route.ts:15-35`, `src/app/api/telegram/client/webhook/route.ts:14-35`, `src/lib/telegram/staffBot.ts:44-135`, `src/lib/telegram/staffCard.ts:13-20`
- **Failure Scenario:**
  1. Вопреки `specs/main/architecture.md §2`, оба Telegram webhook-роута не записывают `update.update_id` в `inbox_events`. При повторной доставке одного `callback_query` от Telegram (таймаут ответа) повторный вызов `reject` или `blacklist` автоматически проходит `awaitConfirmBarrier` и **выполняет деструктивное действие с одного нажатия**.
  2. `staffBot.ts` парсит `cb.scheduleVersion`, но нигде его не проверяет: нажатие на старую карточку после переноса времени брони (`reschedule`, `scheduleVersion++`) всё равно одобряет/отклоняет/завершает изменённую бронь. Кнопка `🔁 Reschedule` в `staffCardButtons` ведёт в заглушку `return { status: 'invalid-state' }` (`staffBot.ts:131-134`).
- **Proposed Fix:** Вставлять `('TELEGRAM_STAFF'|'TELEGRAM_CLIENT', String(update.update_id))` в `inbox_events` (`ON CONFLICT DO NOTHING`) до обработки апдейта; передавать `expectedScheduleVersion: Number(cb.scheduleVersion)` в `approveBooking` и `complete` (с возвратом `ALREADY_PROCESSED` при несовпадении); убрать мёртвую кнопку `reschedule` с карточки или реализовать выдачу ссылки переноса.

---

### [F-16] [CRITICAL] (Confidence: 93/100) GDPR-утечка: `gdprPurge` не анонимизирует завершённые `slot_reservations` (`BOOKED`) старше 90 дней

- **Specialist:** `security-auditor` · **Pass:** 2 (GDPR Art. 5(1)(e) / 152-ФЗ)
- **Location:** `src/jobs/gdprPurge.ts:65-88`
- **Failure Scenario:** `orders` анонимизируются для всех терминальных статусов (`cancelled`, `refunded`, `completed`, `refund_rejected`) старше 90 дней, но `slot_reservations` анонимизируются только при `WHERE status = 'RELEASED'`. Все успешно состоявшиеся брони (`status = 'BOOKED'`, чьи `end_time` и `orders.status = 'completed'` старше 90 дней) **навсегда** сохраняют открытые `customer_name`, `customer_phone`, `customer_notes` и `ai_triage_json`.
- **Proposed Fix:** Расширить условие анонимизации `slot_reservations` на `WHERE (status = 'RELEASED' AND updated_at < now() - interval '90 days') OR (status = 'BOOKED' AND end_time < now() - interval '90 days')`.

---

### [F-17] [CRITICAL] (Confidence: 91/100) Пробелы RBAC/валидации коллекций 016 (`MembershipPlans`, `PlanVersions`, `planService`)

- **Specialist:** `security-auditor` / `database-architect` · **Pass:** 2
- **Location:** `src/collections/MembershipPlans.ts:18, 25-33`, `src/collections/PlanVersions.ts:39`, `src/lib/memberships/planService.ts:70, 144-160`
- **Failure Scenario:**
  1. `MembershipPlans.access.read: () => true` и `PlanVersions.access.read: () => true` открывают через публичный Payload REST (`/api/membership-plans`, `/api/plan-versions`) неактивные/черновые планы, внутренние `performerId` (user IDs), старые ценовые версии и `stripePriceId`.
  2. Запрет клетки `discount + package` (FR-1602) и неизменяемость версий проверяются только в `planService.ts`, но не на коллекции `MembershipPlans` — OWNER через `/admin` может создать невалидный `discount + package` план.
  3. `validatePlanConfig` (`planService.ts:70`) проверяет `discountPercent <= 0`, но пропускает `discountPercent > 100` (скидка 200% проходит валидацию).
  4. `updatePlan` (`planService.ts:144-150`) при числовом `currentVersion` падает в fallback `currentVersionNumber = 1`, создавая дубликат `version: 2`.
- **Proposed Fix:** Ограничить `read` на `MembershipPlans` (админ или `{ active: { equals: true } }`) и `PlanVersions` (админ или скрыть `stripePriceId` field-level `adminOnlyFieldAccess`); добавить `beforeValidate` hook на `MembershipPlans` с запретом `discount + package`; добавить `discountPercent > 100` в `validatePlanConfig`; в `updatePlan` читать `MAX(version)` из `plan_versions` (или загружать `currentVersion` по ID) и добавить `UNIQUE(plan_id, version)`.

---

### [F-18] [CRITICAL] (Confidence: 90/100) Гонки и нарушение инвариантов в late-payment (`applyGatewayEvent`) и `refundService`

- **Specialist:** `backend-specialist` · **Pass:** 3
- **Location:** `src/lib/booking/bookingService.ts:824-851`, `src/lib/booking/refundService.ts:14, 31-75`
- **Failure Scenario:**
  1. В `applyGatewayEvent:824` при проигрыше CAS (`cur.status === 'HELD'`) выражение `const fresh = cur ?? (await trx.execute(...))` **не выполняет re-read** (т.к. `cur` не `undefined`). Далее late-payment reconfirm (`status === 'RELEASED'`) работает без `pg_advisory_xact_lock`, игнорирует `buffer_before_min`/`buffer_after_min` в clash-check и не перехватывает GiST `23P01` (отдаёт 500 в Stripe вместо перехода в `paid_requires_resolution`).
  2. В `refundService.ts` нет транзакции/`FOR UPDATE` (вопреки комментарию на строке 14). При одновременном `approve` и `reject` от двух операторов `reject` может перевести заказ в `refund_rejected` пока `approve` выполняет вызов `gw.createRefund` → деньги уходят клиенту, а заказ в БД числится `refund_rejected` (финансовое расхождение).
- **Proposed Fix:** В `applyGatewayEvent` брать `pg_advisory_xact_lock(hashtext('resource_slot_lock_' || row.resource_id))` перед late-reconfirm, проверять буферы в clash-check, реально перечитывать `fresh` после проигранного CAS и переводить `23P01` в `paid_requires_resolution`. В `refundService` фиксировать claim (`refund_processing` или lock-запись/последовательный CAS под advisory lock `refund_resolve_<orderId>`) до вызова Stripe.

---

## 2. ⚠️ Performance, Reliability, UX, i18n & Tests ([WARNING])

### [F-19] [WARNING] (Confidence: 97/100) ICS property injection через одиночный `\r` (bare CR)

- **Specialist:** `security-auditor` · **Pass:** 2
- **Location:** `src/lib/calendar/ics.ts:14-20, 132-139`
- **Failure Scenario:** `escapeText` экранирует `\r\n` и `\n`, но оставляет одиночный `\r` без экранирования. Клиентское имя или название услуги с `\rATTENDEE:mailto:evil@x.com` инжектит произвольную ICS-строку в календарный фид.
- **Proposed Fix:** Нормализовать `\r\n` и одиночный `\r` → `\n` перед экранированием `\\n` и удалять управляющие символы (`[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]`).

---

### [F-20] [WARNING] (Confidence: 95/100) Unbounded scan `slot_reservations` в `resolveAvailability` + неограниченный рост кэшей в памяти

- **Specialist:** `performance-optimizer` / `database-architect` · **Pass:** 4
- **Location:** `src/lib/availability/resolver.ts:112-119`, `src/lib/availability/slotCache.ts:27-32`, `src/lib/telegram/clientBot.ts:13-20`
- **Failure Scenario:**
  1. `resolveAvailability` выбирает все `slot_reservations` ресурса со статусом `IN ('HELD','BOOKED','PENDING_APPROVAL')` **без фильтра по дате** — по мере накопления прошедших `BOOKED` записей каждый запрос `/api/availability` сканирует всю историю ресурса, деградируя p95 latency и память.
  2. `slotCache.ts:27` (как и `rateLimiter.ts`) удаляет при `size > 1000` только expired ключи, позволяя OOM-флуд перебором параметра `date` в пределах 20s; `clientBot.ts:13` (`cooldowns` Map) вообще никогда не очищается и не ограничен по размеру (утечка памяти), а cooldown на 24ч выставляется ДО проверки `LINK_NOT_FOUND`.
- **Proposed Fix:** Ограничить SQL-запрос в `resolver.ts` окном `[dayStartUtc - maxBuffer, dayEndUtc + maxBuffer]` (используя существующий B-tree индекс `(resource_id, start_time)`); добавить жёсткий LRU/FIFO eviction в `slotCache.ts` и `cooldowns` Map (с переносом постановки cooldown ПОСЛЕ проверки владения заказом).

---

### [F-21] [WARNING] (Confidence: 94/100) Вложенные DB-транзакции на отдельном соединении, мёртвый запрос в `settlement.ts`, пробелы в `waitlistService`

- **Specialist:** `backend-specialist` / `performance-optimizer` · **Pass:** 3 & 4
- **Location:** `src/jobs/holdSweep.ts:71`, `src/lib/booking/bookingService.ts:652, 717, 868`, `src/lib/memberships/bookingIntegration.ts:68-73`, `src/lib/memberships/settlement.ts:74-80`, `src/lib/waitlist/waitlistService.ts:242-253`
- **Failure Scenario:**
  1. `holdSweep` и `bookingService` вызывают `restoreBookingCredits(payload, ...)` ВНУТРИ активной `drizzle.transaction` без передачи `trx` — это берёт второе соединение из пула (риск pool exhaustion / deadlock).
  2. `settlement.ts:74-80` выполняет мёртвый запрос `payload.find('plan-versions', { id: { in: membership_ids } })` и выбрасывает результат (`void versions`); `bookingIntegration.ts:68-73` при расчёте `chargeTotalMinor` игнорирует `decision.discounted`.
  3. `waitlistService.ts:242-253` не передаёт `productId` в `sendWaitlistEmail` (всегда шлёт `'Запись'` вместо названия услуги) и не откатывает `status = 'notified'` / `campaign_count` при сбое отправки email (клиент теряет 1 из 3 кампаний, не получив письма).
- **Proposed Fix:** Прокидывать `trx` в `restoreBookingCredits` (или вызывать после коммита в едином идемпотентном шаге); удалить мёртвый запрос в `settlement.ts`; учитывать `decision.chargeable.reduce((s, c) => s + c.finalMinor, 0)`; передавать `productId: input.productId` в `sendWaitlistEmail` и откатывать `notified`→`waiting` при ошибке отправки.

---

### [F-22] [WARNING] (Confidence: 92/100) Enumeration на GET cancel/reschedule, гонка OTP `attempts`, silent fallback секрета в `resendAdapter`

- **Specialist:** `security-auditor` · **Pass:** 2 & 3
- **Location:** `src/app/api/booking/[id]/cancel/route.ts:14-35`, `src/app/api/booking/[id]/reschedule/route.ts:14-39`, `src/lib/booking/intentService.ts:368-378`, `src/lib/email/resendAdapter.ts:32`
- **Failure Scenario:**
  1. `GET /api/booking/[id]/cancel` и `GET /api/booking/[id]/reschedule` не имеют rate limiting и различают 404 / 422 / 403 по последовательному numeric `id` (enumeration активных броней).
  2. `verifyIntentBooking` читает `intent.attempts` без `FOR UPDATE`: пачка параллельных запросов проходит `attempts < 5` одновременно, увеличивая окно перебора 6-значного OTP.
  3. `resendAdapter.ts:32` использует `process.env.PAYLOAD_SECRET ?? 'no-secret'` (нарушение fail-closed канона проекта).
- **Proposed Fix:** Добавить rate limit на GET cancel/reschedule (и унифицировать ответ на невалидный токен/несуществующую бронь); проверять и инкрементировать `attempts` атомарно (`UPDATE ... SET attempts = attempts + 1 WHERE id = ... AND status = 'pending' AND attempts < 5 RETURNING attempts`); сделать `recipientHash` fail-closed при отсутствии `PAYLOAD_SECRET`.

---

### [F-23] [WARNING] (Confidence: 98/100) UI/UX и i18n дефекты 016 Memberships (хардкод RU, потеря локали и `versionId`, мёртвая `<form>`)

- **Specialist:** `frontend-specialist` / `i18n` · **Pass:** 6
- **Location:** `src/app/[locale]/memberships/page.tsx:57-97`, `src/app/[locale]/memberships/account/page.tsx:34-73`, `src/app/api/memberships/buy/route.ts:15-16`
- **Failure Scenario:**
  1. Обе страницы 016 используют захардкоженные русские строки и inline-стили вместо `next-intl` словарей (`src/i18n/locales/{ru,en}.json`) — англоязычные пользователи видят русский интерфейс.
  2. Все `<Link>` и редиректы (`/login?redirect=/memberships`, `/memberships/account`, `/`) не содержат префикс активной локали, сбрасывая `en` обратно в `ru`.
  3. Гостевой клик «Купить» отправляет на `/login?redirect=/memberships`, теряя выбранный `versionId` — после логина клиент попадает на список планов, а не к оплате.
  4. На `memberships/page.tsx:76` кнопка `<a>` обёрнута в несуществующий `<form action="/api/memberships/purchase-page" method="get">` (AI-slop остаток).
- **Proposed Fix:** Перенести строки в `ru.json`/`en.json`, использовать locale-aware ссылки и редиректы, сохранять выбранный `versionId` в валидируемом post-login return URL, удалить мёртвую `<form>` и перевести покупку на клиентский `POST /api/memberships/purchase`.

---

### [F-24] [WARNING] (Confidence: 99/100) Нулевое тестовое покрытие 016 Memberships и слепые зоны regression/migrate гейтов

- **Specialist:** `test-engineer` · **Pass:** 6
- **Location:** `tests/int/` (23 файла, 0 по 016), `tests/e2e/` (8 файлов, 0 по 016), `tests/int/telegram-outbox.int.spec.ts`
- **Failure Scenario:** Вся подсистема 016 (5 коллекций, 5 сервисов, 5 API-роутов, 1 джоба, 2 страницы) замерджена в `main` с **нулевым** количеством integration и e2e тестов. Именно эта слепая зона позволила 6 блокерам и 6 критическим багам (`[F-01]`–`[F-03]`, `[F-06]`–`[F-10]`) пройти с зелёными `232/232 int` и `tsc 0`. Кроме того, нет теста fresh-migrate на пустой БД для миграций 012–016 и нет unit/int-теста `dispatchBatch` с mock-ботом (`[F-04]`).
- **Proposed Fix:** Добавить `tests/int/memberships.int.spec.ts` (creditLedger grant/consume/restore/expiry + concurrency, settlement + rollback atomicity, booking full/partial credit + holdSweep, packageFulfillment dedup, API routes `plans`/`purchase`/`me`/`checkout-confirm` + RBAC), `tests/e2e/memberships.e2e.spec.ts`, mock-bot тест в `telegram-outbox.int.spec.ts`, и fresh-migrate тест (drop/recreate schema + `payload migrate` + smoke).

---

### [F-25] [WARNING] (Confidence: 92/100) DX/Ops/SEO/Template хвосты: pnpm 11 ignored builds, SEO title шаблона, серверная таймзона в письмах, schema/lint гигиена

- **Specialist:** `devops-engineer` / `seo-specialist` · **Pass:** 1 & 6
- **Location:** `package.json`, `src/plugins/index.ts:20`, `src/lib/email/templates.ts:44, 65`, `src/collections/ConsentRecords.ts:24`, `src/collections/MembershipPlans.ts:32-33`
- **Failure Scenario:**
  1. `pnpm validate` и `pnpm lint` падают в pnpm 11 (`[ERR_PNPM_IGNORED_BUILDS]` на `@parcel/watcher` и `@swc/core`), ломая документированные quality gates из `CLAUDE.md` и `constitution.md`.
  2. `src/plugins/index.ts:20` хардкодит `'Payload Ecommerce Template'` в SEO `<title>` всех публичных страниц и товаров (утечка шаблона на white-label витрине).
  3. `src/lib/email/templates.ts:44, 65` форматируют время брони в confirmation/reminder письмах через `new Date(...).toLocaleString()` в таймзоне и локали сервера (в отличие от `ShopSettings.timeZone`).
  4. `ConsentRecords.ts:24` указывает несуществующее поле `acceptedAt` в `defaultColumns`; `MembershipPlans.ts:32-33` ставит `localized: true` без `localization` в `payload.config.ts`.
  5. `pnpm audit` содержит 13 moderate уязвимостей (0 High/Critical); `eslint` накапливает 276 warnings.
- **Proposed Fix:** Зафиксировать `pnpm.onlyBuiltDependencies` в `package.json` (или задокументировать/обновить lockfile по политике approve-builds); брать brand title из `ShopSettings` / env в `generateTitle`; передавать `timeZone` из `ShopSettings` в `confirmationEmail`/`reminderEmail`; убрать `acceptedAt` из `ConsentRecords.defaultColumns` и убрать неактивный `localized: true` (или включить `localization` осознанно).

---

## 3. ✅ Verified Clean (проверенные зоны без находок ≥ 80)

- **Auth & Bootstrap (`Users/index.ts`, `access/roles.ts`, `access/bootstrapToken.ts`):** fail-closed bootstrap token (`timingSafeEqual`), `roles` защищены field-level `adminOnlyFieldAccess`, `/admin` строго `OWNER`-only, `ensureFirstUserIsOwner` закрывает окно захвата.
- **Guest booking lookup & Staff refunds RBAC:** `GET /api/booking/[id]` требует совпадения `accessToken`; `/api/staff/refunds/[id]` и `/api/approvals` проверяют `hasMinimumRole(user?.roles, 'OPERATOR')`.
- **Composite invariants (`compositeService.ts`):** кап `MAX_ITEMS = 6`, `MAX_COMPOSITE_MIN = 480`, `ADDON_ONLY_BASKET`, `MIXED_PAYMENT_MODES` и `INVALID_DEPOSIT_AMOUNT` реализованы чисто и детерминированно.
- **Telegram webhook secret & Blacklist:** `verifyWebhookSecret` fail-closed + `timingSafeEqual`; `Blacklist` fail-closed по `chatId` и/или `phone`; `staffBot` outbox card↔chat binding закрыл тавтологию 008.
- **Local AI Triage SSRF & PII (`localLlmClient.ts`, `sanitizePii.ts`, `triagePolicy.ts`):** блокировка link-local / cloud metadata / IPv4-mapped IPv6 / embedded credentials / redirects (`redirect: 'error'`), bounded response + timeout, fail-open при отказе LLM.
- **Frontend security baseline:** `LoginForm` и `CreateAccountForm` используют `getSafeRedirect`; `/next/seed` закрыт `OWNER`, `/next/preview` проверяет секрет + юзера + относительный путь; JSON-LD на странице товара экранирует `<`; `docker-compose.yml` биндит Postgres строго на `127.0.0.1:5432` с fail-closed паролем.
- **Test DB isolation:** `vitest.setup.ts` удаляет унаследованный `DATABASE_URL` до загрузки `test.env`, `fileParallelism: false` защищает `undreseller_test`.

---

## VERDICT

```yaml
verdict: CRITICAL
reviewer: copilot
reviewed_at: 2026-11-26T10:35:00+04:00
blocker_count: 6
critical_count: 12
high_count: 0
warning_count: 7
suggestion_count: 0
```

**REWORK REQUIRED** — обнаружено **6 BLOCKER** и **12 CRITICAL** находок с уверенностью 90–99/100 (преимущественно в недавнем Wave 1 контуре `016-subscriptions`, в исходящем Telegram outbox `004`, в дедупликации Stripe webhooks `003`/`016` и в `cancelBooking`→waitlist `006`). Деплой на чистую БД и продакшен-эксплуатация Telegram/Memberships/Refund-webhooks невозможны до устранения P0-хвоста по спеке [`../spec.md`](../spec.md).
