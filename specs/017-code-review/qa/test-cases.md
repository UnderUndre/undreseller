# Test Cases: 017-code-review

**Стандарт**: ISO/IEC/IEEE 29119-3:2021 (спецификации тест-кейсов) + 29119-4:2021 (техники). **Дата**: 2026-11-28. **Вход**: `spec.md` v1.11 (FR-1701..FR-1728, NFR-1701..NFR-1707), `plan.md` v1.7, `data-model.md`, `contracts/remediation-contracts.md`, `tasks.md` (T001–T098), `qa/preliminary-rtm.md`. Requirements-audit run #13, analyze v1.11 and qoder review v1.11 are **PENDING** re-validation after R1–R9 and N1–N6/A1–A7 remediation; immutable-SHA governance and execution/UAT remain separate **PENDING** gates. QA inventory is verified at **389 contiguous IDs** with complete FR/AC/Edge references. Canonical spec v1.11 body inventory is **50 acceptance scenarios** (US1=4, US2=15, US3=9, US4=9, US5=10, US6=3) and **34 Edge Case bullets**. RTM references are **50/50** and **34/34**; they do not prove execution. Трассировка и решения по дефектам требований — [`rtm-matrix.md`](./rtm-matrix.md); наборы прогонов — [`regression-suite.md`](./regression-suite.md); бизнес-приёмка — [`uat-scenarios.md`](./uat-scenarios.md).  
> **v1.11 sync (2026-11-28, R1–R9 and N1–N6/A1–A7 remediation)**: spec v1.11 / plan v1.7; inventory is **389 TC / 50 AC / 34 Edge Cases / 13 critical technique sets**. F1–F5 are closed in design/QA: per-attempt refund key/new generation, registered 15m/24h aging sweep, expired-only maps with overflow, both-mode IP probes and shared N/N-1 normalized parity. K5–K7 remain closed. R1–R9 add non-locking Expand completion, Telegram-security N-1 parity, authorized provider write-quiescence change-record and immutable aging anchors. N1–N6/A1–A7 add durable web-cancel admission, authorized quiescence records, ALTER timeouts/readiness wiring, finalization lock order, outbox fail CAS, hierarchical wheel and exact RTM/oracle synchronization. Run #13/analyze/qoder v1.11 re-validation is pending; T098 governance and T096/T097 execution remain separate gates.

## 0. Соглашения

- **ID**: `TC-017-NNN`. В таблицах одна строка = один TC (одно правило DT / одна граница BVA / один класс EP / один переход ST). Общие поля ISO 29119-3 (Traceability, Technique, Pre-conditions, Execution Steps, Post-conditions) заданы в шапке таблицы; Test Data и Expected Result — в строке.
- **Tier**: Smoke (P0, блокирует staging, ≤ 15 мин) · Sanity (P0/P1, ≤ 45 мин) · Regression (P1–P3, полный прогон) · Extended (ручной / staging / perf, вне pre-push).
- **Type**: Functional (позитив) · Negative · Boundary · Security · UI-UX · Performance. Negative + Boundary + Security считаются «негатив/граница» для правила ≥ 60 %.
- **Technique**: DT · ST · BVA (Risk ≥ 20 — 7 точек MIN−1…MAX+1; High — 3 точки на границу) · EP · EG (Error Guessing / fault injection). Пометка `(EG)` или `(BVA)` в колонке Type переопределяет технику шапки для строки.
- **Автоматизация**: заголовок `it()` начинается с ID (`it('TC-017-021 …')`), поэтому наборы из `regression-suite.md` фильтруются через `-t`. Файл автотеста берётся из Task в шапке. По NFR-1704 на каждый FR и AC минимум один TC обязан падать до фикса и проходить после — он указан в колонке «F/B» в `rtm-matrix.md`.
- **Трасса**: `US<n>-AC<m>` — acceptance scenario из spec.md; `EDGE-nn` — стабильный ID на соответствующем Edge Case bullet в spec.md, с маппингом в `rtm-matrix.md` §4.2 (ID не зависит от позиции bullet); `RD-nn` — дефекты требований (`rtm-matrix.md` §5); `QODER-F<n>` — findings F1–F12 из [`reviews/qoder.md`](../reviews/qoder.md) v1.5, перенесённые в v1.6 risk register. Нулевые паддинги `QODER-F01…F23` в исторических TC обозначают findings предыдущего v1.4 review и не являются номерами текущего risk register.
- **Barrier key**: канонический pseudonymous key — `telegram_confirm:<staffChatRef>:<staffActorRef>:<action>:<reservationId>`. `staffActorRef` is a separate-domain HMAC of validated callback author ID; raw `chatId` and actor ID are never persisted or logged.
- **SourceRef escaping**: канонические late-payment refs имеют вид `booking:res<id>:late:g<n>:lot<lotId>` и не содержат SQL-LIKE wildcard. TC-017-131 — отдельная generic escaping fixture со специальными `sourceRef` `evt_A1`/`evtXA1`; её wildcard-оракул нельзя переносить на canonical `late:g<n>`.
- **Стабильные имена**: Payload-поле `CreditLedger.grantRef` сохраняется; DB/FK/SQL-колонка — только `grant_ref_id`; JSON snapshot — только `grantId` (id строки лота). `grant` как имя Payload-поля и `grant_id` как DB-колонка в oracle запрещены.

### 0.1 Общие фикстуры (FX)

| ID | Содержимое |
| :--- | :--- |
| FX-CLOCK | `T0 = date_trunc('second', now())` БД, снимается в `beforeEach`; все времена в TC — точные смещения от T0 (`T0 − 1 с`, `T0 + 7 д`). Функции с параметром `now` (`restoreCredits`, `runExpirySweep`, `runGdprPurge`, `notifyOwners`, `holdSweep`, `cancelBooking`, `applyGatewayEvent`) получают `T0 + Δ`; каждый вызов захватывает время один раз, а SQL использует bind-параметр вместо `now()` БД (RD-07). Абсолютные даты используются только для DST/TZ (§8). |
| FX-DB-TEST | `undreseller_test` (push-managed). Хелперы `tests/helpers/seed-booking.ts`: `getDefaultResourceId`, `ensureWeeklyHoursAllWeek`, `seedService`, `uniqueFutureDate(30)` (дата брони `D`; время — в `ShopSettings.timeZone = Europe/Moscow`), `uniqueXffHeaders()`. Очистка — `cleanupSeedData`. |
| FX-DB-SCRATCH | `undreseller_scratch_<pid>_<suffix>` через `tests/helpers/scratchDb.ts` (T009), удаляется в `afterAll`. Ledger-вызовы на scratch идут через executor хелпера. |
| FX-USERS | OWNER `owner-017@example.test`, OWNER2 `owner2-017@example.test`, CLIENT-A `client-a-017@example.test`, CLIENT-B `client-b-017@example.test`, гость `guest-017@example.test` (нет в `users`). |
| FX-PRODUCTS | USD, minor units: `S-IN` «Deep Tissue 60» — IN_CALL, FULL_PREPAYMENT, 5000 / 60 мин, буферы 0/0, cutoff 3 ч; `S-OUT` — OUT_CALL, FULL_PREPAYMENT, 5000 / 60; `S-BUF` — IN_CALL, FULL_PREPAYMENT, 5000 / 60, буферы 15/15; `S-DEP` — IN_CALL, DEPOSIT 5000 (депозит 1000); `ADD-1` — add-on 2000 / 30; `ADD-2` — add-on 1500 / 15; `ADD-TINY` — add-on 30 / 5 (только staging); `S-OFF` — `bookable=false`; `S-DEL` — soft-deleted; `P-GOODS` — товар магазина 1200. |
| FX-PLAN | План `PK5` «Пакет 5 визитов»: `kind=visits`, `grantSource=package`, `active=true`, eligibility `S-IN`, `S-OUT`, `S-BUF`, `ADD-1`, `ADD-2`, `P-GOODS`. Версии: `V1` (5 визитов, 25000) заменена `V2` (5 визитов, 27500, текущая). |
| FX-LOTS | `grantLot(client, units, expiresAt)` пишет строку `grant` (`grant_ref_id IS NULL`, `source_ref = test:lot:<n>`). `L-30`: 5 ед., `expires_at = T0 + 30 д`. `L-60`: 5 ед., `T0 + 60 д`. `L-3`: 5 ед., `T0 + 3 д`. `L-exp`: 5 ед., `T0 − 1 д`. |
| FX-STRIPE | Билдер событий: `eventId = evt_017_<nn>`, `pi_017_<nn>`, `cs_017_<nn>`, суммы в minor units. Fake gateway с управляемыми `createPaymentIntent` / `createRefund` (resolve / reject / latch). |
| FX-BOT | Mock `BotLike`: `api.sendMessage` → `{ message_id: 555 }`, `editMessageText` / `editMessageReplyMarkup` → `true`. Пишет журнал вызовов, умеет инъецировать ошибку по тексту сообщения. |
| FX-TG | `STAFF_CHAT_A = '7001001'`, `STAFF_CHAT_B = '7001002'`, клиентский чат `'7002001'`; секрет вебхука из `test.env`. |
| FX-IP | RFC 5737: `203.0.113.0/24`, `198.51.100.0/24`, `192.0.2.0/24`. Каждый TC берёт новый IP (`uniqueXffHeaders`). |
| FX-RESEND | Stub `fetch` для `https://api.resend.com/emails`: 200 `{ "id": "re_017" }` / 500 / `AbortError` (таймаут). |
| FX-FAULT | Обёртка над `trx.execute`: на N-м запросе, совпадающем с regex, бросает ошибку с `code` (`23P01`, `40P01`, `XX000`) или ждёт latch. |

---

## 1. Схема и миграции (FR-1701, FR-1702, FR-1703, FR-1726 e/f)

### DT-01 · Состояние БД × операция миграции (FR-1701)

- **Traceability**: FR-1701, FR-1702, FR-1703 · T006, T007, T013, T014 · `tests/int/schema-parity.int.spec.ts`
- **Technique**: Decision Table. Граница guard'а `down()` — 0 / ≥ 1 строки (EXISTS-предикат), поэтому 7-точечная BVA неприменима: точки MIN−1/MIN совпадают с R4/R5. Guard покрывает все 8 созданных таблиц, включая migration-only `package_refund_markers`, и `orders.refund_attempt_id`.
- **Pre-conditions**: FX-DB-SCRATCH, отдельная scratch-БД на строку (`…_dt01r<k>`).
- **Execution Steps**: 1) привести БД в «Состояние»; 2) выполнить «Операцию»: `payload migrate` с `DATABASE_URL` на scratch, а `down()` — прямым вызовом модулей миграций (сначала `20261122_000003_memberships.down`, затем `20261122_000002_memberships_schema.down`), чтобы не зависеть от batch-семантики `migrate:down`; 3) проверить `information_schema`, `pg_type`, `pg_indexes`, `payload_migrations`.
- **Post-conditions**: `scratchDb.drop`.

| TC | Состояние | Операция | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-017-001 | пустая БД | `payload migrate` (все) | exit 0; есть все 8 таблиц: `membership_plans`, `plan_versions`, `plan_versions_rels`, `memberships`, `credit_ledger`, `consent_records`, `telegram_staff_confirmations`, `package_refund_markers`, и 9 enum (data-model §1.1); `slot_reservations.settlement_json jsonb`; `credit_ledger.grant_ref_id integer NULL` с FK на `credit_ledger(id)`; `plan_versions_plan_version_uidx` UNIQUE `(plan_id, version)`; nullable `telegram_outbox.lease_token`; nullable `orders.refund_attempt_id varchar(36)` с UUID validation; `package_refund_markers UNIQUE(provider,provider_ref)` с defaults `purchase.fully_refunded`/`REVOKED`; `payment_events_full_refund_pi_uidx` отсутствует и `payment_events` не получает DDL; registered `order-refund` slug in both Payload job enums and `jobsConfig.tasks`; T009 non-transactional Expand completion создаёт пять valid concurrent rel indexes и validates пять `NOT VALID` FK; миграционный lock timeout откатывает ALTER до ledger commit и допускает safe rerun; отсутствие/инвалидность блокирует T070 readiness; в `payload_migrations` `20261122_000002_memberships_schema` стоит непосредственно перед `20261122_000003_memberships` | US1-AC1 | Smoke · P0 · Functional |
| TC-017-002 | все миграции применены, ledger выровнен | повторный запуск migration runner | exit 0; число строк `payload_migrations` не изменилось; schema snapshot до/после идентичен. Проверяется skip по aligned ledger, а не идемпотентность исторических DDL | US1-AC3 | Sanity · P0 · Negative |
| TC-017-003 | три независимые fixture: (a) empty ledger → fresh migrate; (b) отдельные пустые `_push`/`_migrate` → parity; (c) отдельная БД с выровненным ledger → rerun | выполнить fixture (a), затем (b), затем (c) | (a) создаёт все 8 таблиц/колонки/enums без ошибок; (b) даёт 0 различий columns/types/nullability/defaults/indexes/constraints и полных job-enum label sets после T009; invalid concurrent index/unvalidated FK negative блокирует readiness; (c) повторный runner — no-op по aligned ledger. Исторические миграции не предполагаются идемпотентными и не переписываются | EDGE-01, US1-AC4 | Sanity · P1 · Boundary |
| TC-017-004 | все применены, все 8 созданных таблиц пусты; `settlement_json`/`lease_token`/`refund_attempt_id` NULL; все добавленные rel-колонки NULL | `000003.down` → `000002.down` | exit 0; удалены только объекты миграции: 8 таблиц и 9 enum 016, `slot_reservations.settlement_json`, `telegram_outbox.lease_token`, `orders.refund_attempt_id` и 5 добавленных `payload_locked_documents_rels`-колонок с их FK/индексами; `orders`, `users`, остальные колонки `slot_reservations` и их строки на месте | US1-AC3 | Regression · P1 · Functional |
| TC-017-005 | все применены + 1 строка `credit_ledger` (`grant`, 5) | `000003.down` → `000002.down` | `000002.down` бросает `017: refusing down() — migration-owned data or durable effects exist (roll forward instead)`; все 8 таблиц и строка на месте | US1-AC3 | Sanity · P0 · Negative |
| TC-017-006 | все применены + 1 строка только в `consent_records` | `000003.down` → `000002.down` | та же ошибка, ничего не удалено (последняя таблица цепочки `OR EXISTS`) | US1-AC3 | Regression · P1 · Boundary |

### TC-017-007: ST-01 — цикл состояний схемы up → down → up

- **Traceability**: FR-1701, FR-1703, NFR-1703 · T007, T014 · US1-AC3
- **Tier / Priority / Type / Technique**: Regression / P1 / Functional / State Transition
- **Pre-conditions**: FX-DB-SCRATCH `…_st01` (пустая).
- **Test Data**: состояния S0 (пусто) → S2 (016 + индексы `000003`) → S1 (без индексов `000003`) → S0′ (без объектов 016) → S2′.
- **Execution Steps**: 1) `payload migrate` (S0 → S2), снять `pg_dump --schema-only` = D2; 2) `000003.down` (S2 → S1); 3) `000002.down` (S1 → S0′); 4) удалить из `payload_migrations` строки `000002`/`000003` и выполнить `payload migrate` (S0′ → S2′), снять D2′.
- **Expected Result**: в S2 и S2′ есть `credit_ledger.grant_ref_id` с FK на `credit_ledger(id)` и nullable `orders.refund_attempt_id`; после шага 2 нет `credit_ledger_client_source_type_uidx`, `credit_ledger_client_expires_idx`, `memberships_client_version_sub_uidx`, но все 8 созданных таблиц на месте; после шага 3 нет ни одного объекта 016; D2′ = D2 (0 различий).
- **Post-conditions**: `scratchDb.drop`.

### TC-017-008: Push-схема совпадает с migrate-схемой

- **Traceability**: FR-1726 (f), FR-1701 · T008, T009, T013 · US1-AC4, SC-001
- **Tier / Priority / Type / Technique**: Smoke / P0 / Functional / Equivalence Partitioning
- **Pre-conditions**: две пустые scratch-БД `…_push` и `…_migrate`.
- **Test Data**: текущий `src/payload.config.ts`, реестр `src/migrations/index.ts`.
- **Execution Steps**: 1) `scripts/push-schema.ts` на `…_push`; 2) `payload migrate` на `…_migrate`; 3) diff по колонкам / типам / nullability / defaults, индексам и constraint'ам схемы `public`; 4) отдельно сравнить полные `pg_type`/`pg_enum` label sets `enum_payload_jobs_task_slug` (`payload_jobs.task_slug`) и `enum_payload_jobs_log_task_slug` (`payload_jobs_log.task_slug`), включая `order-refund` и все остальные labels.
- **Expected Result**: diff = `[]`; оба job-enum label sets идентичны и `order-refund` зарегистрирован в `jobsConfig.tasks`; тест зелёный.
- **Post-conditions**: удалить обе scratch-БД.

### TC-017-009: Внесённый дрейф схемы ломает parity-проверку

- **Traceability**: FR-1726 (f), FR-1701 · T013 · US1-AC4
- **Tier / Priority / Type / Technique**: Sanity / P0 / Negative / Error Guessing (симуляция сбоя)
- **Pre-conditions**: как в TC-017-008, шаги 1–2 выполнены.
- **Test Data**: на `…_migrate` удалить ровно один существующий **non-`order-refund`** label из `enum_payload_jobs_log_task_slug` (типизированная fixture-реконструкция enum в scratch), оставив `order-refund` и остальные labels без изменений.
- **Execution Steps**: 1) применить one-label fixture; 2) запустить schema diff; 3) отдельно запустить full-enum comparison для обоих job columns.
- **Expected Result**: проверка падает; enum diff содержит ровно одну отсутствующую/лишнюю non-`order-refund` label запись в `payload_jobs_log.task_slug`; проверка одного лишь наличия `order-refund` не считается достаточной; в pre-push hook это exit ≠ 0.
- **Post-conditions**: удалить обе scratch-БД.

### TC-017-010: Scratch-БД изолированы от общей тестовой БД

- **Traceability**: FR-1726 (e) · T009, T013
- **Tier / Priority / Type / Technique**: Regression / P1 / Negative / Error Guessing
- **Pre-conditions**: FX-DB-TEST; зафиксировать `SELECT count(*) FROM users` в `undreseller_test` = N.
- **Test Data**: прогон `tests/int/schema-parity.int.spec.ts`, включая падающий TC-017-009.
- **Execution Steps**: 1) прогнать suite; 2) `SELECT datname FROM pg_database WHERE datname LIKE 'undreseller_scratch_%'`; 3) снова посчитать `users`.
- **Expected Result**: шаг 2 — 0 строк (БД удалены и после падения); шаг 3 — N; схема `public` в `undreseller_test` не удалялась.
- **Post-conditions**: нет.

### TC-017-011: Хелпер scratch отказывается удалять чужие БД

- **Traceability**: FR-1726 (e) · T009
- **Tier / Priority / Type / Technique**: Sanity / P0 / Security / Error Guessing
- **Pre-conditions**: FX-DB-TEST.
- **Test Data**: `drop('undreseller_test')`, `drop('postgres')`, `drop('undreseller_scratch_1_x"; DROP DATABASE undreseller_test; --')`.
- **Execution Steps**: вызвать `scratchDb.drop` с каждым значением.
- **Expected Result**: каждый вызов бросает ошибку до отправки SQL (имя не соответствует `^undreseller_scratch_\d+_[a-z0-9_]+$`); список БД не изменился.
- **Post-conditions**: нет.

### TC-017-012: Ledger-операции на мигрированной БД без `42703`; restore после срока создаёт отдельный лот

- **Traceability**: FR-1703, FR-1701, FR-1709, FR-1712 · T004, T006, T013, T028, T030, T046 · US1-AC2, US3-AC9, QODER-F18
- **Tier / Priority / Type / Technique**: Smoke / P0 / Functional / State Transition
- **Pre-conditions**: scratch `…_ledger` после `payload migrate`; пользователь CLIENT-B; исходный лот `L-30` (`type='grant'`, 5 ед., `expires_at = T0 + 30 д`, `grant_ref_id IS NULL`).
- **Test Data**: `T0`; consume 2 из `L-30` (`source_ref = test:c1`); restore 1 с `now = T0 + 31 д`; expiry-sweep с `now = T0 + 31 д`, затем с `now = T0 + 38 д`.
- **Execution Steps**: 1) `grantCredits`; 2) `consumeCredits`; 3) `availableBalance` на T0; 4) `restoreCredits` на T0+31 д; 5) `runExpirySweep` на T0+31 д; 6) `availableBalance`; 7) `runExpirySweep` на T0+38 д; 8) `availableBalance`.
- **Expected Result**: 0 ошибок SQL (в т.ч. `42703`); баланс 5 → 3 → 1 → 0. `consume` имеет `grant_ref_id = L-30`. Restore создаёт standalone lot `R-31`: `type='restore'`, `grant_ref_id IS NULL`, `expires_at = T0 + 38 д`, `source_ref` содержит `lot<L-30>`. Expiry T0+31 д создаёт одну строку `expire` amount −3 с `grant_ref_id = L-30`; expiry T0+38 д — одну строку `expire` amount −1 с `grant_ref_id = R-31`. Итоговый остаток обоих лотов 0; все consume/restore/expire используют `grant_ref_id`, JSON snapshot при наличии использует `grantId`.
- **Post-conditions**: `scratchDb.drop`.

### TC-017-013: В обеих схемах DB-колонка `grant_ref_id`; Payload-поле `grantRef` и JSON `grantId` сохранены

- **Traceability**: FR-1703 · T004, T013 · QODER-F05
- **Tier / Priority / Type / Technique**: Sanity / P0 / Negative / Error Guessing (остаток неверного имени в push-схеме или контракте)
- **Pre-conditions**: `…_push` и `…_migrate` из TC-017-008.
- **Test Data**: `SELECT column_name FROM information_schema.columns WHERE table_name = 'credit_ledger'`; JSON `settlement_json.coveredByCredit[].lots[].grantId`; полные `pg_enum` label sets обоих job enums и negative fixture TC-017-009.
- **Execution Steps**: выполнить запрос на обеих БД; проверить `src/payload-types.ts`, `CreditLedger.ts`, JSON snapshot и complete enum-label parity для `payload_jobs`/`payload_jobs_log`.
- **Expected Result**: `grant_ref_id` есть, `grant_id` нет в обеих БД; Payload-поле называется `grantRef` (в типе — `grantRef`), поля `grant` нет; JSON-ключ остаётся `grantId` и содержит id строки лота; оба job-enum label sets совпадают полностью, а one-label non-`order-refund` drift падает. N-1 compatibility проверяется TC-017-347.
- **Post-conditions**: удалить scratch-БД.

### DT-02 · Snapshot расчёта визитами при создании брони (FR-1702)

- **Traceability**: FR-1702, FR-1709 · T005, T006, T032, T047 · `tests/int/memberships-settlement.int.spec.ts`
- **Technique**: Decision Table (тип клиента × баланс)
- **Pre-conditions**: FX-DB-TEST, `S-IN`, FX-PLAN; у CLIENT-A лот `L-30`, у CLIENT-B лотов нет.
- **Execution Steps**: `createBooking` FULL_PREPAYMENT `S-IN` на `D` 10:00 с `customerEmail` из строки; прочитать `slot_reservations.settlement_json`, `orders.amount`, строки `credit_ledger`.
- **Post-conditions**: `cleanupSeedData`; удалить ledger-строки CLIENT-A/B.

| TC | Клиент | Expected Result | Tier · P · Type |
| :--- | :--- | :--- | :--- |
| TC-017-014 | CLIENT-A, баланс 5 | `settlement_json.clientId` = id CLIENT-A; `restoreGeneration = 0`; `coveredByCredit[0] = {productId: S-IN, creditsCount: 1, lots: [{grantId: L-30, membershipId: <actual L-30 membership>, units: 1, expiresAt: T0+30д}]}`; `orders.amount = 0`; 1 строка `consume` | Smoke · P0 · Functional |
| TC-017-015 | гость `guest-017@example.test` | `settlement_json = {"applied": false, "guest": true}`; `orders.amount = 5000`; 0 строк ledger | Sanity · P1 · Negative |
| TC-017-016 | CLIENT-B, баланс 0 | `coveredByCredit = []`, `chargeable = [{productId: S-IN, finalMinor: 5000}]`; `orders.amount = 5000`; 0 строк `consume` | Sanity · P1 · Boundary |

### TC-017-017: `settlementJson` нельзя изменить через REST

- **Traceability**: FR-1702 · T005
- **Tier / Priority / Type / Technique**: Regression / P1 / Security / Error Guessing (запись в read-only поле)
- **Pre-conditions**: бронь из TC-017-014 (своя фикстура); сессия OWNER.
- **Test Data**: `PATCH /api/slot-reservations/<id>` с телом `{ "settlementJson": { "clientId": 999 } }`.
- **Execution Steps**: 1) отправить PATCH; 2) прочитать `settlement_json` SQL-запросом.
- **Expected Result**: ответ 200 (Payload молча отбрасывает поле с `update: () => false`); `settlement_json` побайтно равен значению до запроса.
- **Post-conditions**: `cleanupSeedData`.

### TC-017-018: ST-02 — жизненный цикл snapshot

- **Traceability**: FR-1702, FR-1709, FR-1723 · T005, T032, T077
- **Tier / Priority / Type / Technique**: Regression / P1 / Functional / State Transition
- **Pre-conditions**: CLIENT-A с лотом `L-30`; `S-IN`.
- **Test Data**: переходы NULL → WRITTEN (`createBooking`) → READ (`cancelBooking` до cutoff) → PURGED (`runGdprPurge`, `now = end_time + 91 д`).
- **Execution Steps**: выполнить переходы по очереди, после каждого прочитать `settlement_json` и баланс.
- **Expected Result**: WRITTEN — `clientId` и `lots` заполнены; READ — restore +1 (использован `clientId` из snapshot), баланс 5; PURGED — ключа `clientId` нет, `coveredByCredit` сохранён, строки `credit_ledger` не тронуты.
- **Post-conditions**: `cleanupSeedData`.

---

## 2. Вебхуки Stripe и денежный путь (FR-1704..FR-1708, NFR-1707)

### DT-03 · Событие Stripe × `orders.status` (FR-1704; data-model §5.2)

- **Traceability**: FR-1704, FR-1707 · T015, T017, T025 · `tests/int/payments-webhooks.int.spec.ts` · SC-002
- **Technique**: Decision Table (все правила матрицы §5.2)
- **Pre-conditions**: FX-DB-TEST, `S-IN`, FX-STRIPE. Бронь создаётся `createBooking` (FULL_PREPAYMENT, 5000 USD, `pi_017_<nn>`), затем заказ и бронь переводятся SQL-фикстурой в статусы из колонки «До».
- **Execution Steps**: 1) `applyGatewayEvent({ provider: 'STRIPE', eventId, providerRef: pi, eventType, amountMinor: 5000, currency: 'USD', amountRefundedMinor })`; 2) прочитать `orders.status`, `slot_reservations.status`, последнюю строку `payment_events`, новые `audit_events`.
- **Post-conditions**: `cleanupSeedData`; удалить `inbox_events` с `provider_ref LIKE 'evt_017_%'`.

| TC | Событие | Заказ / бронь до | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-017-019 | `payment_intent.succeeded` `evt_017_19` | `processing` / `HELD` | бронь `BOOKED`, заказ `completed`; `payment_events.status = 'PROCESSED'`; inbox `provider_ref = 'evt_017_19'` | SC-002 | Smoke · P0 · Functional |
| TC-017-020 | `payment_intent.payment_failed` `evt_017_20a`, затем `succeeded` `evt_017_20b` (тот же `pi`), слот свободен | `processing` / `HELD` | после `20a`: `cancelled` / `RELEASED`; `20b` не дедуплицирован (2 строки inbox), бронь `BOOKED`, заказ `completed` | US2-AC2 | Smoke · P0 · Functional |
| TC-017-021 | `charge.refunded` `evt_017_21a` (5000), затем `succeeded` `evt_017_21b` | `cancelled` / `RELEASED` | после `21a`: `refunded`; после `21b`: заказ `refunded`, бронь `RELEASED`, `payment_events.status = 'IGNORED_ORDER_STATE:refunded'`, `audit_events` `payment.alert` +1 | US2-AC7, EDGE-07 | Smoke · P0 · Negative |
| TC-017-022 | `succeeded` | `refund_requested` / `RELEASED` | без мутаций; `IGNORED_ORDER_STATE:refund_requested`; `payment.alert` +1 | EDGE-07 | Regression · P1 · Negative |
| TC-017-023 | `succeeded` | `refund_failed` / `RELEASED` | без мутаций; `IGNORED_ORDER_STATE:refund_failed`; `payment.alert` +1 | EDGE-07 | Regression · P1 · Negative |
| TC-017-024 | `succeeded` | `refund_rejected` / `BOOKED` | без мутаций; `IGNORED_ORDER_STATE:refund_rejected`; `payment.alert` +1 | EDGE-07 | Regression · P1 · Negative |
| TC-017-025 | `succeeded` | `paid_requires_resolution` / `RELEASED` | без мутаций; `IGNORED_ORDER_STATE:paid_requires_resolution`; `payment.alert` +1 | EDGE-07 | Regression · P1 · Negative |
| TC-017-026 | `succeeded` `evt_017_26` (новый id; прежняя обработка под legacy-ключом `pi_017_26` в inbox) | `completed` / `BOOKED` | без мутаций, ответ 200; `payment.alert` не пишется | EDGE-08 | Sanity · P1 · Negative |
| TC-017-027 | `payment_intent.payment_failed` | `processing` / `HELD` (1 визит из `L-30`, корзина `[S-IN, ADD-2]`) | бронь `RELEASED`, заказ `cancelled`; restore +1 в `L-30` (`source_ref = booking:res<id>:restore:g0:p0:lot<L-30>`) | US3-AC4, FR-1709 | Sanity · P0 · Functional |
| TC-017-028 | `payment_intent.payment_failed` | `completed` / `BOOKED` | без мутаций; 0 строк restore | — | Regression · P1 · Negative |
| TC-017-029 | `succeeded` `evt_017_29a`, затем `charge.refunded` `evt_017_29b` (`amount_refunded = 5000`) | `completed` / `BOOKED`, будущая услуга, 1 визит из `L-30` | после `29a`: `BOOKED` / `completed`; `29b` не дедуплицирован (2 строки inbox), атомарно: бронь `RELEASED`, заказ `refunded`, `hold_expires_at IS NULL`, restore +1 в `L-30` (`grant_ref_id = L-30`), `payment_events.status = 'PROCESSED'`, `audit_events` `payment.refund.settled` +1; при повторе `29b` ещё один release/restore не происходит | US2-AC1, EDGE-10, QODER-F09 | Smoke · P0 · Functional |
| TC-017-030 | `charge.refunded` 5000 | `refund_rejected` / `BOOKED`, услуга уже оказана в прошлом | `refunded` (Stripe — источник истины); историческая бронь не переписывается в будущий `RELEASED`, restore не создаётся; `payment.alert` с `reason: 'POST_SERVICE_REFUND_REVIEW'` +1, чтобы владелец проверил компенсацию/оказанную услугу | US2-AC1, EDGE-10, QODER-F09, QODER-F16 | Sanity · P1 · Negative |
| TC-017-031 | `charge.refunded` 5000, `evt_017_31b`; FX-FAULT бросает `XX000` на restore внутри refund-trx | будущая активная бронь | вся refund-trx откачена: заказ сохраняет прежний статус, бронь остаётся активной, `hold_expires_at` не очищен, 0 строк restore; inbox/payment/audit refund не закоммичены. Повтор без FX-FAULT завершает refund атомарно | US2-AC1, EDGE-10 | Regression · P2 · Negative |
| TC-017-032 | `charge.refunded`, `amount_refunded = 2500` | `completed` / `BOOKED` | статус `completed`; `payment_events.status = 'PARTIAL_REFUND:2500/5000'`; `payment.alert` с `reason: 'PARTIAL_REFUND'` | — | Sanity · P1 · Negative |

### BVA-01 · `amount_refunded` против суммы заказа 5000 (FR-1704, 7 точек)

- **Traceability**: FR-1704 · T017, T025
- **Technique**: BVA, домен значимых возвратов [1; 5000]. NOMINAL (2500) = TC-017-032, MAX (5000) = TC-017-029.
- **Pre-conditions / Steps / Post**: как в DT-03; заказ `completed`, бронь `BOOKED`; событие `charge.refunded`.

| TC | Точка: `amount_refunded` | Expected Result | Tier · P · Type |
| :--- | :--- | :--- | :--- |
| TC-017-033 | MIN−1: 0 | `completed`; `PARTIAL_REFUND:0/5000`; alert | Regression · P2 · Boundary |
| TC-017-034 | MIN: 1 | `completed`; `PARTIAL_REFUND:1/5000` | Regression · P2 · Boundary |
| TC-017-035 | MIN+1: 2 | `completed`; `PARTIAL_REFUND:2/5000` | Regression · P3 · Boundary |
| TC-017-036 | MAX−1: 4999 | `completed`; `PARTIAL_REFUND:4999/5000` | Sanity · P1 · Boundary |
| TC-017-037 | MAX+1: 5001 | retryable `5xx AMOUNT_MISMATCH`; 0 `package_refund_markers` rows, 0 revoke/release/grant mutation; order/reservation/ledger unchanged | Regression · P2 · Boundary |

### TC-017-038: Повтор того же `event.id` дедуплицируется

- **Traceability**: FR-1704, NFR-1704 · T015, T024 · переписанный `tests/int/prepaid-booking.int.spec.ts:185-194` (trace-комментарий FR-1704)
- **Tier / Priority / Type / Technique**: Smoke / P0 / Negative / Error Guessing
- **Pre-conditions**: бронь `HELD`, заказ `processing`, `pi_017_38`.
- **Test Data**: `payment_intent.succeeded`, `eventId = evt_017_38`, 5000 USD — дважды.
- **Execution Steps**: 1) первая доставка; 2) вторая доставка с тем же `eventId`.
- **Expected Result**: 2-й вызов → `{ deduped: true, outcome: 'ignored' }`; в `inbox_events` ровно 1 строка `evt_017_38`; число строк `payment_events` по `pi_017_38` после 2-го вызова не выросло.
- **Post-conditions**: `cleanupSeedData`.

### TC-017-039: Возврат пришёл раньше `succeeded` — заказ остаётся `refunded`, будущая бронь освобождена сразу

- **Traceability**: FR-1704 · T015, T017, T025, T033 · US2-AC1, US2-AC7, SC-002, EDGE-07, EDGE-10
- **Tier / Priority / Type / Technique**: Sanity / P0 / Negative / State Transition (out-of-order: `processing → refunded`, запрещённый `refunded → completed`, `holdSweep` на `refunded`)
- **Pre-conditions**: бронь `HELD` (`hold_expires_at = T0 + 15 мин`), заказ `processing`, `pi_017_39`.
- **Test Data**: `charge.refunded` `evt_017_39b` (5000) → `succeeded` `evt_017_39a` → `holdSweep(now = T0 + 16 мин)`.
- **Execution Steps**: доставить события в указанном порядке, затем запустить holdSweep.
- **Expected Result**: после refund — `refunded`, бронь сразу `RELEASED`, `hold_expires_at IS NULL`; после `succeeded` — заказ `refunded`, бронь не `BOOKED`, `IGNORED_ORDER_STATE:refunded`, `payment.alert` +1; после holdSweep — состояние не меняется.
- **Post-conditions**: `cleanupSeedData`.

### TC-017-040: Claim в inbox откатывается вместе с транзакцией

- **Traceability**: FR-1704 · T015, T025
- **Tier / Priority / Type / Technique**: Regression / P1 / Negative / Error Guessing (fault injection)
- **Pre-conditions**: бронь `HELD`, заказ `processing`, `pi_017_40`; FX-FAULT бросает `XX000` на `UPDATE slot_reservations` подтверждения.
- **Test Data**: `succeeded` `evt_017_40`.
- **Execution Steps**: 1) доставка с FX-FAULT; 2) `SELECT count(*) FROM inbox_events WHERE provider_ref = 'evt_017_40'`; 3) повторная доставка без FX-FAULT.
- **Expected Result**: 1) promise rejected (route вернул бы 5xx); 2) 0 строк, заказ `processing`; 3) бронь `BOOKED`, заказ `completed`, 1 строка inbox.
- **Post-conditions**: `cleanupSeedData`.

### EP-01 · Паттерны доставки событий пакета (FR-1705)

- **Traceability**: FR-1705 · T016, T020, T025 · US2-AC3, SC-002
- **Technique**: Equivalence Partitioning (набор и порядок событий)
- **Pre-conditions**: CLIENT-A без членств; FX-PLAN `V2`; metadata `{ kind: 'membership_purchase', planVersionId: V2, clientId: CLIENT-A }`.
- **Execution Steps**: доставить события строки через `dispatchStripeEvent` (`webhookHandlers.ts`); посчитать `credit_ledger` (`type = 'grant'`, `source_ref = 'order:<pi>'`) и `memberships` (CLIENT-A, `V2`).
- **Post-conditions**: удалить членства и ledger CLIENT-A; `inbox_events` с `provider_ref LIKE 'pkg:%017%'`.

| TC | События | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-041 | только `checkout.session.completed` (`session.payment_intent = { id: pi_017_41 }`, expanded object) | 1 grant (amount 5, `source_ref = order:pi_017_41`), 1 membership; inbox `pkg:pi_017_41` | US2-AC3 | Sanity · P1 · Functional |
| TC-017-042 | только `payment_intent.succeeded` (`pi_017_42`, metadata пакета) | 1 grant + 1 membership | US2-AC3 | Sanity · P1 · Functional |
| TC-017-043 | session → PI (один `pi_017_43`) | 1 grant + 1 membership | US2-AC3 | Smoke · P0 · Negative |
| TC-017-044 | PI → session | 1 grant + 1 membership | US2-AC3 | Sanity · P0 · Negative |
| TC-017-045 | session ×3 + PI ×3 (6 разных `event.id`) | 1 grant + 1 membership; баланс 5 | US2-AC3 | Regression · P1 · Negative |
| TC-017-046 | session ‖ PI параллельно (`Promise.all`) | 1 grant + 1 membership; `23505` наружу не выходит | US2-AC3 | Sanity · P1 · Negative |
| TC-017-047 | session с `payment_intent = null` | retryable outcome (route → 5xx), fulfillment не выполнен: 0 grant + 0 membership; fallback `pkg:<session_id>` запрещён; claim/изменения откатываются, событие остаётся доступным для ретрая; владельцу уходит PII-free alert `package-pi-missing` без ПДн. После появления канонического PI повтор даёт ровно 1 grant + 1 membership | US2-AC4, EDGE-13, QODER-F06, QODER-F16 | Sanity · P0 · Negative (EG) |

### EP-02 · `NODE_ENV` × `E2E_GATEWAY` (FR-1706)

- **Traceability**: FR-1706 · T021, T023, T026 · US2-AC5
- **Technique**: Equivalence Partitioning
- **Pre-conditions**: переменные окружения строки; `vi.resetModules()` перед каждой строкой.
- **Execution Steps**: 1) `await register()` из `src/instrumentation.ts` (кроме строки 049); 2) `await import('@/lib/payments/stripeGateway')`.
- **Post-conditions**: восстановить `process.env`.

| TC | Окружение | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-048 | `production` + `fake`, `register()` | throw; сообщение содержит `E2E_GATEWAY=fake` и `production`; сервер не стартует | US2-AC5 | Smoke · P0 · Security |
| TC-017-049 | `production` + `fake`, прямой импорт `stripeGateway` без `register()` | throw при инициализации gateway | US2-AC5 | Sanity · P0 · Security |
| TC-017-050 | `production`, `E2E_GATEWAY` не задан | `register()` успешен; выбран реальный Stripe-gateway | — | Sanity · P1 · Functional |
| TC-017-051 | `development` + `fake` | успешно; активен fake-gateway (E2E не затронут) | — | Regression · P2 · Functional |
| TC-017-052 | `production` + `E2E_GATEWAY=FAKE` | fake не активируется; выбран реальный gateway | — | Regression · P2 · Security (EG) |

### BVA-02 · Буферы при поздней оплате (FR-1707, 3 точки на границу)

- **Traceability**: FR-1707, NFR-1707 · T018, T025 · US2-AC2, EDGE-07
- **Technique**: BVA (зазор до буфера 15 мин: 14 / 15 / 16)
- **Pre-conditions**: бронь R `S-BUF` на `D` 10:00–11:00 (буферы 15/15), `pi_017_<nn>`; hold истёк → R `RELEASED`, заказ `cancelled`. Конкурирующая бронь B (`S-IN`, `BOOKED`) на том же ресурсе вставлена SQL-фикстурой (минуя сетку слотов) на время из строки.
- **Execution Steps**: `succeeded` (5000) для R; прочитать статусы R и заказа.
- **Post-conditions**: `cleanupSeedData`.

| TC | B | Expected Result | Tier · P · Type |
| :--- | :--- | :--- | :--- |
| TC-017-053 | 11:14–12:14 (зазор 14) | заказ `paid_requires_resolution`, R `RELEASED`, `payment.alert` +1 | Sanity · P0 · Boundary |
| TC-017-054 | 11:15–12:15 (зазор 15) | R `BOOKED`, заказ `completed` | Sanity · P1 · Boundary |
| TC-017-055 | 11:16–12:16 (зазор 16) | R `BOOKED` | Regression · P2 · Boundary |
| TC-017-056 | 08:46–09:46 (зазор до R 14) | `paid_requires_resolution` | Regression · P1 · Boundary |
| TC-017-057 | 08:45–09:45 (зазор 15) | R `BOOKED` | Regression · P2 · Boundary |

### TC-017-058: Поздняя оплата на занятый слот → `paid_requires_resolution`

- **Traceability**: FR-1707 · T018, T025 · US2-AC2 (ветка «слот занят»)
- **Tier / Priority / Type / Technique**: Sanity / P0 / Negative / Error Guessing
- **Pre-conditions**: R (`S-IN`, `D` 10:00–11:00) `RELEASED` / заказ `cancelled` после `payment_failed` `evt_017_58a`; B (`S-IN`, `D` 10:00–11:00) `BOOKED`.
- **Test Data**: `succeeded` `evt_017_58b`, 5000 USD.
- **Execution Steps**: доставить событие; прочитать R, заказ, `audit_events`.
- **Expected Result**: заказ `paid_requires_resolution`; R `RELEASED`; B не изменена; ответ без исключения (route → 200); `payment.alert` +1 и owner email `payment.paid_requires_resolution` без ПДн.
- **Post-conditions**: `cleanupSeedData`.

### TC-017-059: Реальная конкурентная вставка вызывает `23P01`; SAVEPOINT сохраняет resolution/inbox

- **Traceability**: FR-1707, FR-1704 · T018 · US2-AC2, EDGE-14, QODER-F07
- **Tier / Priority / Type / Technique**: Sanity / P0 / Negative / Concurrency (реальный PostgreSQL, без FX-FAULT)
- **Pre-conditions**: R `RELEASED` / `cancelled`, слот свободен; две независимые DB-транзакции A (webhook) и B (конкурент).
- **Test Data**: B вставляет пересекающуюся `BOOKED`-бронь и держит транзакцию незакоммиченной; A доставляет `succeeded` `evt_017_59`; после начала блокировки A B коммитит.
- **Execution Steps**: 1) начать B и дождаться завершения INSERT; 2) запустить A; 3) зафиксировать реальный SQLSTATE `23P01` на UPDATE A; 4) проверить, что UPDATE обёрнут в SAVEPOINT и после `ROLLBACK TO SAVEPOINT` выполняются запись `paid_requires_resolution`, `payment.alert`, resolution audit и inbox claim; 5) закоммитить A.
- **Expected Result**: исключение `23P01` реально возникло и поглощено только границей SAVEPOINT; наружу route отдаёт 200 (событие обработано в resolution); заказ `paid_requires_resolution`, R `RELEASED`, B `BOOKED`; inbox `evt_017_59`, resolution/inbox и audit присутствуют в committed state; все tentative consume/allocation/generation/snapshot/reservation writes откачены, частичных денежных/кредитных строк нет.
- **Post-conditions**: `cleanupSeedData`.

### TC-017-060: Проигранный CAS перечитывает бронь и уходит в позднюю ветку

- **Traceability**: FR-1707 · T018
- **Tier / Priority / Type / Technique**: Regression / P1 / Negative / Error Guessing (гонка через latch)
- **Pre-conditions**: гостевая бронь `S-IN` `HELD` / `processing`, `pi_017_60`; FX-FAULT держит latch после чтения строки брони и до CAS.
- **Test Data**: `succeeded` `evt_017_60`; параллельно `holdSweep` (`now = hold_expires_at + 1 мин`).
- **Execution Steps**: 1) запустить доставку (ждёт latch); 2) выполнить holdSweep до конца (R → `RELEASED`); 3) отпустить latch.
- **Expected Result**: нет `GATEWAY_CAS_RETRY`; поздняя ветка: lock ресурса → слот свободен → R `BOOKED`, заказ `completed`.
- **Post-conditions**: `cleanupSeedData`.

### TC-017-061: Две поздние оплаты на один слот — ровно одна побеждает

- **Traceability**: FR-1707, NFR-1707 · T012, T018
- **Tier / Priority / Type / Technique**: Sanity / P0 / Negative / Error Guessing (конкурентность)
- **Pre-conditions**: R1 и R2 (`S-IN`, один ресурс, `D` 10:00–11:00) — обе `RELEASED` / `cancelled`; слот свободен.
- **Test Data**: `Promise.all([succeeded evt_017_61a → R1, succeeded evt_017_61b → R2])`.
- **Execution Steps**: доставить параллельно.
- **Expected Result**: ровно одна бронь `BOOKED` + `completed`, другая — заказ `paid_requires_resolution`; ни одного `23P01`/500 наружу.
- **Post-conditions**: `cleanupSeedData`.

### BVA-03 · Повторное списание визитов при поздней оплате (FR-1707, US3-AC8)

- **Traceability**: FR-1707, FR-1709, FR-1712 · T019, T047 · US3-AC8, EDGE-05
- **Technique**: BVA по балансу B для n = 2 покрытых позиций
- **Pre-conditions**: CLIENT-A, лот `L-30` ровно с 2 ед.; корзина `[S-IN, ADD-1, ADD-2]`, где `ADD-2` идёт наличными через ограничение лота (p0, p1 покрыты, p2 = 1500, `pi_017_<nn>`); hold истёк → `RELEASED`, restore 2. Баланс B выставляется фикстурой (`consume` с `source_ref = test:drain:<n>` или доп. `grant`).
- **Execution Steps**: `succeeded` (1500 USD) для брони; прочитать бронь, заказ, строки `consume` с `source_ref LIKE 'booking:res<id>:late:%'`, баланс.
- **Post-conditions**: `cleanupSeedData`; удалить ledger CLIENT-A.

| TC | B | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-062 | 0 | `paid_requires_resolution`; 0 строк `:late:`; бронь `RELEASED` | US3-AC8 | Regression · P2 · Boundary |
| TC-017-063 | 1 (n − 1) | `paid_requires_resolution`; 0 строк `:late:` (никакого частичного списания) | US3-AC8 | Sanity · P0 · Boundary |
| TC-017-064 | 2 (n) | строка `consume` amount −2 `booking:res<id>:late:g1:lot<L-30>`; бронь `BOOKED`, заказ `completed`; баланс 0; `restoreGeneration = 1` после атомарного re-consume | US3-AC8 | Sanity · P0 · Boundary |
| TC-017-065 | 3 (n + 1) | бронь `BOOKED`; баланс 1 | US3-AC8 | Regression · P2 · Boundary |

### TC-017-066: Durable admission/reject barrier отдельно от post-commit worker outcome

- **Traceability**: FR-1708, NFR-1707 · T012, T022, T026 · US2-AC6, US2-AC8
- **Tier / Priority / Type / Technique**: Smoke / P0 / Negative / Error Guessing (конкурентность)
- **Pre-conditions**: заказ `refund_requested` (5000, `pi_017_66`); worker создан после commit, но fake `createRefund` удерживается latch до provider I/O.
- **Test Data**: `resolveRefundRequest(approve)`, затем `resolveRefundRequest(reject)`; отдельный post-commit worker с тем же `attemptId`/job/key.
- **Execution Steps**: 1) запустить approve и дождаться commit admission; 2) пока worker заблокирован до Stripe, вызвать reject и замерить возврат; 3) проверить `orders.refund_attempt_id`, `payment_events(refund.attempt.admitted)`, единственный `order-refund` job и 0 provider calls; 4) отпустить latch и отдельно проверить post-commit worker outcome.
- **Expected Result (admission/reject)**: reject возвращает `ALREADY_RESOLVED` до завершения provider I/O; durable attempt/job/admission уже committed, второй attempt/job не создан. **Expected Result (worker outcome)**: только post-commit worker вызывает Stripe 1 раз с persisted `refund-<orderId>:<attemptId>` и timeout ≤10 s, затем expected-attempt CAS даёт `refunded`; итоговый статус не `refund_rejected`. Admission и provider outcome являются двумя разными оракулами.
- **Post-conditions**: `cleanupSeedData`.

### TC-017-067: Reject первым — approve не вызывает Stripe

- **Traceability**: FR-1708 · T022, T026 · US2-AC6
- **Tier / Priority / Type / Technique**: Sanity / P0 / Negative / Error Guessing
- **Pre-conditions**: заказ `refund_requested` (5000, `pi_017_67`).
- **Test Data**: reject, затем approve.
- **Execution Steps**: выполнить последовательно.
- **Expected Result**: статус `refund_rejected`; approve → `ALREADY_RESOLVED`; 0 вызовов `createRefund`.
- **Post-conditions**: `cleanupSeedData`.

### EP-03 · Исходы Stripe-рефанда (FR-1708)

- **Traceability**: FR-1708, FR-1704 · T021, T022, T026 · US2-AC8, EDGE-09
- **Technique**: Equivalence Partitioning (исход вызова Stripe × статус заказа)
- **Pre-conditions**: заказ (5000, `pi_017_<nn>`) в статусе из строки (SQL-фикстура); fake `createRefund` ведёт себя по строке.
- **Execution Steps**: выполнить действие строки; прочитать `orders.status` и журнал вызовов `createRefund`.
- **Post-conditions**: `cleanupSeedData`.

| TC | Статус до · действие | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-068 | `refund_requested` · approve, identity-matched `{status:'succeeded', amount:5000, currency:'usd'}` при charge 5000 USD | `refunded`; `createRefund` вызван 1 раз post-commit с persisted `idempotencyKey='refund-<orderId>:<attemptId>'`, metadata attempt/generation/key и timeout ≤10 000 мс | US2-AC8 | Sanity · P1 · Functional |
| TC-017-069 | `refund_requested` · approve, transport timeout/`StripeConnectionError` без свежего provider evidence | остаётся `refund_requested` с тем же `refund_attempt_id`; barrier retained; owner email/reconcile, новый create запрещён; не `refund_failed` | US2-AC8, EDGE-09/33, QODER-F16 | Sanity · P0 · Negative |
| TC-017-070 | `refund_failed` · reject | `ALREADY_RESOLVED`; статус `refund_failed`; retry approve проверяется отдельно TC-017-335 | US2-AC8, EDGE-09, QODER-F08 | Sanity · P1 · Negative |
| TC-017-071 | `refund_failed` (успешная оплата ранее обработана событием `evt_017_71a`) · `charge.refunded` `evt_017_71b` 5000 | `refunded`; в inbox 2 строки (`71a`, `71b`); `order.money_dispute_resolved` и PII-free owner notice о завершённом refund | US2-AC8, EDGE-09, QODER-F16 | Sanity · P1 · Functional |
| TC-017-072 | `refund_requested` · approve, cached `StripeInvalidRequestError` (`amount_too_large`) без identity-matched terminal `failed`/`canceled` evidence | unknown/ambiguous: остаётся `refund_requested` с attempt barrier; alert + reconciliation; cached error сам по себе не переводит в `refund_failed` и не разрешает retry/create | US2-AC8, EDGE-33/34 | Regression · P2 · Negative |
| TC-017-073 | `refund_requested` · approve дважды подряд | 2-й → `ALREADY_RESOLVED`; `createRefund` вызван 1 раз post-commit | US2-AC8 | Regression · P1 · Negative |

### TC-017-074: `40P01` на пользовательском запросе → `409 CONFLICT` без частичной записи

- **Traceability**: NFR-1707 · T012 · EDGE-21
- **Tier / Priority / Type / Technique**: Sanity / P1 / Negative / Error Guessing (fault injection)
- **Pre-conditions**: CLIENT-A, бронь `S-IN` `BOOKED` с 1 визитом из `L-30`, start = `D` 10:00; FX-FAULT бросает `{ code: '40P01' }` на `UPDATE orders` внутри `cancelBooking`.
- **Test Data**: `POST /api/booking/<id>/cancel` с валидным `cancelToken`.
- **Execution Steps**: отправить запрос; прочитать бронь, заказ, ledger.
- **Expected Result**: `409 { "error": "CONFLICT" }`; бронь `BOOKED`, `schedule_version` прежний; заказ прежний; 0 строк restore.
- **Post-conditions**: `cleanupSeedData`.

### TC-017-075: `40P01` в обработке вебхука → 5xx, событие доступно для ретрая

- **Traceability**: NFR-1707, FR-1704 · T012, T015 · EDGE-21
- **Tier / Priority / Type / Technique**: Regression / P1 / Negative / Error Guessing (fault injection)
- **Pre-conditions**: бронь `HELD` / `processing`, `pi_017_75`; FX-FAULT бросает `40P01` на первом `UPDATE slot_reservations`.
- **Test Data**: `succeeded` `evt_017_75` через route `POST /api/payments/stripe/webhooks` (тестовая подпись).
- **Execution Steps**: 1) доставка с FX-FAULT; 2) повторная доставка без FX-FAULT.
- **Expected Result**: 1) HTTP 500; 0 строк inbox `evt_017_75`; 2) HTTP 200, бронь `BOOKED`.
- **Post-conditions**: `cleanupSeedData`.

### TC-017-076: Стресс глобального порядка блокировок

- **Traceability**: NFR-1707, FR-1709, FR-1712 · T012, T028, T030 · EDGE-03, SC-003
- **Tier / Priority / Type / Technique**: Regression / P1 / Negative / Error Guessing (конкурентность)
- **Pre-conditions**: CLIENT-A, лоты `L-30` и `L-exp`; 20 броней `S-IN` с покрытием (разные слоты `D` … `D + 19`).
- **Test Data**: 20 итераций `Promise.all([cancelBooking(R_i), runExpirySweep(now = T0), createBooking(новый слот, CLIENT-A)])`.
- **Execution Steps**: выполнить итерации; собрать ошибки; проверить SC-003 по каждому лоту.
- **Expected Result**: 0 ошибок `40P01`; для каждого лота `remaining(L) ≥ 0`; `remaining(L-exp) = 0` после свипа.
- **Post-conditions**: `cleanupSeedData`; удалить ledger CLIENT-A.

### TC-017-077: Отмена брони с заказом `refunded` не перетирает статус

- **Traceability**: FR-1704 · T017, T033
- **Tier / Priority / Type / Technique**: Regression / P1 / Negative / Error Guessing
- **Pre-conditions**: бронь `S-IN` `BOOKED` (start = `D` 10:00), заказ `refunded` (возврат из Stripe Dashboard уже обработан).
- **Test Data**: `POST /api/booking/<id>/cancel` до cutoff.
- **Execution Steps**: отменить; прочитать заказ.
- **Expected Result**: бронь `RELEASED`; заказ остаётся `refunded`.
- **Post-conditions**: `cleanupSeedData`.

---

## 3. Визиты: ledger, settlement, бронь за визиты (FR-1709..FR-1712, FR-1715)

### DT-04 · Точка освобождения × состояние лота (FR-1709)

- **Traceability**: FR-1709, FR-1711 · T027, T028, T032, T033, T046, T047 · `tests/int/memberships-ledger.int.spec.ts`, `tests/int/memberships-settlement.int.spec.ts`
- **Technique**: Decision Table, попарное покрытие: 6 точек освобождения × лот «живёт ≥ 7 д» и 3 состояния лота × точка P4. Точка P3 (`payment_failed`) — TC-017-027.
- **Pre-conditions**: CLIENT-A, лот из колонки; бронь с 1 покрытым визитом: `S-IN`, либо `S-OUT` для P5, либо `[S-IN, ADD-2]` с наличным остатком 1500 для P1/P2. Start = `D` 10:00. Для истёкших лотов бронь создаётся, пока лот жив, затем фикстура `UPDATE credit_ledger SET expires_at = <значение> WHERE id = <лот>`; для `L-burned` дополнительно `runExpirySweep(now = T0)`.
- **Execution Steps**: 1) создать бронь; 2) выполнить освобождение (`now = T0`; для P4/P6 start ≥ T0 + 3 ч + 1 мин); 3) прочитать строки `credit_ledger` с `source_ref LIKE 'booking:res<id>:restore:%'` и `availableBalance(CLIENT-A, now = T0)`; 4) создать новую бронь `S-IN` и проверить, что списана восстановленная единица.
- **Expected (общее)**: live eligible lot — ровно 1 restore и spendable delta +1; revoked package — standalone restore + immediate expire, delta 0 (TC-017-357/362/363); cutoff-ineligible paid release — restore не создаётся, delta 0 (TC-017-098/099). Для live-ветки шаг 4 списывает восстановленную единицу (FIFO по `expires_at`); revoked/cutoff ветки не увеличивают доступный баланс.
- **Post-conditions**: `cleanupSeedData`; удалить ledger CLIENT-A.

| TC | Точка освобождения | Лот | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-017-078 | P1 `holdSweep` (`now = hold_expires_at + 1 мин`) | `L-30` | restore `grant_ref_id = L-30`, `source_ref = booking:res<id>:restore:g0:p0:lot<L-30>`; заказ `cancelled` | US3-AC4 | Sanity · P0 · Functional |
| TC-017-079 | P2 `releaseAfterPaymentInitFailure` (fake `createPaymentIntent` бросает) | `L-30` | HTTP 502 `PAYMENT_INIT_FAILED`; бронь `RELEASED`; restore +1 | US3-AC4 | Sanity · P0 · Functional |
| TC-017-080 | P4 `cancelBooking` до cutoff | `L-30` | бронь `RELEASED`; restore +1 | US3-AC4 | Smoke · P0 · Functional |
| TC-017-081 | P5 `STAFF_REJECT` (`S-OUT`, `PENDING_APPROVAL`; order `processing`) | `L-30` | бронь `RELEASED`; CAS заказа `processing → cancelled` и restore +1 атомарны | US3-AC4, US3-AC3, FR-1711 | Sanity · P0 · Functional |
| TC-017-082 | P6 `cancelBookingByClientChat` (`c:dec:<orderId>` из чата `7002001`, до cutoff) | `L-30` | бронь `RELEASED`; restore +1 | US3-AC4 | Sanity · P0 · Functional |
| TC-017-083 | P4 | `L-3` (истекает `T0 + 3 д`) | отдельный restore-лот: `type = 'restore'`, `grant_ref_id IS NULL`, `expires_at = T0 + 7 д`, `source_ref = booking:res<id>:restore:g0:p0:lot<L-3>`; `remaining(L-3)` не меняется | US3-AC9, EDGE-02 | Sanity · P0 · Boundary |
| TC-017-084 | P4 | `L-exp` (истёк `T0 − 1 д`, свипа не было) | отдельный restore-лот; `remaining(L-exp)` не растёт | US3-AC9, EDGE-02 | Sanity · P0 · Negative |
| TC-017-085 | P4 | `L-burned` (истёк, строка `expire` есть) | отдельный restore-лот; `remaining(L-burned) = 0` | US3-AC9 | Regression · P1 · Negative |

### BVA-04 · Куда возвращается визит: срок лота против `now + 7 д` (FR-1709, 7 точек)

- **Traceability**: FR-1709 · T028, T046 · US3-AC9, EDGE-02
- **Technique**: BVA, две границы: истечение (`T0`) и порог 7 дней (`T0 + 7 д`). NOMINAL (`T0 + 3 д`) = TC-017-083.
- **Pre-conditions**: CLIENT-B; лот 5 ед., 1 ед. списана `consumeCredits` (`booking:res<R>:p0`), затем `expires_at` лота выставлен в значение строки.
- **Execution Steps**: `restoreCredits({ clientId: CLIENT-B, …, sourceRef: 'booking:res<R>:restore:g0:p0', now: T0 })`; прочитать новую строку `restore`.
- **Post-conditions**: удалить ledger CLIENT-B.

| TC | Точка: `expires_at` лота | Expected Result | Tier · P · Type |
| :--- | :--- | :--- | :--- |
| TC-017-086 | MIN−1: `T0 − 1 с` | отдельный restore-лот, `expires_at = T0 + 7 д` | Regression · P1 · Boundary |
| TC-017-087 | MIN: `T0` | отдельный restore-лот | Regression · P1 · Boundary |
| TC-017-088 | MIN+1: `T0 + 1 с` | отдельный restore-лот | Regression · P2 · Boundary |
| TC-017-089 | MAX−1: `T0 + 7 д − 1 с` | отдельный restore-лот | Sanity · P1 · Boundary |
| TC-017-090 | MAX: `T0 + 7 д` | возврат в лот (`grant_ref_id = лот`) | Sanity · P1 · Boundary |
| TC-017-091 | MAX+1: `T0 + 7 д + 1 с` | возврат в лот | Regression · P2 · Boundary |

### TC-017-092: Двойное освобождение даёт один restore

- **Traceability**: FR-1709 · T028, T033 · US3-AC4
- **Tier / Priority / Type / Technique**: Sanity / P0 / Negative / Error Guessing (конкурентность)
- **Pre-conditions**: CLIENT-A, `L-30`; бронь `[S-IN, ADD-2]` `HELD` (1 визит, `pi_017_92`), `hold_expires_at = T0 − 1 мин`.
- **Test Data**: `Promise.all([holdSweep(now = T0), applyGatewayEvent(payment_failed, evt_017_92)])`.
- **Execution Steps**: выполнить параллельно; прочитать бронь и ledger.
- **Expected Result**: бронь `RELEASED`; ровно 1 строка `booking:res<id>:restore:g0:p0:lot<L-30>`; баланс 5.
- **Post-conditions**: `cleanupSeedData`; удалить ledger CLIENT-A.

### TC-017-093: Restore по позициям при списании из двух лотов

- **Traceability**: FR-1709, FR-1712 · T028, T029
- **Tier / Priority / Type / Technique**: Sanity / P1 / Boundary / BVA (перелив между лотами)
- **Pre-conditions**: CLIENT-A: `L-30` с остатком 1 (4 ед. списаны фикстурой), `L-60` 5 ед.
- **Test Data**: бронь `[S-IN, ADD-1]`, обе позиции покрыты; затем отмена до cutoff.
- **Execution Steps**: создать бронь; прочитать snapshot; отменить; прочитать ledger.
- **Expected Result**: snapshot `p0.lots = [{grantId: L-30, membershipId: <actual L-30 membership>, units: 1}]`, `p1.lots = [{grantId: L-60, membershipId: <actual L-60 membership>, units: 1}]`; restore — 2 строки `…:restore:g0:p0:lot<L-30>` (`grant_ref_id = L-30`) и `…:restore:g0:p1:lot<L-60>` (`grant_ref_id = L-60`); `remaining(L-30) = 1`, `remaining(L-60) = 5`.
- **Post-conditions**: `cleanupSeedData`; удалить ledger CLIENT-A.

### TC-017-094: `restoreBookingCredits` пишет в транзакции вызывающего

- **Traceability**: FR-1709 · T032, T033 · EDGE-04
- **Tier / Priority / Type / Technique**: Sanity / P1 / Negative / Error Guessing
- **Pre-conditions**: CLIENT-A; бронь `S-IN` `BOOKED` с 1 визитом из `L-30`.
- **Test Data**: `db.drizzle.transaction(async (trx) => { await restoreBookingCredits(payload, id, {}, trx); throw new Error('rollback-017') })`.
- **Execution Steps**: выполнить; поймать `rollback-017`; прочитать ledger из отдельного соединения.
- **Expected Result**: 0 строк restore (запись откатилась вместе с внешней транзакцией); баланс 4.
- **Post-conditions**: `cleanupSeedData`; удалить ledger CLIENT-A.

### TC-017-095: Сбой restore внутри отмены — отмена атомарна

- **Traceability**: FR-1709 · T033
- **Tier / Priority / Type / Technique**: Regression / P1 / Negative / Error Guessing (fault injection)
- **Pre-conditions**: CLIENT-A; бронь `S-IN` `BOOKED` с 1 визитом из `L-30`; FX-FAULT бросает `XX000` на `INSERT INTO credit_ledger` (restore) внутри `cancelBooking`.
- **Test Data**: `POST /api/booking/<id>/cancel` с валидным токеном, до cutoff.
- **Execution Steps**: отправить запрос; прочитать бронь и ledger.
- **Expected Result**: HTTP 500 `INTERNAL`; бронь `BOOKED`, `schedule_version` прежний; 0 строк restore; в логе нет `25P02`. Отмена без restore не фиксируется.
- **Post-conditions**: `cleanupSeedData`.

### TC-017-096: После поздней оплаты отмена использует generation 1; `restoreGeneration` долговечен

- **Traceability**: FR-1707, FR-1709 · T019, T028 · SC-003, QODER-F17
- **Tier / Priority / Type / Technique**: Sanity / P0 / Negative / Error Guessing (цикл consume → restore → consume → restore)
- **Pre-conditions**: независимая фикстура повторяет переходы TC-017-064: initial hold release вернул 2 визита с ключом `g0`; late payment re-consumed 2 визита с `booking:res<id>:late:g1:lot<L-30>`; бронь `BOOKED`, start = `D` 10:00, баланс 0; `settlement_json.restoreGeneration = 1`.
- **Test Data**: `POST /api/booking/<id>/cancel` до cutoff.
- **Execution Steps**: отменить; прочитать ledger, баланс и snapshot.
- **Expected Result**: бронь `RELEASED`; restore +2 (баланс 0 → 2) под ключом поколения `g1`, отличным от `g0` первичного освобождения; `settlement_json.coveredByCredit[].lots` указывают на лоты позднего списания; `restoreGeneration` остаётся 1 (отмена его не увеличивает) и переживает restart; для каждого лота `remaining ≥ 0`. Multi-restart/multi-late-consume — TC-017-351.
- **Post-conditions**: `cleanupSeedData`; удалить ledger CLIENT-A.

### BVA-04b · Cutoff отмены для брони за визиты (FR-1709, 3 точки)

- **Traceability**: FR-1709 · T033, T047
- **Technique**: BVA (канон: «до cutoff» ⇔ `now < start − cutoff`, cutoff 3 ч)
- **Pre-conditions**: CLIENT-A; бронь `S-IN` `BOOKED` (start = `D` 10:00) с 1 визитом из `L-30`, заказ `completed`, `amount 0`.
- **Execution Steps**: `cancelBooking(…, now)` со значением строки; прочитать ledger и заказ.
- **Post-conditions**: `cleanupSeedData`; удалить ledger CLIENT-A.

| TC | `now` | Expected Result | Tier · P · Type |
| :--- | :--- | :--- | :--- |
| TC-017-097 | start − 3 ч − 1 с | restore +1; заказ `cancelled` | Regression · P1 · Boundary |
| TC-017-098 | start − 3 ч | restore нет; визит остаётся списанным; заказ `cancelled` | Regression · P1 · Boundary |
| TC-017-099 | start − 3 ч + 1 с | restore нет | Regression · P2 · Boundary |

### TC-017-100: ST-03 — жизненный цикл визита: потратить → вернуть → потратить снова

- **Traceability**: FR-1709, FR-1711 · T028, T034, T046 · US3-AC4
- **Tier / Priority / Type / Technique**: Smoke / P0 / Functional / State Transition
- **Pre-conditions**: CLIENT-B, лот `L-60` с 1 ед. (баланс 1).
- **Test Data**: бронь 1 — `S-IN`, `D` 10:00; бронь 2 — `S-IN`, `D` 12:00.
- **Execution Steps**: 1) создать бронь 1 (`CREDIT_COVERED`); 2) отменить её до cutoff; 3) создать бронь 2.
- **Expected Result**: AVAILABLE → SPENT (баланс 0, бронь 1 `BOOKED`) → AVAILABLE (баланс 1) → SPENT (бронь 2 `BOOKED`, `amount 0`, `grant_ref_id = L-60`); итог по `L-60`: 2 `consume`, 1 `restore`, `remaining = 0`.
- **Post-conditions**: `cleanupSeedData`; удалить ledger CLIENT-B.

### TC-017-101: `SLOT_TAKEN` не съедает визит

- **Traceability**: FR-1710 · T031, T047 · US3-AC2
- **Tier / Priority / Type / Technique**: Smoke / P0 / Negative / Error Guessing
- **Pre-conditions**: CLIENT-A, `L-30` с остатком 1 (баланс 1); слот `S-IN` `D` 10:00 занят `HELD`-бронью гостя.
- **Test Data**: `createBooking` CLIENT-A, `S-IN`, `D` 10:00.
- **Execution Steps**: создать бронь; прочитать баланс и ledger.
- **Expected Result**: `409 SLOT_TAKEN`; баланс 1; 0 строк `consume` с `source_ref LIKE 'booking:res%'` у CLIENT-A. Этот AC — регрессионная проверка конфликта слота; F/B для атомарности FR-1710 — TC-017-102.
- **Post-conditions**: `cleanupSeedData`.

### TC-017-102: Сбой после settlement откатывает списание

- **Traceability**: FR-1710 · T031, T047
- **Tier / Priority / Type / Technique**: Sanity / P0 / Negative / Error Guessing (fault injection)
- **Pre-conditions**: CLIENT-A, `L-30` (баланс 5); FX-FAULT бросает `XX000` на первом SQL после `settleBookingItems` в транзакции `createBooking`.
- **Test Data**: `createBooking` CLIENT-A, `S-IN`, `D` 10:00.
- **Execution Steps**: создать бронь (ожидается ошибка); прочитать ledger из отдельного соединения.
- **Expected Result**: ошибка наружу; 0 строк `consume`; баланс 5; брони и заказа нет.
- **Post-conditions**: `cleanupSeedData`.

### TC-017-103: `reserve = false` ничего не пишет в ledger

- **Traceability**: FR-1710 · T031, T047
- **Tier / Priority / Type / Technique**: Sanity / P1 / Negative / Equivalence Partitioning
- **Pre-conditions**: CLIENT-A, `L-30`; `SELECT count(*) FROM credit_ledger` = N.
- **Test Data**: `resolveSettlement(payload, [S-IN], { clientId: CLIENT-A, reserve: false, sourceRefBase: 'quote:017' })`.
- **Execution Steps**: вызвать; посчитать строки.
- **Expected Result**: `decision.coveredByCredit.length = 1`; число строк ledger = N.
- **Post-conditions**: удалить ledger CLIENT-A.

### TC-017-104: Две параллельные брони на баланс 1 — покрыта ровно одна

- **Traceability**: FR-1710, NFR-1707 · T012, T031 · EDGE-03
- **Tier / Priority / Type / Technique**: Sanity / P1 / Negative / Error Guessing (конкурентность)
- **Pre-conditions**: CLIENT-A, `L-30` с остатком 1.
- **Test Data**: `Promise.all([createBooking(S-IN, D 10:00), createBooking(S-IN, D 14:00)])`.
- **Execution Steps**: выполнить; прочитать заказы и ledger.
- **Expected Result**: одна бронь `amount 0` (`BOOKED`), другая `amount 5000` (`HELD` + PI); 1 строка `consume`; баланс 0, не отрицательный.
- **Post-conditions**: `cleanupSeedData`; удалить ledger CLIENT-A.

### DT-05 · Бронь за визиты: место оказания × покрытие × решение персонала (FR-1711; data-model §5.1)

- **Traceability**: FR-1711 · T011, T034, T035, T047 · `tests/int/memberships-settlement.int.spec.ts` · US3-AC3, EDGE-05, EDGE-06
- **Technique**: Decision Table. Правило «OUT_CALL, полное покрытие, reject» = TC-017-081.
- **Pre-conditions**: CLIENT-A с балансом B из строки (`L-30`); корзина из строки на `D` 10:00.
- **Execution Steps**: `POST /api/booking` (trust-cookie CLIENT-A) или `createBooking`; при необходимости — действие персонала / событие оплаты; прочитать бронь, заказ, ответ, журнал fake gateway.
- **Post-conditions**: `cleanupSeedData`; удалить ledger CLIENT-A.

| TC | Корзина · B · действие | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-105 | `S-IN` (IN_CALL) · 1 | `BOOKED`, `hold_expires_at IS NULL`, заказ `completed`, `amount 0`, `stripe_payment_intent_ref IS NULL`; ответ `paymentMode: 'NONE'` и `settlement.coveredByCredit.length = 1`; `createPaymentIntent` не вызван | US3-AC3, EDGE-06 | Smoke · P0 · Functional |
| TC-017-106 | `S-OUT` (OUT_CALL) · 1 | `PENDING_APPROVAL`, заказ `processing`, без PaymentIntent | US3-AC3 | Smoke · P0 · Functional |
| TC-017-107 | `S-OUT` · 1 · staff approve | `BOOKED`, заказ `completed` | US3-AC3 | Sanity · P0 · Functional |
| TC-017-108 | `[S-IN, ADD-2]` · 1 | `HELD`, PI на 1500, заказ `processing`, `hold_expires_at = created_at + 15 мин` | EDGE-05 | Sanity · P1 · Boundary |
| TC-017-109 | `[S-OUT, ADD-2]` · 1 · `succeeded` 1500 | `BOOKED` (путь cash-prepaid OUT_CALL в 017 не меняется — BL-1701) | — | Regression · P2 · Functional |

### BVA-05 · Баланс B против корзины из 3 позиций (FR-1711, 7 точек)

- **Traceability**: FR-1711, FR-1710 · T034, T047 · US3-AC3
- **Technique**: BVA, домен B ∈ [0; n], n = 3. MIN−1 (B = −1) неприменима: отрицательный баланс невозможен, инвариант проверяет TC-017-133. При n = 3 точки NOMINAL и MAX−1 совпадают (B = 2).
- **Pre-conditions**: CLIENT-A с балансом B (`L-30`, лишнее списано фикстурой); корзина `[S-IN 5000, ADD-1 2000, ADD-2 1500]` (IN_CALL) на `D` 10:00.
- **Execution Steps**: создать бронь; прочитать `orders.amount`, статус брони, журнал gateway, баланс.
- **Post-conditions**: `cleanupSeedData`; удалить ledger CLIENT-A.

| TC | Точка: B | Expected Result | Tier · P · Type |
| :--- | :--- | :--- | :--- |
| TC-017-110 | MIN: 0 | `amount 8500`; `HELD` + PI | Regression · P2 · Boundary |
| TC-017-111 | MIN+1: 1 | `amount 3500` (p0 покрыта); `HELD` + PI | Regression · P2 · Boundary |
| TC-017-112 | NOM = MAX−1: 2 | `amount 1500`; `HELD` + PI | Sanity · P1 · Boundary |
| TC-017-113 | MAX: 3 | `amount 0` → `CREDIT_COVERED` → `BOOKED` / `completed`; PI нет | Sanity · P0 · Boundary |
| TC-017-114 | MAX+1: 4 | `BOOKED`; остаток баланса 1 | Regression · P1 · Boundary |

### ST-04 · FSM-событие `CREDIT_COVERED` (FR-1711)

- **Traceability**: FR-1711 · T011, T034, T047 · `tests/int/booking-fsm.int.spec.ts`, `memberships-settlement.int.spec.ts`
- **Technique**: State Transition (валидные и невалидные переходы)
- **Pre-conditions**: для 115–118 — чистая функция `transitionBookingFsm`; для 119 — брони IN_CALL и OUT_CALL, созданные как в TC-017-105/106 (своя фикстура).
- **Execution Steps**: вызвать переход строки; для 119 запустить `holdSweep(now = created_at + 20 мин)`.
- **Post-conditions**: для 119 — `cleanupSeedData`.

| TC | Состояние + событие | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-115 | `HELD` + `CREDIT_COVERED`, `requiresApproval: false` | ok → `CONFIRMED` (БД `BOOKED`), `holdExpiresAt: null` | — | Sanity · P1 · Functional |
| TC-017-116 | `HELD` + `CREDIT_COVERED`, `requiresApproval: true` | ok → `PENDING_APPROVAL` | — | Sanity · P1 · Functional |
| TC-017-117 | `CONFIRMED` + `CREDIT_COVERED` | reject `Invalid event 'CREDIT_COVERED' for terminal state CONFIRMED` | — | Regression · P2 · Negative |
| TC-017-118 | `PAYMENT_PENDING` + `CREDIT_COVERED` | reject (событие недопустимо) | — | Regression · P2 · Negative |
| TC-017-119 | holdSweep через 20 мин после брони за визиты | 0 освобождений: `BOOKED` и `PENDING_APPROVAL` без изменений, 0 restore | US3-AC3 | Smoke · P0 · Negative |

### TC-017-120: Письмо подтверждения сообщает об оплате визитами

- **Traceability**: FR-1711 · T036
- **Tier / Priority / Type / Technique**: Regression / P2 / Functional / Equivalence Partitioning (ru / en)
- **Pre-conditions**: бронь TC-017-105 (своя фикстура) с локалью `en`; вторая — с `ru`.
- **Test Data**: job `bookingEmail` для обеих броней; stub FX-RESEND.
- **Execution Steps**: запустить job; прочитать тело письма из stub.
- **Expected Result**: en содержит `paid by visits`, ru — `оплачено визитами`; ссылки на оплату нет.
- **Post-conditions**: `cleanupSeedData`.

### TC-017-121: Staff-карточка брони за визиты ставится в очередь один раз

- **Traceability**: FR-1711, FR-1719 · T034, T052
- **Tier / Priority / Type / Technique**: Regression / P2 / Functional / Equivalence Partitioning
- **Pre-conditions**: бронь `S-IN` за визиты (как TC-017-105).
- **Test Data**: `SELECT * FROM telegram_outbox WHERE aggregate_id = '<reservationId>'`.
- **Execution Steps**: создать бронь; прочитать outbox.
- **Expected Result**: ровно 1 строка `sendMessage`; кнопки `s:<approve|reject|complete|blacklist>:<id>:<fp8>`, где `fp8` = первые 8 hex `sha256(resourceId|startISO|endISO)` для слота после перехода.
- **Post-conditions**: `cleanupSeedData`.

### TC-017-122: Остаток меньше минимума Stripe освобождает слот и возвращает визит

- **Traceability**: FR-1709, FR-1711 · T033 · EDGE-05
- **Tier / Priority / Type / Technique**: Extended / P2 / Negative / Error Guessing
- **Pre-conditions**: staging со Stripe test mode; CLIENT-A с 1 визитом; товар `ADD-TINY` (30).
- **Test Data**: корзина `[S-IN, ADD-TINY]` → остаток 30 центов (< $0.50).
- **Execution Steps**: создать бронь через UI; прочитать ответ и ledger.
- **Expected Result**: `502 PAYMENT_INIT_FAILED` (Stripe `amount_too_small`); бронь `RELEASED`; визит восстановлен; клиент видит понятную ошибку, а не 500.
- **Post-conditions**: удалить тестовые брони на staging.

### BVA-06 · Срок лота при expiry-sweep (FR-1712, 3 точки)

- **Traceability**: FR-1712 · T030, T046 · US3-AC5
- **Technique**: BVA (лот жив ⇔ `expires_at > now`)
- **Pagination contract**: `runExpirySweep` использует keyset-pagination с лимитом ≤ 500 и циклом до истощения backlog под одним captured `now`; `slice(0, 500)` после полной материализации запрещён. Regression — TC-017-344 (EDGE-25).
- **Pre-conditions**: CLIENT-B; лот `L-x` 5 ед., 3 списаны (`remaining = 2`), `expires_at` из строки.
- **Execution Steps**: `runExpirySweep(payload, { now: T0 })`; прочитать строки `expire`.
- **Post-conditions**: удалить ledger CLIENT-B.

| TC | `expires_at` | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-123 | `T0 − 1 с` | 1 строка `expire`: amount −2, `grant_ref_id = L-x`, `source_ref = cron:expiry:<CLIENT-B>:<L-x>` | US3-AC5 | Sanity · P0 · Boundary |
| TC-017-124 | `T0` | 1 строка `expire` | US3-AC5 | Sanity · P1 · Boundary |
| TC-017-125 | `T0 + 1 с` | 0 строк | US3-AC5 | Sanity · P1 · Boundary |

### TC-017-126: Повторный expiry-sweep ничего не добавляет

- **Traceability**: FR-1712 · T030, T046 · US3-AC5
- **Tier / Priority / Type / Technique**: Smoke / P0 / Negative / Error Guessing
- **Pre-conditions**: состояние после TC-017-123 (своя фикстура).
- **Test Data**: второй `runExpirySweep(now = T0)`.
- **Execution Steps**: выполнить; посчитать строки `expire` по `L-x`.
- **Expected Result**: по-прежнему 1 строка; баланс 0, не отрицательный.
- **Post-conditions**: удалить ledger CLIENT-B.

### TC-017-127: Два параллельных expiry-sweep сжигают остаток один раз

- **Traceability**: FR-1712, NFR-1707 · T030, T046 · US3-AC5, EDGE-03
- **Tier / Priority / Type / Technique**: Sanity / P0 / Negative / Error Guessing (конкурентность)
- **Pre-conditions**: как TC-017-123 до свипа.
- **Test Data**: `Promise.all([runExpirySweep(now = T0), runExpirySweep(now = T0)])`.
- **Execution Steps**: выполнить; посчитать строки `expire`.
- **Expected Result**: ровно 1 строка (amount −2); 0 ошибок `23505` наружу; баланс 0.
- **Post-conditions**: удалить ledger CLIENT-B.

### BVA-06b · Истечение отдельного restore-лота (FR-1712, FR-1709)

- **Traceability**: FR-1712, FR-1709 · T027, T030, T046 · US3-AC9
- **Technique**: BVA (граница `T0 + 7 д`)
- **Pre-conditions**: отдельный restore-лот CLIENT-B (1 ед., `expires_at = T0 + 7 д`), созданный как в TC-017-083.
- **Execution Steps**: `runExpirySweep(now)` со значением строки.
- **Post-conditions**: удалить ledger CLIENT-B.

| TC | `now` | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-128 | `T0 + 7 д − 1 с` | 0 строк `expire`; визит доступен | US3-AC9 | Sanity · P1 · Boundary |
| TC-017-129 | `T0 + 7 д + 1 с` | 1 строка `expire` (−1, `grant_ref_id` = restore-лот, `source_ref = cron:expiry:<CLIENT-B>:<restoreLotId>`); повторный свип — 0 новых | US3-AC9 | Sanity · P1 · Boundary |

### TC-017-130: Повтор `consumeCredits` возвращает исходное распределение

- **Traceability**: FR-1712 · T029, T046
- **Tier / Priority / Type / Technique**: Sanity / P0 / Negative / Error Guessing
- **Pre-conditions**: CLIENT-A: `L-30` с остатком 1, `L-60` 5 ед.
- **Test Data**: `consumeCredits({ clientId: CLIENT-A, creditsCount: 2, sourceRef: 'booking:res900017:p0' })` — дважды.
- **Execution Steps**: два вызова подряд; прочитать ответы и строки.
- **Expected Result**: оба ответа `[{lotId: L-30, units: 1}, {lotId: L-60, units: 1}]`; после 2-го вызова 0 новых строк; ни одной ссылки на `:lot0`.
- **Post-conditions**: удалить ledger CLIENT-A.

### TC-017-131: Generic escaping fixture — `_` и `%` в `sourceRef` не дают ложного повтора

- **Traceability**: FR-1712 · T029. Отдельный generic escaping fixture, не oracle для canonical late-payment reference.
- **Tier / Priority / Type / Technique**: Regression / P1 / Security / Error Guessing
- **Pre-conditions**: CLIENT-A; существует generic `consume` с `sourceRef='evt_A1:lot<L-30>'`; это не late-payment fixture.
- **Test Data**: `consumeCredits({ …, creditsCount: 1, sourceRef: 'evtXA1' })` (без экранирования `_` в `LIKE` совпало бы с `evt_A1`). Canonical late refs проверяются отдельно как `booking:res<id>:late:g<n>:lot<lotId>`, где `g<n>` — generation, а не event ID и не wildcard.
- **Execution Steps**: вызвать; прочитать строки.
- **Expected Result**: распознан как новый consume: +1 строка `evtXA1:lot<…>`; баланс уменьшился на 1.
- **Post-conditions**: удалить ledger CLIENT-A.

### TC-017-132: У `expirySweepTask` объявлено расписание

- **Traceability**: FR-1712 · T030
- **Tier / Priority / Type / Technique**: Sanity / P1 / Functional / Equivalence Partitioning
- **Pre-conditions**: нет.
- **Test Data**: `import { expirySweepTask } from '@/jobs/expirySweep'`.
- **Execution Steps**: прочитать `expirySweepTask.schedule`.
- **Expected Result**: `[{ cron: '0 2 * * *', queue: 'default' }]`; задача зарегистрирована в `payload.config.ts` `jobs.tasks`.
- **Post-conditions**: нет.

### TC-017-133: Сохранение остатков по каждому лоту (SC-003)

- **Traceability**: FR-1709, FR-1712, FR-1707 · T027–T030, T046 · SC-003
- **Tier / Priority / Type / Technique**: Regression / P1 / Functional / State Transition
- **Pre-conditions**: CLIENT-B; лоты `L-3`, `L-30`, `L-60`.
- **Test Data**: детерминированная последовательность из 20 операций (файл `tests/fixtures/017-ledger-sequence.json`: 8 consume, 6 restore, 2 late-consume, 2 expiry-sweep с `now = T0 + 4 д` и `T0 + 8 д`, 2 повтора consume).
- **Execution Steps**: применить последовательность; после каждой операции пересчитать `remaining(L)` по data-model §3.
- **Expected Result**: после каждого шага для всех лотов `remaining(L) ≥ 0`; после свипа с `T0 + 8 д` `remaining = 0` у `L-3` и у restore-лотов с `expires_at ≤ T0 + 8 д`; каждый такой лот сожжён ровно одной строкой `expire`.
- **Post-conditions**: удалить ledger CLIENT-B.

### TC-017-134: Мёртвый запрос `plan-versions` удалён

- **Traceability**: FR-1715 · T031
- **Tier / Priority / Type / Technique**: Regression / P2 / Functional / Equivalence Partitioning
- **Pre-conditions**: CLIENT-A с активным членством `M1` (`V2`); spy на `payload.find`.
- **Test Data**: `resolveSettlement(payload, [S-IN], { clientId: CLIENT-A, reserve: false, sourceRefBase: 'quote:017' })`.
- **Execution Steps**: вызвать; проанализировать вызовы spy.
- **Expected Result**: 0 вызовов `payload.find` с `collection: 'plan-versions'` и `where.id.in = [M1]` (id членств, подставленные как id версий).
- **Post-conditions**: восстановить spy.

### TC-017-135: `createBooking` сохраняет `chargeTotalMinor` после кредита и скидки

- **Traceability**: FR-1711, FR-1715 · T032, T034
- **Tier / Priority / Type / Technique**: Regression / P2 / Functional / Equivalence Partitioning
- **Pre-conditions**: CLIENT-A: 1 визит (`L-30` с остатком 1) и активное discount-членство 10 % на `ADD-1` (строка `memberships` фикстурой).
- **Test Data**: `createBooking` для `[S-IN 5000, ADD-1 2000]`: визит покрывает `S-IN`, скидка 10 % применяется к `ADD-1`.
- **Execution Steps**: создать бронь в транзакции; прочитать `decision.chargeable`, `chargeTotalMinor` и `orders.amount`.
- **Expected Result**: `chargeTotalMinor = 1800` (= `chargeable[0].finalMinor`) and `orders.amount = 1800`; `coveredMinor` не используется как сумма заказа.
- **Post-conditions**: удалить фикстуры CLIENT-A.

---

## 4. API абонементов и витрина (FR-1713, FR-1714, FR-1716)

### DT-06 · Покупка пакета `POST /api/memberships/purchase` (FR-1713)

- **Traceability**: FR-1713 · T039, T048 · `tests/int/memberships-api.int.spec.ts` · US3-AC1
- **Technique**: Decision Table (сессия × `Origin` × версия × активность плана × частота)
- **Pre-conditions**: FX-PLAN (`V1` заменена, `V2` текущая); cookie сессии CLIENT-A (`payload-token`); origin сайта = `NEXT_PUBLIC_SERVER_URL` тестового окружения; новый IP на строку.
- **Execution Steps**: `POST /api/memberships/purchase` с заголовками `Origin`, `Cookie` и телом `{ "planVersionId": <id> }`; прочитать статус, тело, журнал fake gateway.
- **Post-conditions**: сброс in-memory rate limiter (`vi.resetModules()`).

| TC | Сессия · Origin · версия | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-136 | CLIENT-A · сайт · `V2`, план активен | 201 `{ type: 'package', checkoutUrl }`; 1 вызов `createPackageCheckoutSession` с `planVersionId = V2`, `priceMinor = 27500` | US3-AC1 | Smoke · P0 · Functional |
| TC-017-137 | CLIENT-A · сайт · `V1` | 409 `PLAN_VERSION_SUPERSEDED`; 0 вызовов gateway | US3-AC1 | Smoke · P0 · Negative |
| TC-017-138 | CLIENT-A · сайт · 2147483647 (строки нет) | 404 `PLAN_VERSION_NOT_FOUND` | — | Sanity · P0 · Negative |
| TC-017-139 | нет сессии · сайт · `V2` | 401 `UNAUTHENTICATED` | — | Sanity · P0 · Negative |
| TC-017-140 | CLIENT-A · `https://evil.example` · `V2` | 403 `ORIGIN_FORBIDDEN`; 0 вызовов gateway | — | Sanity · P0 · Security |
| TC-017-141 | CLIENT-A · без `Origin` · `V2` | 403 `ORIGIN_FORBIDDEN` | — | Regression · P1 · Security |
| TC-017-142 | CLIENT-A · сайт · `V2`, план `active = false` | 409 `PLAN_INACTIVE` | — | Regression · P1 · Negative |
| TC-017-143 | 11-й запрос за 60 с с `203.0.113.143` | 429 `RATE_LIMITED` + заголовок `Retry-After` | — | Regression · P1 · Negative |
| TC-017-144 | unit нормализатора: `plan.currentVersion = { id: V2 }` и `= V2` (число) | оба варианта → «текущая версия» | US3-AC1 | Sanity · P1 · Functional |

### BVA-07 · `versionId` на домене int4 [1; 2147483647] (FR-1713, 7 точек)

- **Traceability**: FR-1713 · T039, T048
- **Technique**: BVA. NOMINAL = `V2` (TC-017-136), MAX = 2147483647 (TC-017-138). Строки 146–147 проверяются на уровне typed guard маршрута (unit), остальные — через маршрут как в DT-06.
- **Pre / Steps / Post**: как в DT-06 R1, меняется только значение.

| TC | Точка | Expected Result | Tier · P · Type |
| :--- | :--- | :--- | :--- |
| TC-017-145 | MIN−1: 0 | 400 `VALIDATION_FAILED`; 0 SQL к `plan_versions` | Sanity · P1 · Boundary |
| TC-017-146 | MIN: 1 | guard → `{ ok: true, id: 1 }` | Regression · P2 · Boundary |
| TC-017-147 | MIN+1: 2 | guard → `{ ok: true, id: 2 }` | Regression · P3 · Boundary |
| TC-017-148 | MAX−1: 2147483646 | 404 `PLAN_VERSION_NOT_FOUND` | Regression · P3 · Boundary |
| TC-017-149 | MAX+1: 2147483648 | 400 `VALIDATION_FAILED`; ни одного SQL с этим значением (нет `22003` → 500) | Sanity · P0 · Boundary |

### EG-01 · Невалидные формы `versionId` (FR-1713)

- **Traceability**: FR-1713 · T039, T048
- **Technique**: Error Guessing
- **Pre / Steps / Post**: как в DT-06 R1.

| TC | Значение | Expected Result | Tier · P · Type |
| :--- | :--- | :--- | :--- |
| TC-017-150 | `"abc"` | 400 `VALIDATION_FAILED` | Regression · P2 · Negative |
| TC-017-151 | `1.5` | 400 `VALIDATION_FAILED` | Regression · P2 · Negative |
| TC-017-152 | поле отсутствует (`{}`) | 400 `VALIDATION_FAILED` | Regression · P2 · Negative |

### TC-017-153: Витрина и API согласованы по имени поля покупки

- **Traceability**: FR-1713, FR-1716 · T039, T043, T049
- **Tier / Priority / Type / Technique**: Sanity / P0 / Negative / Error Guessing
- **Pre-conditions**: CLIENT-A вошёл; открыта `/en/memberships`; перехват запросов Playwright.
- **Test Data**: клик «Buy» у `V2`.
- **Execution Steps**: кликнуть; прочитать тело `POST /api/memberships/purchase` и ответ.
- **Expected Result**: тело содержит ровно `planVersionId`, маршрут создаёт checkout и отвечает 201.
- **Post-conditions**: выйти из сессии.

### TC-017-154: Сбой БД при поиске версии не маскируется под 404

- **Traceability**: FR-1713 · T039
- **Tier / Priority / Type / Technique**: Regression / P1 / Negative / Error Guessing (fault injection)
- **Pre-conditions**: spy `payload.findByID` бросает `new Error('Connection terminated unexpectedly')` для `plan-versions`.
- **Test Data**: `V2`.
- **Execution Steps**: `POST /api/memberships/purchase` как в DT-06 R1.
- **Expected Result**: 500 `{ "error": "INTERNAL" }` и error-лог; не `404 PLAN_VERSION_NOT_FOUND` (404 — только для Payload `NotFound`).
- **Post-conditions**: снять spy.

### EP-04 · `GET /api/memberships/buy` и `GET /api/memberships/me` (FR-1713)

- **Traceability**: FR-1713, FR-1716 · T040, T041, T048
- **Technique**: Equivalence Partitioning
- **Pre-conditions**: FX-PLAN; для `/me` — CLIENT-A с членством на `PK5`/`V2`.
- **Execution Steps**: запрос строки (`redirect: 'manual'` для `/buy`); прочитать статус, `Location`, тело, журнал Stripe.
- **Post-conditions**: нет.

| TC | Запрос | Expected Result | Tier · P · Type |
| :--- | :--- | :--- | :--- |
| TC-017-155 | `GET /buy?versionId=<V2>`, cookie `NEXT_LOCALE=en` | 302, `Location: /en/memberships?versionId=<V2>`; 0 вызовов Stripe | Smoke · P0 · Functional |
| TC-017-156 | `GET /buy?versionId=abc`, без cookie и `Accept-Language` | 302, `Location: /ru/memberships` (без параметра) | Sanity · P1 · Negative |
| TC-017-157 | `GET /buy`, `Accept-Language: en-US,en;q=0.9` | 302, `Location: /en/memberships` | Regression · P2 · Functional |
| TC-017-158 | `GET /buy?versionId=2147483648` | 302 без параметра; не 500 | Regression · P2 · Boundary |
| TC-017-159 | `GET /me`, сессия CLIENT-A | 200; `memberships[0].planTitle = "Пакет 5 визитов"` (не `""`) | Sanity · P0 · Functional |
| TC-017-160 | `GET /me` без сессии | 401 | Regression · P2 · Negative |

### ST-05 · `POST /api/memberships/checkout-confirm` (FR-1713)

- **Traceability**: FR-1713 · T042, T048 · EDGE-06
- **Technique**: State Transition (CAS `processing → completed`) + Error Guessing
- **Pre-conditions**: заказ магазина `O-SHOP` (`P-GOODS`, покрыт 1 визитом): `amount 0`, `settlement_json = {"applied": true, "coveredByCredit": [{"productId": "<P-GOODS>", "creditsCount": 1}]}`, `access_token = tok-017-<uuid>`; статус и поля — из строки; новый IP на строку.
- **Execution Steps**: `POST /api/memberships/checkout-confirm` с `{ orderId, accessToken }`; прочитать заказ и `audit_events`.
- **Post-conditions**: удалить `O-SHOP`.

| TC | Заказ · запрос | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-161 | `processing` · верный токен | 200 `{ status: 'completed' }`; заказ `completed`; `audit_events` `order.credit-completed` +1 | EDGE-06 | Smoke · P0 · Functional |
| TC-017-162 | `completed` · верный токен | 200 `{ status: 'completed' }`; новой строки audit нет | — | Sanity · P1 · Negative |
| TC-017-163 | `cancelled` · верный токен | 200 `{ status: 'cancelled' }`; статус не меняется | — | Regression · P2 · Negative |
| TC-017-164 | `processing`, `amount 0`, `settlement_json = {"applied": true, "coveredByCredit": []}` | 422 `NOT_A_CREDIT_ORDER` | EDGE-06 | Sanity · P0 · Security |
| TC-017-165 | `processing`, `amount 1500`, покрытие 1 | 422 `NOT_A_CREDIT_ORDER` | — | Regression · P1 · Negative |
| TC-017-166 | неверный токен той же длины | 404 `ORDER_NOT_FOUND` | — | Sanity · P1 · Security |
| TC-017-167 | токен `"x"` (длина 1) | 404 `ORDER_NOT_FOUND`; не 500 от `timingSafeEqual` | — | Sanity · P0 · Security (EG) |
| TC-017-168 | 11-й запрос за 60 с с `203.0.113.168` | 429 `RATE_LIMITED` | — | Regression · P2 · Negative |
| TC-017-169 | заказ брони OUT_CALL за визиты (`PENDING_APPROVAL` / `processing`, `amount 0`); `accessToken` из ответа `POST /api/booking` | 422 `NOT_A_CREDIT_ORDER`; заказ остаётся `processing`, бронь `PENDING_APPROVAL` | EDGE-06 | Sanity · P0 · Security (EG) |

### EP-05 · Видимость и валидация планов (FR-1714)

- **Traceability**: FR-1714 · T006, T037, T038, T048 · `tests/int/memberships-api.int.spec.ts` · US3-AC7, EDGE-17
- **Technique**: Equivalence Partitioning (роль × поле); BVA для `discountPercent`; EG для гонки версий
- **Pre-conditions**: FX-PLAN; неактивный план `PK-OFF` (`active = false`, `stripePriceId = 'price_017_off'`); у `V2` `stripePriceId = 'price_017_v2'`; план исполнителя с `performer = <userId>`.
- **Execution Steps**: запрос или вызов строки; прочитать ответ / БД.
- **Post-conditions**: удалить `PK-OFF` и созданные версии.

| TC | Запрос / вызов | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-170 | аноним `GET /api/membership-plans?limit=100` | только `active = true` (нет `PK-OFF`); ни у одного документа нет `stripePriceId` и `performer` | US3-AC7 | Sanity · P0 · Security |
| TC-017-171 | аноним `GET /api/plan-versions?limit=100&depth=0` | только `V2`, совпадающий с `plan.currentVersion` активного `PK5`; `V1` и версии неактивных планов отсутствуют; в теле нет `stripePriceId`/подстроки `price_017_`; прямой доступ к `V1` проверяется TC-017-350 | US3-AC7, QODER-F11 | Sanity · P0 · Security |
| TC-017-172 | аноним `GET /api/membership-plans/<id PK-OFF>` | 404 | US3-AC7 | Regression · P1 · Security |
| TC-017-173 | OWNER `GET /api/membership-plans?limit=100` | виден `PK-OFF` и `stripePriceId` | — | Regression · P2 · Functional |
| TC-017-174 | OWNER `POST /api/membership-plans` `{ kind: 'discount', grantSource: 'package', title: 'X-017' }` | 400, ошибка валидации; документ не создан | US3-AC7 | Sanity · P1 · Negative |
| TC-017-175 | `validatePlanConfig({ kind: 'discount', discountPercent: 101 })` | ошибка валидации | US3-AC7 | Sanity · P1 · Boundary (BVA) |
| TC-017-176 | то же, `discountPercent: 100` | принято | US3-AC7 | Regression · P2 · Boundary (BVA) |
| TC-017-177 | то же, `discountPercent: 0` | ошибка (`0 < x ≤ 100`) | — | Regression · P2 · Boundary (BVA) |
| TC-017-178 | `updatePlan` при версиях {1, 2} | новая версия 3 | — | Sanity · P1 · Functional |
| TC-017-179 | `updatePlan` при версиях {1, 3} | новая версия 4 (MAX + 1, а не count + 1) | — | Regression · P2 · Boundary |
| TC-017-180 | 2 параллельных `updatePlan` | дублей `(plan_id, version)` нет (`GROUP BY … HAVING count(*) > 1` = 0 строк): либо {3, 4}, либо второй вызов → 409 | — | Regression · P1 · Negative (EG) |

### EP-06 · Витрина `/[locale]/memberships` (FR-1716, E2E)

- **Traceability**: FR-1716, FR-1713 · T043, T044, T049, T067 · `tests/e2e/memberships.e2e.spec.ts` · US3-AC6
- **Technique**: Equivalence Partitioning (локаль × гость/вход × версия) + Error Guessing (open redirect)
- **Pre-conditions**: FX-PLAN, CLIENT-A; Playwright, `E2E_GATEWAY=fake`; тест-хук карточки `data-testid="membership-plan-<versionId>"` с атрибутом `data-selected` (добавляется в T043).
- **Execution Steps**: действия строки в браузере.
- **Post-conditions**: очистить cookies контекста.

| TC | Действие | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-181 | открыть `/en/memberships` и `/ru/memberships` | `html[lang]` = `en` / `ru`; `h1` равен значению ключа заголовка из `en.json` / `ru.json` (тест читает словарь) | — | Sanity · P1 · UI-UX |
| TC-017-182 | гость на `/en/memberships` жмёт «Buy» у `V2` | переход на `/login?redirect=%2Fen%2Fmemberships%3FversionId%3D<V2>` | US3-AC6 | Sanity · P0 · UI-UX |
| TC-017-183 | гость открывает `/login?redirect=%2Fen%2Fmemberships%3FversionId%3D<V2>` и входит как CLIENT-A | возврат на `/en/memberships?versionId=<V2>`; страница на английском; у карточки `V2` `data-selected="true"` | US3-AC6 | Smoke · P0 · UI-UX |
| TC-017-184 | после возврата 5 с без клика, затем клик «Buy» | до клика 0 запросов `POST /api/memberships/purchase`, после — ровно 1 | US3-AC6 | Sanity · P0 · Security |
| TC-017-185 | `/en/memberships?versionId=<V1>` | выделена карточка текущей `V2` того же плана | US3-AC6 | Regression · P1 · Boundary |
| TC-017-186 | `/login?redirect=https%3A%2F%2Fevil.example%2F`, вход CLIENT-A | остаёмся на origin сайта (safe default), не `evil.example` | — | Regression · P1 · Security (EG) |
| TC-017-187 | `/login?redirect=%2F%2Fevil.example`, вход CLIENT-A | safe default на origin сайта | — | Regression · P1 · Security (EG) |
| TC-017-188 | `/en/memberships/account` (CLIENT-A) | все внутренние `a[href^="/"]` начинаются с `/en/` | — | Regression · P2 · UI-UX |
| TC-017-189 | нет активных планов; у CLIENT-B нет членств | пустые состояния на ru и en (тексты из ключей словаря) | — | Regression · P2 · UI-UX |
| TC-017-190 | `/en/memberships?purchase=failed` | состояние «покупка не удалась» на английском | — | Regression · P2 · UI-UX |
| TC-017-191 | DOM `/en/memberships` | 0 элементов `form[action="/api/memberships/purchase-page"]` | — | Regression · P3 · Negative |
| TC-017-192 | i18n-аудит (T067) | наборы ключей `memberships.*` в `ru.json` и `en.json` совпадают; 0 хардкод-строк в двух страницах | — | Sanity · P1 · UI-UX |

---

## 5. Telegram и waitlist (FR-1717..FR-1720)

### DT-07 · Тип действия outbox × наличие бота (FR-1717)

- **Traceability**: FR-1717 · T050, T058 · `tests/int/telegram-outbox.int.spec.ts` · US4-AC1, SC-004
- **Technique**: Decision Table
- **Pre-conditions**: FX-BOT через mock `getBot`; строка `telegram_outbox` (`bot = 'staff'`) поставлена `enqueue({toChatId:'7001001'})`; в БД `to_chat_id` только `tg:v1` ciphertext, `meta_json.toChatRef` = HMAC из стабильного `TELEGRAM_OUTBOX_LOOKUP_KEY`; raw SQL plaintext fixture запрещён.
- **Execution Steps**: `dispatchBatch(payload, 25)` (для 197 — `claimBatch`); прочитать строку и журнал mock.
- **Post-conditions**: удалить строки outbox с `text LIKE 'card-017%'`.

| TC | Строка / условие | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-193 | `sendMessage`, текст `card-017`, 1 кнопка | `api.sendMessage('7001001', 'card-017', { reply_markup })` 1 раз; статус `sent`; `sent_message_id = 555` | US4-AC1 | Smoke · P0 · Functional |
| TC-017-194 | `editMessageText`, `message_id 555`, текст `card-017-upd` | `api.editMessageText('7001001', 555, 'card-017-upd', …)` 1 раз; `sent` | US4-AC1 | Smoke · P0 · Functional |
| TC-017-195 | `editMessageReplyMarkup`, `message_id 555`, markup `null` | `api.editMessageReplyMarkup('7001001', 555, null)` 1 раз; `sent` | US4-AC1 | Smoke · P0 · Functional |
| TC-017-196 | `sendMessage`, бот не настроен (`getBot → null`) | `queued`, `attempts` без изменений, `last_error = 'bot unavailable (no-op degradation)'`; 0 вызовов | — | Sanity · P1 · Negative (EG) |
| TC-017-197 | `claimBatch` на строке `sendMessage` | у результата ключ `actionType = 'sendMessage'` (camelCase) | US4-AC1 | Smoke · P0 · Functional |

### ST-06 · Жизненный цикл строки outbox (FR-1717)

- **Traceability**: FR-1717, FR-1728 · T050, T058 · EDGE-16
- **Technique**: State Transition (`queued → sending → sent | queued | dead`)
- **Lease contract**: `claimBatch` возвращает непредсказуемый `lease_token`; `finish`/`fail` выполняют CAS по `id + status='sending' + lease_token`. Worker с устаревшим lease не может перезаписать статус или `sent_message_id`; regression — TC-017-343.
- **Pre-conditions**: как DT-07; mock бросает ошибку из строки.
- **Execution Steps**: `dispatchBatch`; прочитать строку, `audit_events`.
- **Post-conditions**: как DT-07.

| TC | Переход / ошибка | Expected Result | Tier · P · Type |
| :--- | :--- | :--- | :--- |
| TC-017-198 | `queued`, ошибка `429: Too Many Requests: retry after 7` | `queued`, `available_at = now + 7 с` (±1 с), `attempts + 1`, `last_error = 'RATE_LIMIT_429'` | Sanity · P1 · Negative |
| TC-017-199 | `queued`, ошибка `Forbidden: bot was blocked by the user` | `dead`; `audit_events` `telegram.outbox-dead` +1; письмо владельцам (TC-017-234) | Sanity · P0 · Negative |
| TC-017-200 | `sending`, `lease_until = now − 1 с` | строка снова захвачена `claimBatch` с новым `lease_token` и отправлена → `sent`; старый token не проходит finish-CAS | Regression · P2 · Functional |

### BVA-08 · `attempts` против `MAX_ATTEMPTS = 5` при TRANSIENT-ошибке (FR-1717, 7 точек)

- **Traceability**: FR-1717 · T050, T058
- **Technique**: BVA. MIN−1 (attempts < 0) неприменима: счётчик не бывает отрицательным.
- **Pre-conditions**: строка `sendMessage` с `attempts` из строки; mock бросает `ETIMEDOUT`.
- **Execution Steps / Post**: как ST-06.

| TC | Точка: attempts до → после | Expected Result | Tier · P · Type |
| :--- | :--- | :--- | :--- |
| TC-017-201 | MIN: 0 → 1 | `queued` | Regression · P2 · Boundary |
| TC-017-202 | MIN+1: 1 → 2 | `queued` | Regression · P3 · Boundary |
| TC-017-203 | NOM: 2 → 3 | `queued` | Regression · P3 · Boundary |
| TC-017-204 | MAX−1: 3 → 4 | `queued` | Sanity · P1 · Boundary |
| TC-017-205 | MAX: 4 → 5 | `dead` + `telegram.outbox-dead` | Sanity · P0 · Boundary |
| TC-017-206 | MAX+1: 5 → 6 (legacy-строка) | `dead` | Regression · P2 · Boundary |

### EP-07 · Дедуп `update_id` по пространству бота (FR-1718)

- **Traceability**: FR-1718 · T051, T059, T077 · `tests/int/staff-card.int.spec.ts`, `tests/int/gdpr-purge.int.spec.ts` · US4-AC2, EDGE-15
- **Technique**: Equivalence Partitioning (бот × повтор); BVA для TTL 7 дней
- **Retry contract**: inbox claim и доменное изменение выполняются в одной транзакции. Подтверждённый дубликат → `200 { ok: true }`; retryable failure после claim (например, transient DB/network error до commit) → rollback claim и `5xx`, чтобы Telegram повторил `update_id`. Потеря действия после committed claim недопустима; regression — TC-017-337.
- **Pre-conditions**: FX-TG; spy на обработчики staff/client; бронь `S-OUT` `PENDING_APPROVAL` для reject-callback.
- **Execution Steps**: POST вебхука с update из строки (для TTL — `runGdprPurge(now = T0)`); прочитать `inbox_events`, журнал spy, бронь.
- **Post-conditions**: удалить `inbox_events` с `provider LIKE 'TELEGRAM_%'` и `provider_ref` 9001–9100.

| TC | Вход | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-207 | staff: `update_id 9001` с `s:reject:<id>:<fp8>` дважды | обработчик вызван 1 раз; 2-й ответ 200 `{ ok: true }`; 1 строка inbox (`TELEGRAM_STAFF`, `9001`); бронь не изменена (одно нажатие → `REQUIRES_CONFIRMATION`) | US4-AC2 | Smoke · P0 · Negative |
| TC-017-208 | `update_id 9002` в staff и в client вебхук | оба обработаны; 2 строки inbox с разными `provider` | — | Sanity · P1 · Functional |
| TC-017-209 | client: `update_id 9003` (`c:ack:<orderId>`) дважды | обработчик вызван 1 раз | — | Sanity · P1 · Negative |
| TC-017-210 | staff: неверный секрет и `update_id 9100`, затем верный секрет с тем же `update_id` | 1-й → 403, 0 строк inbox; 2-й обработан | — | Regression · P1 · Security (EG) |
| TC-017-211 | строка `TELEGRAM_STAFF`, `created_at = T0 − 7 д − 1 с` | удалена | EDGE-15 | Regression · P2 · Boundary (BVA) |
| TC-017-212 | строка `TELEGRAM_STAFF`, `created_at = T0 − 7 д` | физический purge удаляет строку (inclusive `created_at <= now−7d`); admission при том же `now` также считает её expired и удаляет same-key перед insert — TC-017-386 | EDGE-15 | Regression · P2 · Boundary (BVA) |
| TC-017-213 | строка `STRIPE`, `created_at = T0 − 400 д` | сохранена (TTL только для Telegram) | — | Regression · P2 · Negative |

### EP-08 · Устаревание staff-карточки и барьер двойного нажатия (FR-1719)

- **Traceability**: FR-1719 · T052, T053, T054, T059 · `tests/int/staff-card.int.spec.ts` · US4-AC3, US4-AC5, US4-AC6, EDGE-18
- **Technique**: Equivalence Partitioning (переходы, сохраняющие / меняющие слот); BVA окна барьера 30 с (`vi.useFakeTimers`)
- **Pre-conditions**: бронь `S-OUT` `PENDING_APPROVAL` (для Complete — `S-IN` pay-on-site `BOOKED`) и её карточка с `fp8` слота; staff-чаты A и B авторизованы; переход из строки выполнен до нажатия.
- **Execution Steps**: callback через staff-вебхук с `callback_data` карточки (деструктивные действия — двумя нажатиями, если не сказано иное); прочитать бронь и outbox.
- **Post-conditions**: `cleanupSeedData`; удалить строки outbox брони.

| TC | Переход до нажатия · действие | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-214 | подтверждение оплаты (`schedule_version + 1`, слот тот же) · Approve | выполнено: `BOOKED` | US4-AC5 | Sanity · P0 · Functional |
| TC-017-215 | ack напоминания (`schedule_version + 1`) · Complete | выполнено | US4-AC5 | Sanity · P1 · Functional |
| TC-017-216 | выдача reschedule-токена · Approve | выполнено | — | Regression · P1 · Functional |
| TC-017-217 | AI-триаж · Approve | выполнено | — | Regression · P2 · Functional |
| TC-017-218 | перенос S1 → S2 · Approve на старой карточке | `ALREADY_PROCESSED`, бронь не изменена; в outbox новая `sendMessage` для S2 и `editMessageReplyMarkup` с пустой клавиатурой для старой | US4-AC3 | Smoke · P0 · Negative |
| TC-017-219 | — · legacy `s:approve:<id>:3` | `ALREADY_PROCESSED` | — | Regression · P1 · Negative |
| TC-017-220 | — · подделанный `s:approve:<id>:deadbeef` | `ALREADY_PROCESSED` | — | Regression · P1 · Security (EG) |
| TC-017-221 | перенос S1 → S2 · `blacklist` на старой карточке | выполнено (клиентский уровень, отпечаток не проверяется) | — | Regression · P2 · Functional |
| TC-017-222 | — · Reject по одному разу из чатов A и B в течение 30 с | оба → `REQUIRES_CONFIRMATION`; действие не выполнено; каждый actor имеет независимый key `telegram_confirm:<staffChatRef>:<staffActorRef>:reject:<reservationId>` | US4-AC6, EDGE-18 | Sanity · P0 · Negative |
| TC-017-223 | — · Reject из чата A: `update_id=9201`, затем distinct `update_id=9202` в течение 30 с | выполнено (`RELEASED`); confirmation row удалена в той же trx | US4-AC6 | Sanity · P1 · Functional |
| TC-017-224 | — · 2-е distinct нажатие из чата A (`update_id=9202`) через 29 999 мс | выполнено | — | Regression · P2 · Boundary (BVA) |
| TC-017-225 | — · 2-е нажатие через 30 001 мс с distinct `update_id` | снова `REQUIRES_CONFIRMATION`; `first_update_id` заменён | — | Regression · P2 · Boundary (BVA) |
| TC-017-226 | — · `staffCardButtons(…)` | нет кнопки с действием `reschedule` | — | Regression · P3 · Negative |

### EP-09 · Отмена → waitlist (FR-1720)

- **Traceability**: FR-1720 · T055, T056, T060 · `tests/int/waitlist.int.spec.ts` · US4-AC4, SC-004
- **Technique**: Equivalence Partitioning; BVA по `CAMPAIGN_CAP = 3`; Error Guessing (сбой и таймаут Resend)
- **Pre-conditions**: бронь `S-IN` `BOOKED` на `D` 10:00–11:00 (ресурс R); запись waitlist (`waiting`, `campaign_count` из строки) на R / `S-IN` / `D`; FX-RESEND.
- **Execution Steps**: действие строки; прочитать аргументы spy `notifySlotFreed` / `sendWaitlistEmail`, запись waitlist, тело письма.
- **Post-conditions**: `cleanupSeedData`; удалить записи waitlist.

| TC | Действие · условие | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-227 | `cancelBooking` брони | `notifySlotFreed` получил `{ resourceId: R, productId: S-IN, slotStart: D 10:00, slotEnd: D 11:00 }`; в очереди job `waitlist-match` | US4-AC4 | Smoke · P0 · Functional |
| TC-017-228 | `matchFreedSlot`, count 0, Resend 200 | `sendWaitlistEmail` получил `productId = S-IN`; тема или тело содержит «Deep Tissue 60»; запись `notified`, count 1 | US4-AC4 | Sanity · P0 · Functional |
| TC-017-229 | count 2, Resend 500 | запись `waiting`, count 2 (CAS-откат `WHERE status = 'notified' AND campaign_count = 3`) | — | Sanity · P1 · Negative |
| TC-017-230 | count 0, Resend `AbortError` (таймаут) | запись остаётся `notified`, count 1 | — | Sanity · P1 · Negative |
| TC-017-231 | count 0, Resend 500, до отката запись стала `converted` (latch) | откат затронул 0 строк; запись `converted` | — | Regression · P2 · Negative (EG) |
| TC-017-232 | count 3 (= CAP) | запись не выбрана; письма нет | — | Regression · P1 · Boundary (BVA) |
| TC-017-233 | count 2 (CAP − 1), Resend 200 | `notified`, count 3 | — | Regression · P1 · Boundary (BVA) |

---

## 6. Алерты владельцу (FR-1728)

### EP-10 · Алерты владельцу по e-mail (FR-1728)

- **Traceability**: FR-1728 · T057, T058, T061 · `tests/int/owner-alerts.int.spec.ts` · US4-AC9, EDGE-26
- **Technique**: Equivalence Partitioning (тип алерта); BVA (не чаще 1 раза в час на тип); Error Guessing (Resend недоступен)
- **Atomic throttle contract**: check + hourly claim сериализуются advisory lock по типу алерта либо уникальным hourly throttle key; concurrent failures дают один alert dispatch. Regression — TC-017-345. Для `paid_requires_resolution`, `refund_failed`, `PACKAGE_PI_MISSING` и `POST_SERVICE_REFUND_REVIEW` требуется owner email-alert, а не только audit-запись.
- **Pre-conditions**: OWNER и OWNER2; FX-RESEND; `T0 = UTC HH:00:00` для hourly bucket; бронь-источник с ПДн `customer_email = pii-017@example.test`, `customer_phone = +79990001717`, `customer_name = 'PII Name 017'`.
- **Execution Steps**: вызвать событие строки (`dispatchBatch` с перманентной ошибкой, падение job через FX-FAULT `XX000`); прочитать вызовы stub Resend, результат `notifyOwners`, логи, `telegram_outbox`.
- **Post-conditions**: удалить `audit_events` троттлинга алертов.

| TC | Событие | Expected Result | Tier · P · Type |
| :--- | :--- | :--- | :--- |
| TC-017-234 | строка outbox → `dead` (`now = T0`) | письма уходят обоим OWNER (`owner-017@…`, `owner2-017@…`); тема содержит `outbox-dead`; от алерта 0 новых строк `telegram_outbox`; результат `'sent'` | Sanity · P0 · Functional |
| TC-017-235 | 2-й `dead` в `T0 + 59 мин 59 с` | `'throttled'`; 0 новых вызовов Resend | Sanity · P1 · Boundary (BVA) |
| TC-017-236 | 2-й `dead` ровно в `T0 + 60 мин` (следующий UTC hour) | `'sent'`; bucket `[HH:00,HH+1:00)`, не rolling window | Regression · P2 · Boundary (BVA) |
| TC-017-237 | `runExpirySweep` падает | алерт `expiry-sweep-failed`, `'sent'` | Regression · P1 · Functional |
| TC-017-238 | `runGdprPurge` падает | алерт `gdpr-purge-failed`, `'sent'` | Regression · P1 · Functional |
| TC-017-239 | `outbox-dead` в `T0`, `expiry-sweep-failed` в `T0 + 1 мин` | оба `'sent'` (троттлинг по типу) | Regression · P2 · Functional |
| TC-017-240 | Resend отвечает 500 | `'failed'`; структурный error-лог с типом алерта; вызывающий job завершился без исключения | Sanity · P1 · Negative |
| TC-017-241 | тело и тема алерта `outbox-dead` | нет `pii-017@example.test`, `+79990001717`, `PII Name 017` | Sanity · P0 · Security |

---

## 7. Client IP, rate limit, e-mail, память (FR-1721, NFR-1702)

### DT-08 · `CLIENT_IP_SOURCE` × заголовки × окружение (FR-1721)

- **Traceability**: FR-1721 · T062, T063, T066 · `tests/int/client-ip.int.spec.ts` · US5-AC1, EDGE-20, SC-005
- **Technique**: Decision Table
- **Pre-conditions**: переменные окружения строки; `vi.resetModules()`; для маршрутных строк — `POST /api/booking` (phase 1, валидное тело), лимит 10 / 60 с.
- **Execution Steps**: `clientIpFrom(new Request(url, { headers }), source)` либо серия запросов к маршруту, либо `register()`; прочитать результат, ответы, логи.
- **Post-conditions**: восстановить `process.env`; сбросить rate limiter.

| TC | Режим · окружение · вход | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-242 | `proxy`; single overwritten `x-forwarded-for: 198.51.100.77`, malicious `cf-connecting-ip: 192.0.2.99`, `x-real-ip: 192.0.2.98` | `198.51.100.77`; оба client-supplied заголовка проигнорированы | US5-AC1 | Smoke · P0 · Security |
| TC-017-243 | `proxy`; 11 запросов с одним и тем же overwritten `x-forwarded-for: 203.0.113.21` и rotating `cf-connecting-ip`/`x-real-ip` | 11-й → 429 `RATE_LIMITED`; rotating ignored headers не создают новые buckets | US5-AC1 | Sanity · P0 · Security |
| TC-017-244 | `proxy`; appended/pass-through `x-forwarded-for: 203.0.113.22, 198.51.100.77` либо client-controlled single value; external append/pass-through probe | input invalid → `null`/fail-closed 429; probe FAIL и deploy BLOCKED; right-most-hop selection запрещён | US5-AC1, EDGE-20 | Regression · P1 · Security |
| TC-017-245 | `cloudflare`; `cf-connecting-ip: 198.51.100.7`, `x-forwarded-for: 203.0.113.23` | `198.51.100.7` | US5-AC1 | Sanity · P0 · Security |
| TC-017-246 | `cloudflare`, `production`, без `cf-connecting-ip` | `null`; маршрут → 429 (fail-closed `checkRateLimit(null)`) | — | Regression · P1 · Negative |
| TC-017-247 | `production`, `CLIENT_IP_SOURCE` не задан, `register()` | throw с упоминанием `CLIENT_IP_SOURCE` | US5-AC1, EDGE-20 | Smoke · P0 · Negative |
| TC-017-248 | `production`, `CLIENT_IP_SOURCE=Cloudflare` | throw (значение невалидно, регистр значим) | EDGE-20 | Regression · P1 · Negative |
| TC-017-249 | `production`, `proxy`, `register()` | старт успешен; ровно 1 строка лога с режимом `proxy`; в логах нет IP-адресов | — | Sanity · P1 · Functional |
| TC-017-250 | `development`, не задан, без заголовков | режим `proxy`; `127.0.0.1` | — | Regression · P2 · Functional |

### EP-11 · Нормализация e-mail на записи и сравнении (FR-1721)

- **Traceability**: FR-1721 · T065, T066 · SC-005
- **Technique**: Equivalence Partitioning (регистр / пробелы)
- **Pre-conditions**: CLIENT-A; новый IP на каждый запрос (чтобы сработал именно e-mail-бакет); для 253 — trust-cookie, выданная на `client-a-017@example.test`.
- **Execution Steps**: запросы строки к `POST /api/booking`; прочитать ответы.
- **Post-conditions**: `cleanupSeedData`; удалить intents CLIENT-A.

| TC | Вход | Expected Result | Tier · P · Type |
| :--- | :--- | :--- | :--- |
| TC-017-251 | intents с `Client-A-017@Example.TEST ` (пробел), `client-a-017@example.test`, `CLIENT-A-017@EXAMPLE.TEST` | 3-й → 429 `INTENT_CAP` (`LIVE_CAP_PER_EMAIL = 2` на нормализованный адрес) | Sanity · P0 · Security |
| TC-017-252 | 4 запроса за 10 мин с вариантами регистра одного адреса | 4-й → 429 `RATE_LIMITED` (`RL_EMAIL_MAX = 3`) | Regression · P1 · Boundary |
| TC-017-253 | бронь с `CLIENT-A-017@EXAMPLE.TEST` при trust-cookie для нижнего регистра | fast path принят: 201 без OTP | Regression · P1 · Functional |
| TC-017-254 | повтор брони с тем же ключом идемпотентности и e-mail в другом регистре | возвращена существующая бронь (201), не 403 и не 500 | Regression · P1 · Functional |

### BVA-09 · Капы in-memory map (FR-1721, NFR-1702)

- **Traceability**: FR-1721, NFR-1702 · T010, T064, T066 · US5-AC2
- **Technique**: BVA (кап ± 1); 259 — нагрузочный soak
- **Pre-conditions**: свежие модули (`vi.resetModules()`); фиксированное окно (`now` одинаковый для всех вставок).
- **Execution Steps**: вставить N уникальных ключей; прочитать размер map и наличие ключей.
- **Post-conditions**: сбросить модули.

| TC | N ключей | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-255 | `checkRateLimit`: 9 999 | размер 9 999 | — | Regression · P3 · Boundary |
| TC-017-256 | `checkRateLimit`: 10 000 | размер 10 000 | — | Regression · P2 · Boundary |
| TC-017-257 | `checkRateLimit`: 10 001 живой ключ в том же окне; затем новый ключ №10 001 | размер 10 000; активный ключ №1 и его счётчик/окно сохранены; expired-only eviction не сбрасывает live window; при полной живой карте новый ключ получает fail-closed `429`, а `slotCache` использует bypass/recompute без вытеснения живого | US5-AC2, QODER-V19-F3 | Sanity · P1 · Boundary |
| TC-017-258 | `setCachedSlots`: 1 000 живых ключей + новый; отдельный fixture с expired ключом | полная живая map → `overflow`, размер 1 000, oldest live key/cache window сохранены, caller bypass/recompute; expired-only fixture вытесняет только expired и возвращает `evicted-expired` | US5-AC2 | Sanity · P1 · Boundary |
| TC-017-259 | Wave B: burst 50 000 уникальных ключей за 60 с в `rateLimiter`, `slotCache`, `cooldowns` после T086; отдельные sparse TTL (1 ms…24 h) и long-idle fixtures | размеры ≤ 10 000 / 1 000 / 10 000; RSS ≤ 500 MB; время вставки/expiry advance при полной map не растёт с размером/пустым временем (O(1) amortized); hierarchical wheel jump посещает только occupied slots, 0 live resets | NFR-1702, ANALYZE-E1/N6 | Extended · P2 · Performance |

---

## 8. Composite, GDPR, ссылки и OTP (Wave A) и окно доступности (Wave B) — FR-1722..FR-1725, NFR-1701

### EP-12 · Composite, даты, честный replay (FR-1722)

- **Traceability**: FR-1722 · T074, T075, T076, T081 · `tests/int/composite-booking.int.spec.ts`, `tests/int/availability.int.spec.ts` · US5-AC3, US5-AC4, EDGE-22
- **Technique**: Equivalence Partitioning (перестановки, валидность позиций, даты); BVA календаря; Error Guessing (гонка `23505`)
- **Pre-conditions**: FX-PRODUCTS; для trust-cookie путей — cookie CLIENT-A; дата `D`.
- **Execution Steps**: запрос строки; прочитать статус и тело.
- **Post-conditions**: `cleanupSeedData`.

| TC | Запрос | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-260 | availability, `items = [ADD-1, S-IN]`, `date = D` | 200; слоты совпадают с ответом для `[S-IN, ADD-1]` (расчёт по `primaryItemId = S-IN`) | US5-AC3 | Sanity · P1 · Functional |
| TC-017-261 | availability, `items = [S-IN, S-DEL]` | 422 `COMPOSITE_INVALID` | US5-AC3 | Sanity · P0 · Negative |
| TC-017-262 | availability, `items = [S-IN, S-OFF]` | 422 `COMPOSITE_INVALID` | US5-AC3 | Sanity · P1 · Negative |
| TC-017-263 | `POST /api/booking` (trust-cookie), `items = [S-IN, S-DEL]` | 422 `COMPOSITE_INVALID`; брони нет, `durationMin: 0` не возникает | US5-AC3 | Regression · P1 · Negative |
| TC-017-264 | availability, `date = 2026-02-31` | 400 `INVALID_DATE` | EDGE-22 | Sanity · P1 · Negative |
| TC-017-265 | availability, `date = 2026-99-99` | 400 `INVALID_DATE` | EDGE-22 | Regression · P2 · Negative |
| TC-017-266 | availability, `date = 2028-02-29` (високосный) | 200 | EDGE-22 | Regression · P2 · Boundary (BVA) |
| TC-017-267 | availability, `date = 2027-02-29` | 400 `INVALID_DATE` | EDGE-22 | Regression · P2 · Boundary (BVA) |
| TC-017-268 | `POST /api/booking` (trust-cookie), `start: "not-a-date"` | 422 `VALIDATION_FAILED`; не 500 | — | Sanity · P1 · Negative |
| TC-017-269 | повтор FULL_PREPAYMENT (`S-IN`) с тем же серверным ключом | 201, та же `reservationId`; `paymentMode = 'FULL_PREPAYMENT'`, тот же `paymentIntentId`, `clientSecret` не `null` | US5-AC4 | Sanity · P0 · Functional |
| TC-017-270 | повтор DEPOSIT (`S-DEP`) | `paymentMode = 'DEPOSIT'`, тот же `paymentIntentId` | US5-AC4 | Regression · P1 · Functional |
| TC-017-271 | 2 одинаковых запроса параллельно (гонка `23505`) | оба 201 с одной `reservationId`; 1 PaymentIntent | US5-AC4 | Sanity · P1 · Negative (EG) |

### BVA-10 · Сроки GDPR-purge (FR-1723)

- **Traceability**: FR-1723 · T077, T082 · `tests/int/gdpr-purge.int.spec.ts` · US5-AC5, SC-005
- **Technique**: BVA (90 д ± 1 с, 365 д ± 1 с) + Decision Table (статус брони × спор по заказу) + Error Guessing
- **Audit metadata contract**: Telegram cancellation пишет keyed pseudonym `metadata_json.chatRef`, не сырой `chatId`; purge очищает `chatRef` и исторический сырой `chatId` после retention. Regression — TC-017-348. Multi-batch progress использует стабильный keyset/id-предикат, а не повторно меняющийся `updated_at`; regression — TC-017-349.
- **Pre-conditions**: брони с ПДн `customer_name = 'PII Name 017'`, `customer_phone = '+79990001717'`, `customer_notes = 'note-017'`, `ai_triage_json = {"risk": "low"}`, `settlement_json = {"clientId": <CLIENT-A>, "coveredByCredit": [...]}`; заказ `customer_email = 'pii-017@example.test'`; статусы и времена из строки (смещения от T0).
- **Execution Steps**: выполнить `runGdprPurge(payload, { now: T0 })`, затем повторить ту же фикстуру с `{ now: T0 + 80 д + 1 с }`; проверить PII после каждого запуска.
- **Expected (обозначения)**: «анонимизирована» = `customer_name = 'Anonymized Client'`, `customer_phone = '••••••'`, `customer_notes IS NULL`, `ai_triage_json IS NULL`, в `settlement_json` нет `clientId`; «сохранена» = все поля прежние.
- **Post-conditions**: удалить фикстуры.

| TC | Бронь / заказ | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-272 | `BOOKED`, `end_time = T0 − 90 д − 1 с` | анонимизирована | US5-AC5 | Sanity · P0 · Boundary |
| TC-017-273 | `BOOKED`, `end_time = T0 − 90 д` | анонимизирована/очищена (inclusive `<=`) | US5-AC5 | Regression · P1 · Boundary |
| TC-017-274 | `BOOKED`, `end_time = T0 − 90 д + 1 с` | сохранена | US5-AC5 | Regression · P2 · Boundary |
| TC-017-275 | `RELEASED`, `updated_at = T0 − 90 д − 1 с` | анонимизирована | — | Sanity · P1 · Boundary |
| TC-017-276 | `RELEASED`, `updated_at = T0 − 90 д + 1 с` | сохранена | — | Regression · P2 · Boundary |
| TC-017-277 | `PENDING_APPROVAL`, `end_time = T0 − 91 д` | анонимизирована | US5-AC5 | Sanity · P0 · Functional |
| TC-017-278 | `BOOKED`, `end_time = T0 + 1 д` | сохранена | US5-AC5 | Sanity · P0 · Negative |
| TC-017-279 | заказ `refund_failed`, `end_time = T0 − 200 д` | reservation PII и `orders.customer_email` сохранены (открытый спор) | US5-AC5 | Sanity · P0 · Negative |
| TC-017-280 | заказ `refund_failed`, `end_time = T0 − 365 д − 1 с` | reservation PII и `orders.customer_email` анонимизированы: deadline = T0−1s, inclusive cap уже наступил | US5-AC5 | Sanity · P1 · Boundary |
| TC-017-281 | заказ `refund_failed`, `end_time = T0 − 365 д` | reservation PII и `orders.customer_email` анонимизированы (exact inclusive cap) | US5-AC5 | Regression · P1 · Boundary |
| TC-017-282 | заказ `paid_requires_resolution`, `end_time = T0 − 365 д + 1 с` | reservation PII и `orders.customer_email` сохранены: deadline = T0+1s ещё не наступил | — | Regression · P2 · Boundary |
| TC-017-283 | спор разрешён (`refund_failed` → `refunded`; `audit_events(action='order.money_dispute_resolved', aggregate_id=<orderId>, created_at=T0 − 10 д)`), `end_time = T0 − 200 д` | reservation PII и `orders.customer_email` сохранены при первом запуске `now = T0`; оба анонимизированы после второго при `now = T0 + 80 д + 1 с` (порог считается от события разрешения) | US5-AC5 | Regression · P1 · Boundary |
| TC-017-284 | заказы `processing` и terminal (`completed`), `updated_at = T0 − 91 д` | у обоих `orders.customer_email = 'anonymized@gdpr.local'` | — | Regression · P1 · Functional |
| TC-017-285 | повторный прогон по фикстуре TC-017-272 | 0 изменённых строк | — | Sanity · P1 · Negative |
| TC-017-286 | 1 201 подходящая бронь | все анонимизированы; ни один `UPDATE` не затронул > 500 строк (батчи 500 / 500 / 201) | — | Regression · P2 · Boundary |
| TC-017-287 | бронь с визитом, `end_time = T0 − 91 д` | `clientId` удалён, `coveredByCredit` сохранён; строки `credit_ledger` (`client_id`, `source_ref = booking:res<id>…`) не тронуты | — | Regression · P1 · Functional |

### EP-13 · ICS, GET-ссылки брони, OTP, секрет (FR-1724)

- **Traceability**: FR-1724 · T078, T079, T080, T083 · `tests/int/booking-links.int.spec.ts`, `tests/int/calendar-feed.int.spec.ts`, `tests/int/trust-gate.int.spec.ts` · US5-AC6, US5-AC7, EDGE-23
- **Technique**: Equivalence Partitioning; Error Guessing (инъекции, гонка OTP); BVA по `attempts`
- **Pre-conditions**: бронь `S-IN` `BOOKED` с известными cancel/reschedule-токенами; для 293–294 — бронь `RELEASED`; intent с OTP для 296–298; новый IP на строку (кроме 295).
- **Execution Steps**: запрос / вызов строки; прочитать статус, тело, состояние БД.
- **Post-conditions**: `cleanupSeedData`; удалить intents.

| TC | Вход | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-288 | название услуги `Deep\rATTENDEE:mailto:attacker@evil.test` в ICS-фиде | ни одна строка фида не начинается с `ATTENDEE:mailto:attacker@evil.test`; в `SUMMARY` нет `\r` | US5-AC6 | Sanity · P0 · Security |
| TC-017-289 | имя клиента `Ann\r\nX-INJ:1` | `\r\n` нормализован и экранирован; строки `X-INJ:1` нет | US5-AC6 | Regression · P2 · Security |
| TC-017-290 | имя клиента `A\u0007B` | в фиде `AB` | — | Regression · P3 · Negative |
| TC-017-291 | `GET /api/booking/99999999/cancel?cancelToken=x` и `GET /api/booking/<id>/cancel?cancelToken=<чужой>` | оба `404 {"error":"BOOKING_LINK_INVALID"}`, тела побайтно равны | US5-AC7 | Sanity · P0 · Security |
| TC-017-292 | то же для `/reschedule?rescheduleToken=` | оба `404 BOOKING_LINK_INVALID`, тела равны | US5-AC7 | Sanity · P0 · Security |
| TC-017-293 | `GET /reschedule` для `RELEASED`-брони с неверным токеном | `404 BOOKING_LINK_INVALID`, а не `422 BOOKING_NOT_ACTIVE` (статус не раскрывается) | US5-AC7 | Sanity · P0 · Security (EG) |
| TC-017-294 | `GET /reschedule` для `RELEASED`-брони с верным токеном | `422 BOOKING_NOT_ACTIVE` (прежний ответ) | US5-AC7 | Regression · P1 · Functional |
| TC-017-295 | 11 GET-запросов за 60 с с `203.0.113.95` | 11-й → 429 `RATE_LIMITED` | US5-AC7 | Sanity · P1 · Negative |
| TC-017-296 | intent `attempts = 0`; 10 параллельных неверных OTP | `attempts = 5`, статус `dead`; все ответы 403 (`OTP_INVALID` / `INTENT_DEAD`); инкрементов сверх 5 нет | — | Sanity · P0 · Security |
| TC-017-297 | `attempts = 4`, верный OTP | 201, бронь создана | — | Regression · P1 · Boundary (BVA) |
| TC-017-298 | `attempts = 5`, верный OTP | 403 `INTENT_DEAD` | — | Regression · P1 · Boundary (BVA) |
| TC-017-299 | `recipientHash('a@b.test')` и `auditChatRef(secret, 'TELEGRAM_CLIENT', '7002001')` при пустом `PAYLOAD_SECRET` | оба throw; хэш с `'no-secret'` не вычисляется, сырой `chatId` не попадает в audit | US5-AC8, EDGE-23 | Sanity · P1 · Security |

### BVA-11 · Окно дня доступности (FR-1725, NFR-1701)

- **Traceability**: FR-1725, NFR-1701 · T084, T085, T086, T087 · `tests/int/availability.int.spec.ts`, `tests/int/availability-perf.int.spec.ts`, `tests/int/telegram-client.int.spec.ts` · US6-AC1, EDGE-19
- **Technique**: BVA (полночь, DST, буфер 240) + Equivalence Partitioning + Error Guessing
- **Pre-conditions**: `ShopSettings.timeZone` из строки; `S-IN`; брони ресурса вставлены SQL-фикстурой; эталон — тот же расчёт без ограничения окна (все строки ресурса).
- **Execution Steps**: `resolveAvailability` для даты строки (или действие строки); сравнить с эталоном.
- **Post-conditions**: удалить фикстуры; вернуть `ShopSettings.timeZone`.

| TC | Вход | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-300 | `Europe/Berlin`, `2027-03-28` (23-часовой день) | запрос ограничен `[2027-03-27T23:00Z − 240 мин; 2027-03-28T22:00Z + 240 мин)` (для B-tree-варианта нижняя граница − 720 мин); слоты равны эталону | EDGE-19 | Sanity · P1 · Boundary |
| TC-017-301 | `Europe/Berlin`, `2027-10-31` (25-часовой день) | окно `[2027-10-30T22:00Z − 240 мин; 2027-10-31T23:00Z + 240 мин)`; слоты равны эталону | EDGE-19 | Regression · P2 · Boundary |
| TC-017-302 | `Europe/Moscow`; бронь накануне 23:00–01:00 местного | слоты 00:00–01:00 запрошенного дня заняты | US6-AC1, EDGE-19 | Sanity · P1 · Boundary |
| TC-017-303 | бронь накануне с концом в 23:50 и `buffer_after_min = 240` | запрошенный день занят до 03:50 | EDGE-19 | Regression · P2 · Boundary |
| TC-017-304 | продукт с `bufferBeforeMin = 240` | сохранён | — | Regression · P2 · Boundary |
| TC-017-305 | продукт с `bufferBeforeMin = 241` | ошибка валидации; продукт не сохранён | — | Sanity · P1 · Boundary |
| TC-017-306 | ≥ 50 000 броней ресурса за прошлые месяцы; `EXPLAIN` busy-запроса | в плане `Index Scan` или `Bitmap Index Scan` по `slot_reservations`, нет `Seq Scan on slot_reservations`; результат равен эталону | US6-AC1 | Sanity · P1 · Performance |
| TC-017-307 | `cooldowns`: 10 000 живых пар `chatId:action` + новая; отдельный expired fixture | полная живая map → `overflow` и fail-closed для нового key, размер 10 000, ни один live cooldown не вытеснен/не сброшен; expired-only fixture возвращает `evicted-expired` | — | Regression · P2 · Boundary |
| TC-017-308 | callback `c:ack:<orderId>` из чата, не связанного с заказом | cooldown не выставлен; следующий callback из связанного чата не получает `cooldown` | — | Regression · P1 · Negative (EG) |

### TC-017-309: Латентность availability на 50 000 броней

- **Traceability**: NFR-1701, FR-1725 · T087 · US6-AC1, SC-005
- **Tier / Priority / Type / Technique**: Extended / P2 / Performance / Equivalence Partitioning (нагрузочный профиль)
- **Pre-conditions**: локальный Postgres 16 (прогретый); ≥ 50 000 исторических броней на одном ресурсе; slot cache выключен.
- **Test Data**: 200 последовательных `GET /api/availability?service=<S-IN>&date=<D>`.
- **Execution Steps**: прогнать harness `tests/int/availability-perf.int.spec.ts`; сохранить JSON с перцентилями.
- **Expected Result**: p95 < 50 мс, p99 < 120 мс; JSON в `specs/017-code-review/evidence/nfr-1701-latency.json`.
- **Post-conditions**: удалить сид-брони.

---

## 9. Гейты и гигиена (FR-1726, FR-1727, NFR-1703..NFR-1706)

### EP-14 · Pre-push hook и наборы тестов (FR-1726)

- **Traceability**: FR-1726 · T001, T002, T071, T094 · US6-AC2, SC-006
- **Technique**: Equivalence Partitioning; Error Guessing (симуляция сбоя)
- **Pre-conditions**: чистый клон ветки; Docker Postgres из `test.env` (кроме 313).
- **Execution Steps**: действие строки; прочитать exit code и вывод.
- **Post-conditions**: `git checkout -- .` для внесённых ошибок.

| TC | Действие | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-310 | `pnpm install` в чистом клоне | `git config core.hooksPath` = `.githooks`; `.githooks/pre-push` исполняемый (`git ls-files -s` → `100755`) | US6-AC2 | Smoke · P0 · Functional |
| TC-017-311 | `git push` чистого дерева | hook выполняет `pnpm validate`, `pnpm lint`, `pnpm test:int` по порядку; exit 0 | US6-AC2 | Sanity · P0 · Functional |
| TC-017-312 | в `src/lib/booking/bookingService.ts` добавлено `const x017: number = 'a'` | hook exit ≠ 0 на шаге `validate`; push отклонён | — | Regression · P1 · Negative |
| TC-017-313 | Postgres остановлен | hook exit ≠ 0 с подсказкой `docker compose up -d` до запуска тестов | — | Regression · P2 · Negative |
| TC-017-314 | `pnpm test:int -- --reporter=json` | в отчёте есть зелёные suites `memberships-ledger`, `memberships-settlement`, `memberships-api`, `payments-webhooks`, `refunds-guards`, `telegram-outbox`, `staff-card`, `schema-parity`, `client-ip`, `owner-alerts` | US6-AC2 | Sanity · P1 · Functional |
| TC-017-315 | go/no-go волны | `specs/017-code-review/evidence/wave-a-e2e.log` и `wave-b-e2e.log` существуют, итог без `failed` | — | Extended · P1 · Functional |

### EP-15 · Гигиена (FR-1727)

- **Traceability**: FR-1727 (a–d) · T001, T088, T089, T090, T091 · `tests/int/hygiene.int.spec.ts` · US6-AC2, US6-AC3
- **Technique**: Equivalence Partitioning; BVA для DST в письмах
- **Pre-conditions**: окружение строки; страница услуги `S-IN`; бронь на `2027-03-15T10:00:00Z`.
- **Execution Steps**: действие строки; прочитать вывод / HTML / тело письма.
- **Post-conditions**: восстановить `process.env` и `ShopSettings.timeZone`.

| TC | Вход | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-316 | чистый клон: `pnpm install && pnpm validate && pnpm lint` | все exit 0; в выводе нет `ERR_PNPM_IGNORED_BUILDS` | US6-AC2 | Smoke · P0 · Functional |
| TC-017-317 | `SITE_NAME="Undre Studio"`, страница «Deep Tissue 60» | `<title>` = `Deep Tissue 60 \| Undre Studio` | US6-AC3 | Sanity · P1 · Functional |
| TC-017-318 | `SITE_NAME` не задан | `<title>` = `Deep Tissue 60`; строки `Payload Ecommerce Template` нет ни на одной странице | US6-AC3 | Sanity · P1 · Negative |
| TC-017-319 | письмо о брони, `Europe/Moscow`, локаль en | строка времени равна `Intl.DateTimeFormat('en', { timeZone: 'Europe/Moscow', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })` от `2027-03-15T10:00:00Z` (13:00, метка `GMT+3`) | US6-AC3 | Sanity · P1 · Functional |
| TC-017-320 | то же для `America/New_York` | эквивалент 06:00 с меткой `EDT` (после перехода на летнее время 2027-03-14) | US6-AC3 | Regression · P2 · Boundary |
| TC-017-321 | admin-список `consent-records`; конфиг `MembershipPlans` | список открывается без ошибок, колонки `acceptedAt` нет; у полей `MembershipPlans` нет `localized: true` | — | Regression · P3 · Functional |

### EP-16 · NFR-гейты (NFR-1703..NFR-1706)

- **Traceability**: NFR-1703, NFR-1704, NFR-1705, NFR-1706 · T003, T014, T069, T070, T071, T093, T094 · SC-001, SC-006
- **Technique**: Equivalence Partitioning (гейт × артефакт-пруф)
- **Pre-conditions**: ветка волны; для 323 — доступ к Restic S3 и scratch-БД.
- **Execution Steps**: выполнить гейт строки; сохранить evidence.
- **Post-conditions**: удалить scratch-БД drill.

| TC | Гейт | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-322 | NFR-1703: пустой Postgres 16 → `payload migrate` → `tsx scripts/apply-nonlocking-ddl.ts` → fail-closed readiness → smoke (бронь + grant/consume/restore пакета) | ≤ 60 с включая Expand completion; 0 ручных DDL; missing/invalid concurrent index или unvalidated FK блокирует readiness; лог `evidence/fresh-deploy.log` | SC-001 | Extended · P1 · Performance |
| TC-017-323 | NFR-1703: Restic restore drill последнего nightly снапшота на scratch; reconcile Stripe refunds and all restored non-terminal refund cases before reopening; isolated `runGdprPurge` first | возраст снапшота ≤ 24 ч (RPO); восстановление + smoke ≤ 4 ч (RTO); settled refund/order/entitlement effects restored idempotently; terminal no-refund/no-pending resumes only the same job/attempt/key; unresolved/ambiguous state retains barrier and forbids reject/create; retention/prune policy checked, PII сверх retention удалены; отчёт `evidence/restore-drill.md` | US2-AC12, EDGE-27 | Extended · P0 · Functional · Drill |
| TC-017-324 | NFR-1704: полный `pnpm test:int` + `pnpm test:e2e` | 0 падений; переписанные тесты (`prepaid-booking.int.spec.ts:185-194`, `refund-policy`, `deposit-flow`) с trace-комментарием FR; у каждого FR/AC есть F/B-TC (`rtm-matrix.md` §1) | SC-006 | Extended · P1 · Functional |
| TC-017-325 | NFR-1704: `pnpm build`, `pnpm audit --audit-level=high` | оба exit 0 | SC-006 | Sanity · P1 · Functional |
| TC-017-326 | NFR-1705: `git diff <base>..HEAD -- package.json` | ключи `dependencies` и `devDependencies` без новых пакетов | — | Sanity · P1 · Negative |
| TC-017-327 | NFR-1706: независимый `/speckit.code-review` волны (провайдер ≠ исполнитель) | 0 открытых BLOCKER/CRITICAL из `[F-01]`..`[F-24]` в скоупе волны и 0 новых в затронутых файлах; отчёт в `reviews/` | SC-006 | Extended · P1 · Functional |

---

## 10. Exploratory Charters (Risk ≥ 20)

Сессии по 30–60 мин, заметки и находки — в `specs/017-code-review/evidence/ec-NN.md`; дефекты — по шаблону §12.

### EC-01 · FR-1701 · 45 мин · Миграция против push-схемы

- **Mission**: найти расхождения миграции и Payload push, которые parity-diff может пропустить.
- **Areas**: имена FK и `ON DELETE`, порядок значений enum, default `plan_versions.currency`, колонки `payload_locked_documents_rels`, `plan_versions_rels.path`, индексы `000003` поверх таблиц `000002`, повторный `up()` после убийства процесса посреди миграции.
- **Oracles**: diff `pg_dump --schema-only`; Payload admin открывает 5 коллекций без ошибок; `payload migrate:status`.

### EC-02 · FR-1702 · 30 мин · Snapshot во всех режимах брони

- **Mission**: убедиться, что `settlement_json` пишется и защищён во всех путях создания и изменения брони.
- **Areas**: FREE / DEPOSIT / FULL_PREPAYMENT / composite / гость / trust fast path / перенос (snapshot сохраняется); редактирование брони в admin UI (поле видно, но не редактируется); GraphQL, если включён (field access).
- **Oracles**: форма data-model §4; restore после переноса использует тот же snapshot.

### EC-03 · FR-1703 · 30 мин · Стабильный контракт `grantRef` / `grant_ref_id` / `grantId`

- **Mission**: убедиться, что Payload-поле и JSON-ключ не переименованы, а raw SQL не расходится с DB-колонкой.
- **Areas**: `CreditLedger.grantRef` и `payload-types.ts`; запрет Payload-поля `grant`; поиск raw-SQL `grant_id` (должно быть 0) и `grant_ref_id` во всех consume/restore/expire; JSON `coveredByCredit[].lots[].grantId`; relationship «лот» в admin UI; N-1 image smoke.
- **Oracles**: 0 raw-SQL обращений к `grant_id`; `grantRef` и `grantId` присутствуют; admin показывает связь с лотом; TC-017-347 проходит после отката на N-1.

### EC-04 · FR-1704 · 60 мин · Stripe CLI: повторы, порядок, Dashboard

- **Mission**: сломать идемпотентность и порядко-устойчивость реальными последовательностями Stripe.
- **Areas** (staging, Stripe test mode, `stripe listen --forward-to`): `stripe events resend evt_…`; задержка эндпоинта (out-of-order); возврат из Dashboard до и после `succeeded`; несколько частичных возвратов подряд (кумулятивный `amount_refunded`); `charge.dispute.created` (не обрабатывается — не должен давать 5xx); повтор старых событий после деплоя (legacy-ключи `pi_…`); F/B для refund использует persisted per-attempt `refund-<orderId>:<attemptId>` key; legacy events with historical PI inbox keys remain replay-only and never authorize a new create.
- **Oracles**: матрица data-model §5.2; 5xx только для ожидаемых ретраев; след в `payment_events` / `audit_events`.

### EC-05 · FR-1709 · 45 мин · Тур по точкам освобождения

- **Mission**: найти потерю или удвоение визитов на освобождении слота.
- **Areas**: 6 точек × лоты у порога 7 дней; повторный restore restore-лота; перенос → отмена; staff reject после частичной оплаты; отмена в Telegram сразу после ack; гонка holdSweep и оплаты; поздняя оплата → отмена с новым поколением restore-ключа.
- **Oracles**: SC-003 по каждому лоту; `availableBalance`; история ledger.

### EC-06 · FR-1711 · 45 мин · Бронь за визиты глазами клиента и персонала

- **Mission**: проверить сквозной опыт брони, полностью оплаченной визитами.
- **Areas**: IN/OUT_CALL, composite, частичное покрытие, approve/reject, письма ru/en, Telegram-карточка, кабинет клиента и админка, holdSweep через 20 мин, отклонение booking order в `checkout-confirm`.
- **Oracles**: data-model §5.1; текст FR-1711; письма.

### EC-07 · FR-1713 · 45 мин · Злоупотребление API абонементов

- **Mission**: найти обход проверок покупки и подтверждения.
- **Areas**: варианты `Origin` (`null`, `https://shop.example.evil.test`, другой регистр хоста, хвостовая точка, порт); fuzz `versionId` (строки, массивы, объекты, отрицательные, `1e3`); ключи rate limit (IP против userId); fuzz токенов `checkout-confirm`, перебор `orderId`; `GET /buy` с `javascript:` и `//evil` в параметрах; `/me` с подменой сессии.
- **Oracles**: contracts §1 и §7; 0 ответов 500; 0 сессий оплаты без всех проверок.

### EC-08 · FR-1717 · 45 мин · Реальный бот на dev-инстансе

- **Mission**: проверить доставку и деградацию outbox против настоящего Telegram API.
- **Areas**: поток 429 (40 карточек подряд); сотрудник заблокировал бота; правка сообщений старше 48 ч (`message can't be edited`); текст длиннее 4096 символов; markup с 4 кнопками; перезапуск воркера посреди отправки (lease); `dead` → письмо владельцу.
- **Oracles**: ST-06; письмо FR-1728; статусы outbox.

### EC-09 · FR-1707 · 60 мин · Late-payment clock и реальный `23P01`

- **Mission**: найти путь, где поздняя оплата подтверждает уже начатую услугу или оставляет частичный debit/generation/snapshot после exclusion conflict.
- **Areas**: `admittedAt = start−ε/start/start+ε`; captured clock против lock/commit time; resource/client lock interleavings; реальный concurrent `23P01`; consume/allocation/generation/snapshot/reservation UPDATE внутри одного SAVEPOINT; insufficient balance; rollback retry.
- **Oracles**: FR-1707/EDGE-07/14; только `< start_time` может дать `BOOKED`; prior balance/generation/snapshot неизменны после `ROLLBACK TO SAVEPOINT`; resolution/audit/inbox committed. Опорные TC: 380, 382; UAT-002/004.

### EC-10 · FR-1708 · 60 мин · Refund finality, aged key и stale worker

- **Mission**: сломать границу между provider observation, durable attempt и DB finality, не создавая второй refund.
- **Areas**: `succeeded/pending/requires_action/failed/canceled`; amount/currency mismatch; cached error; aged key; PI+key/metadata lookup; Dashboard/partial refund; webhook/worker оба commit orders; crash after Stripe success; unknown same-attempt/key reconciliation; definitive-failure new generation/attempt/job/key.
- **Oracles**: FR-1708 table/EDGE-33/34; expected-attempt CAS; stale 0-row no-write; unknown/pending сохраняют barrier; только terminal no-refund/no-pending разрешает retry. Опорные TC: 376–378; UAT-004.

### EC-11 · FR-1718 · 60 мин · Telegram admission, cutoff и durable job

- **Mission**: найти ложный dedup, потерю действия после rollback или расхождение restore/job admission clock.
- **Areas**: exact 7-day boundary; reused old `update_id`; physical purge lag; handler/commit fault; `admittedAt < start−cutoff` equality; rollback retry с новым instant; paid pre/post-cutoff и zero-PI; network spy внутри trx; N-created pending job.
- **Oracles**: FR-1718/EDGE-15/30; admission удаляет expired same-key до insert; один instant для restore/job; claim+domain+restore+attempt/job+outbox atomic; post-commit network. Опорные TC: 384, 386; UAT-003/004.

### EC-12 · FR-1723 · 60 мин · Retention anchors и повторные sweeps

- **Mission**: проверить, что повреждённый timestamp не оставляет PII навсегда и не продлевает retention.
- **Areas**: null/invalid `end_time`, `updated_at`, `created_at`, `expires_at`; quarantine из normal reads; 24 h repair; 7 d conservative purge; repeated bounded sweeps без оператора; financial refs; dispute hard cap.
- **Oracles**: FR-1723/EDGE-31; alert без ПДн; после 7 d PII отсутствует, non-PII financial refs сохранены; повторный sweep меняет 0. Опорный TC: 383; UAT-005.

### EC-13 · NFR-1703 · 60 мин · N-1 rollback и post-restore recovery

- **Mission**: проверить реальный compatibility image и restore drill, а не только наличие документов.
- **Areas**: immutable backport/image digest; `grant_ref_id`, `package_refund_markers`, `refund_attempt_id`, registered job; negative production boot; N-created replay; webhook/worker races; lost job/attempt; ambiguous provider evidence; traffic/workers closed; isolated `gdprPurge`; RPO/RTO.
- **Oracles**: NFR-1703/EDGE-27/29; 0 duplicate grants/jobs/refunds, 0 spendable revoked visits, 0 stale overwrites; unknown outcome resumes same attempt/job/key; definitive failure creates new generation/attempt/job/key after terminal absence; purge before reopen. Опорные TC: 364, 373; UAT-001/007.

---

## Supplemental Clarification Tests (Q6–Q9)

- **Traceability**: FR-1719, FR-1722, FR-1723 · T052, T074, T077
- **Pre-conditions**: валидные тестовые товары и брони; FX-CLOCK; для staff-карточки — исходная карточка с `fp8`; для маршрутов — отдельно availability и trust-cookie booking.
- **Execution Steps**: выполнить действие из строки; проверить ответ маршрута, состояние брони/outbox или результат `runGdprPurge`.
- **Post-conditions**: `cleanupSeedData`; удалить Telegram outbox и GDPR fixtures.

- **Technique**: Equivalence Partitioning

| TC | Вход / граничное условие | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-328 | у брони меняется только `end_time`, затем нажимается `approve` по старой карточке | `ALREADY_PROCESSED`; бронь не изменена; для нового слота поставлена свежая карточка | US4-AC3 | Sanity · P1 · Negative |
| TC-017-329 | пустой `items[]` в availability и trust-cookie booking | оба маршрута возвращают `422 COMPOSITE_INVALID`; бронь не создана | US5-AC3 | Sanity · P0 · Negative |

- **Technique**: BVA (TC-017-330…334)

| TC | Вход / граничное условие | Expected Result | Трасса | Tier · P · Type |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-330 | в availability и trust-cookie booking `items[]` содержит ровно 6 валидных позиций | оба маршрута проходят проверку cardinality; composite derivation включает все 6 позиций | US5-AC3 | Regression · P1 · Boundary |
| TC-017-331 | в availability и trust-cookie booking `items[]` содержит 7 позиций | оба маршрута возвращают `422 COMPOSITE_TOO_LONG`; бронь не создана | US5-AC3 | Sanity · P0 · Negative |
| TC-017-332 | недиспутный terminal order (`completed`), `updated_at = T0 − 90 д` | `orders.customer_email` анонимизирован (inclusive `<=`) | US5-AC5 | Regression · P1 · Boundary |
| TC-017-333 | order `refund_failed` без linked reservation и без resolution event, `created_at = T0 − 365 д − 1 с` | `orders.customer_email` анонимизирован: deadline = T0−1s, inclusive hard cap уже наступил; anchor — `orders.created_at` | US5-AC5 | Regression · P1 · Boundary |
| TC-017-334 | `items[]` содержит ровно 1 валидную позицию `S-IN` в availability и trust-cookie booking | availability успешен; booking возвращает `201` и создаёт одну бронь | US5-AC3 | Regression · P1 · Boundary |

## 10.1. Дополнительные регрессии ревью Qoder и governance-гейты

Общие правила: каждая строка ниже — отдельный TC с `Traceability`, `Tier`, `Priority`, `Type`, `Technique`; предусловия и шаги наследуются из указанной фикстуры, если строка не задаёт иное. Все DB-оракулы используют `grant_ref_id`; JSON-оракулы — `grantId`.

### QR-01 · Полный refund и восстановление рефанда (QODER-F08/F09/F16)

- **Traceability**: FR-1704, FR-1708, FR-1709, FR-1728 · T017, T022, T025, T026, T033, T057 · US2-AC8, US2-AC9, EDGE-09, EDGE-11.
- **Pre-conditions**: FX-DB-TEST, FX-STRIPE, FX-RESEND; заказ и пакет созданы каноническим PI; FX-CLOCK.
- **Execution Steps**: выполнить сценарий строки, затем прочитать заказ, броню, membership, ledger, inbox/payment/audit и журнал Resend.
- **Post-conditions**: `cleanupSeedData`; удалить membership/ledger/inbox тестового клиента.

| TC | Вход / действие | Expected Result | Трасса | Tier · P · Type · Technique |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-335 | заказ `refund_failed` после definitive `failed/canceled`; reconciliation fully paginates terminal no refund/no pending and records fresh `reconciledAt`; staff `retry` body содержит `changeRecordId`, сервер подтверждает provider exclusion record; staff `retry` создаёт новую generation/attempt/job/key; Stripe → success | route возвращает `202 RefundAdmissionAccepted`; retry атомарно пишет `order.refund_retry_requested` (`actor_id=<staff>`, reason, `fromStatus='refund_failed'`), CAS по old `refund_attempt_id` + immutable `order.refund_requested.entered`, создаёт новый `attemptId`, `retryGeneration+1`, новый `payment_events(refund.attempt.admitted)` и job с ключом `refund-<orderId>:<newAttemptId>`; old attempt/job/key immutable; worker без второго `approve` → `refunded` + `order.money_dispute_resolved`; repeated retry/reject → `ALREADY_RESOLVED`; pending/ambiguous/unknown/no-quiescence исход reconcilят только old attempt/key, retry manual-only и не создают новый | US2-AC8, EDGE-09/34, QODER-V19-F1 | Sanity · P0 · Functional · ST/EG |
| TC-017-336 | package purchase: membership active, grant 5, consume 2, unused 3; полный `charge.refunded` для канонического PI `<pi>` дважды с одним `event.id` и с новым `event.id` | grant найден по `source_ref = order:<pi>`; membership становится `canceled`; unused remainder 3 сожжён ровно одним `expire` на lot с `source_ref = refund:<pi>:lot:<lotRowId>` (`grant_ref_id = lotRowId`); consumed 2 остаются историческими; duplicate refund не создаёт новых revoke/expire; заказ `refunded`; PII-free owner alert о package revocation | US2-AC9, EDGE-11, QODER-F09, QODER-F16 | Sanity · P0 · Negative · ST/EG |

### QR-02 · Telegram retry и защищённый E2E POST seam (QODER-F10/F14)

- **Traceability**: FR-1718, FR-1726(b), FR-1706 · T045, T051, T059 · EDGE-24.
- **Pre-conditions**: FX-TG, mock handler/BotLike; `E2E_GATEWAY=fake`, `NODE_ENV≠production`; `E2E_RUNTIME_SECRET`, точный site Origin и signed capability с TTL, привязкой к allowlisted fixture/clientId/versionId/PI.
- **Execution Steps**: выполнить строку; проверить HTTP-статус, inbox, вызовы handler/fulfillment, membership/grant и audit.
- **Post-conditions**: удалить inbox/outbox/membership fixtures; восстановить env.

| TC | Вход / действие | Expected Result | Трасса | Tier · P · Type · Technique |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-337 | non-destructive Telegram handler: transient DB-сбой после inbox claim, но до commit доменного действия | route → 5xx; inbox claim откачен, `update_id` снова доступен; retry того же `update_id` выполняет handler ровно 1 раз и коммитит действие; 0 потерянных действий и 0 дублей | QODER-F10 | Sanity · P0 · Negative · EG |
| TC-017-338 | `GET /en/memberships?e2eCheckout=pi_e2e_pkg_…` | страница отдаётся, параметр игнорируется как команда; 0 вызовов fulfillment, 0 grant/membership, 0 Stripe-сессий; GET не мутирует | EDGE-24, QODER-F14 | Sanity · P0 · Security · EP |
| TC-017-339 | `POST /api/e2e/memberships/fulfill` с валидным `X-E2E-Runtime-Secret`, точным `Origin`, signed capability и allowlisted fixture | только fake/non-production; ровно 1 fulfillment/grant/membership; clientId/planVersionId/PI взяты из allowlisted fixture; production guard остаётся вторым рубежом | EDGE-24, QODER-F14 | Smoke · P0 · Security · EP |
| TC-017-340 | тот же POST без secret или с неверным secret | 403 `E2E_FORBIDDEN`; 0 fulfillment/grant/membership | EDGE-24, QODER-F14 | Sanity · P0 · Security · EP |
| TC-017-341 | тот же POST с отсутствующим/чужим `Origin` | 403 `E2E_FORBIDDEN`; 0 fulfillment/grant/membership | EDGE-24, QODER-F14 | Sanity · P0 · Security · EP |
| TC-017-342 | тот же POST без capability, с просроченной/подделанной capability или неизвестным fixture | 403 `E2E_CAPABILITY_INVALID` / `E2E_FIXTURE_FORBIDDEN`; 0 fulfillment/grant/membership; capability нельзя выдать за пределы allowlist | EDGE-24, QODER-F14 | Sanity · P0 · Security · EP |

### QR-03 · Concurrency и масштаб (QODER-F19/F20/F21)

- **Traceability**: FR-1712, FR-1717, FR-1728, NFR-1702 · T030, T050, T057, T058, T061 · EDGE-16, EDGE-25, EDGE-26.
- **Pre-conditions**: FX-CLOCK; реальный PostgreSQL; mock Bot/Resend; OWNER (для 345 — единственный получатель).
- **Execution Steps**: выполнить строку; проверить committed state, счётчики, lease token, backlog и вызовы внешних адаптеров.
- **Post-conditions**: удалить тестовые outbox/ledger/alert fixtures.

| TC | Вход / действие | Expected Result | Трасса | Tier · P · Type · Technique |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-343 | worker A claim с `lease_token=A` и блокируется в send; lease истекает; worker B claim `lease_token=B`, успешно finish; A возобновляется и finish/fail с A | finish A и fail A выполняют CAS `id + status='sending' + lease_token=A` и затрагивают 0 строк; статус/sent_message_id worker B не перезаписаны; A не может заменить результат на stale error/success | EDGE-16, QODER-F19 | Regression · P1 · Negative · ST/EG |
| TC-017-344 | 1 201 просроченный lot с остатком > 0; один `runExpirySweep(now=T0)` | keyset-страницы 500/500/201 под одним captured `now`; backlog после запуска 0; ровно 1 201 `expire`, каждый с `grant_ref_id = lotId`; нет отрицательных остатков/повторов; метрика backlog сохранена | EDGE-25, QODER-F20 | Regression · P1 · Functional · BVA/Perf |
| TC-017-345 | два параллельных failure одного типа в один UTC hour; единственный OWNER; Resend 200 | check+insert throttle claim атомарны; ровно 1 письмо и 1 throttle record, второй вызов `'throttled'`; 0 ПДн в теле; race не отправляет второе письмо | EDGE-26, QODER-F21 | Sanity · P0 · Negative · Concurrency |

### QR-04 · Deployment, privacy, catalog, restore и backup (QODER-F11/F12/F13/F15/F17/F22)

- **Traceability**: FR-1703, FR-1709, FR-1714, FR-1721, FR-1723, NFR-1703, NFR-1706 · T004, T019, T038, T062, T070, T077, T082, T096, T097, T098 · EDGE-17, EDGE-20, EDGE-23, EDGE-27, EDGE-29, EDGE-31.
- **Pre-conditions**: staging/scratch PostgreSQL 16, Restic S3, Cloudflare Tunnel или закрытый origin, N-1 baseline image; обезличенные fixtures.
- **Execution Steps**: выполнить строку и сохранить Level 1 Evidence в `specs/017-code-review/evidence/`.
- **Post-conditions**: удалить scratch DB, вернуть env/topology, закрыть внешние probe-сессии.

| TC | Вход / действие | Expected Result | Трасса | Tier · P · Type · Technique |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-346 | both-mode deploy gate: (A) `cloudflare` — direct origin probe + CF hostname; (B) `proxy` — versioned Traefik/ingress overwrite config, direct-origin deny, spoofed client XFF/X-Real-IP pass-through negative | A: direct origin недоступен, CF — 200. B: trusted proxy перезаписывает XFF/X-Real-IP; client-supplied pass-through/append не меняет resolved client IP; direct origin вне proxy недоступен; отсутствие overwrite config или успешный spoof блокирует deploy/go-no-go | US5-AC1, EDGE-20, QODER-V19-F4 | Extended · P1 · Security · Exploratory |
| TC-017-347 | до Wave A собран N-1 compatibility image из baseline `814a55bf06830dfd77c227bdb84da95db3392577` + reviewed minimal raw-SQL backport; N развёрнут на `grant_ref_id`; rollback без `down()` | immutable image digest и backport commit зафиксированы; image содержит только compatibility backport, не 017 rollout; admin/ORM и ledger restore/consume/expiry smoke работают на expanded schema с `grantRef`/`grant_ref_id`, без `42703`; время rollback+smoke ≤ 4 ч | QODER-F05, QODER-F13 | Extended · P1 · Functional · Drill |
| TC-017-348 | Telegram cancel создаёт audit metadata и outbox row; затем GDPR purge по брони старше retention и outbox 30-day deadline, включая исторический сырой `chatId`/`to_chat_id`; отдельно rotation fixture `TELEGRAM_OUTBOX_KEY` → `TELEGRAM_OUTBOX_KEY_NEXT` → worker-quiesced script re-encrypt+verify | outbox `to_chat_id` содержит только `tg:v1` AES-256-GCM ciphertext, dispatch decrypts in memory, plaintext/tamper/missing secret fail closed; новый audit содержит только `chatRef = "tg:" + base64url(HMAC-SHA256(PAYLOAD_SECRET, "telegram-chat:" + chatId)).slice(0, 22)` (при пустом секрете — throw), сырого `chatId` нет; purge удаляет/псевдонимизирует `chatRef` и старый `chatId`; linked `chatRef` удаляется по тому же retention deadline, unlinked — через 90 дней после `audit_events.created_at`; ротация секрета не продлевает срок; финансовый ledger/source_ref сохранён; rotation script all-producer shared/exclusive lock + final locked sweep блокирует concurrent enqueue и не оставляет old-key ciphertext; resumable bounded re-encrypts все live rows; corrupt/undecryptable row → nonzero/no key switch/evidence с row ref/counts, после repair resume без пропусков; каждая новая ciphertext открывается `TELEGRAM_OUTBOX_KEY_NEXT`, zero undecryptable live rows до key switch/old-key retirement; `TELEGRAM_OUTBOX_LOOKUP_KEY` и global `PAYLOAD_SECRET` остаются прежними; outbox row физически удаляется в 30 дней; повторный purge идемпотентен | US5-AC8, EDGE-23/31, QODER-F12 | Regression · P1 · Security · ST/EG |
| TC-017-349 | 1 201 подходящая бронь; purge меняет `updated_at`/retention-поля во время батчей | стабильный keyset/id-предикат (`id > lastId` либо эквивалент) не пропускает и не повторяет строки; батчи 500/500/201, ни один UPDATE > 500; все eligible очищены, второй прогон меняет 0 | QODER-F20, QODER-F12 | Regression · P1 · Functional · BVA |
| TC-017-350 | анонимный прямой `GET /api/plan-versions/<V1>` и `<V2>`; затем OWNER-запрос `V1` | аноним `V1` → 404/empty, `V2` → 200; OWNER видит `V1`; старую цену нельзя получить list/direct-by-ID обходом | EDGE-17, QODER-F11 | Sanity · P0 · Security · EP |
| TC-017-351 | два последовательных late-consume/release цикла; между ними пересоздание Payload/service instance | `settlement_json.restoreGeneration` durable и атомарно растёт 0→1→2; restore-ключи `g0/g1/g2` уникальны, повторов/потерь нет; snapshot lots после каждого re-consume указывает на актуальную аллокацию | QODER-F17 | Regression · P1 · Negative · ST/EG |
| TC-017-352 | ST restore state machine: nightly Restic snapshots; restore drill последнего снапшота на scratch; `BACKUP_RETENTION_DAYS=35`; Stripe full refund occurred after snapshot; pre-open reconciliation then isolated `runGdprPurge` | policy хранит nightly snapshots 35 дней и применяет `restic forget --keep-within 35d --prune`; evidence содержит snapshot IDs и prune output; states `restored-closed → reconciled → purged → reopened` только после успешных oracle; unresolved mismatch → `closed/manual-resolution`, purge failure → `closed`, отсутствие reconciliation/purge/policy → drill FAIL; restored order/`package_refund_markers`/package revocation match Stripe before traffic; after purge eligible PII remains deleted | US2-AC12, EDGE-27, QODER-F22 | Extended · P0 · Security · Drill/ST |

### QR-05 · QA-signoff и governance (QODER-F1/F2/F3)

- **Traceability**: NFR-1704, NFR-1706 · T096, T097, T098.
- **Pre-conditions**: соответствующая волна завершена; manual QA и evidence привязаны к commit SHA.
- **Execution Steps**: сформировать `qa/signoff-report.md` и governance evidence; проверить порядок гейтов.
- **Post-conditions**: сохранить отчёт; при BLOCKED остановить code-review/merge.

| TC | Гейт | Expected Result | Трасса | Tier · P · Type · Technique |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-353 | Wave A: Phase 9 завершена, T096 qa-signoff; UAT-001..006 + Wave A часть UAT-007 | `qa/signoff-report.md` содержит трёхпозиционный вердикт `APPROVED` / `APPROVED WITH RISKS` / `BLOCKED`, все Wave A UAT/evidence и SHA; `APPROVED WITH RISKS` требует Residual Risk Register и owner confirmation; только `BLOCKED` запрещает независимый code-review и Wave A go/no-go | QODER-F02 | Extended · P0 · Functional · Gate |
| TC-017-354 | Wave B: Phase 11 завершена, T097 qa-signoff; только Wave B часть UAT-007 | отдельный Wave B signoff с тем же контрактом; `APPROVED` и `APPROVED WITH RISKS` (с register + owner confirmation) допускают code-review/merge и закрытие 017; только `BLOCKED` запрещает цепочку | QODER-F02 | Extended · P0 · Functional · Gate |
| TC-017-355 | T098 governance: planning snapshot, stage tags, requirements audit, analyze и внешние ревью | current v1.11 requirements-audit run #13 PASS, analyze v1.11 PASS, qoder v1.11 review and R1–R9/F1–F5 closure evidence bound to immutable planning SHA; formal analyze/≥2 recognized external reviewer PASS; disposition current findings recorded; missing evidence → governance BLOCKED; run #7–#9 remain historical only | QODER-F01, QODER-F03 | Extended · P0 · Security · Gate |

### QR-06 · Regression follow-up v1.5 (review R2/R3)

- **Traceability**: FR-1704, FR-1705, FR-1709, FR-1718, FR-1719, NFR-1707 · T017, T020, T028, T051, T053, T059 · QODER-F09/F10.
- **Pre-conditions**: Real PostgreSQL scratch DB; injected Stripe event sequence and commit-failure hook; seeded package/booking/staff fixtures.
- **Execution Steps**: Run each row and inspect committed inbox, payment_events, membership, ledger, confirmation row and domain state.
- **Post-conditions**: Remove all test rows; restore injected commit hook.

| TC | Вход / действие | Expected Result | Трасса | Tier · P · Type · Technique |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-356 | full `charge.refunded` arrives before either package fulfillment event; then deliver `checkout.session.completed` and `payment_intent.succeeded` for the same PI | one `package_refund_markers` row `purchase.fully_refunded/REVOKED` exists; both later fulfillment attempts are terminal no-ops; 0 membership/grant; PII-free owner alert is idempotent | EDGE-11, QODER-F09 | Sanity · P0 · Negative · EG |
| TC-017-357 | package A grants 5, booking consumes 2, full refund expires remaining 3; later cancel that booking while membership B is active | settlement preserves `membershipId`; restore resolves PI through the membership grant `source_ref=order:<pi>`, checks `package_refund_markers` under the PI lock, then writes a standalone lot preserving `membership_id` plus immediate expire in the same trx; available balance remains 0; settlement through B cannot consume the revoked 2 visits; replay writes no duplicate restore/expire | EDGE-11, QODER-F09, T047 | Regression · P0 · Negative · EG |
| TC-017-358 | Reject callback `update_id=9301` arms confirmation under pseudonymous lock/barrier key `telegram_confirm:<staffChatRef>:<staffActorRef>:reject:<reservationId>`; inject commit failure; retry the same `update_id=9301` | first transaction's inbox/barrier/action all roll back; retry only arms `first_update_id=9301`, returns `REQUIRES_CONFIRMATION`; action is not executed; raw `chatId` appears only as webhook input before `staffChatRef`/`staffActorRef` HMAC derivation and is absent from lock key, confirmation row, audit and logs | EDGE-18, QODER-F10, QODER-F9 | Sanity · P0 · Negative · EG |
| TC-017-359 | after committed first Reject `update_id=9401`, distinct `update_id=9402` confirms; inject commit failure and retry `9402` | failed transaction rolls back inbox claim, barrier deletion and action; retry of the same distinct second update confirms exactly once; repeated `9402` after committed success is deduped | EDGE-18, QODER-F10 | Regression · P0 · Negative · EG |
| TC-017-360 | `charge.refunded` has missing/non-finite `amount` or `amount_refunded` | handler returns retryable 5xx; 0 `package_refund_markers` rows and no membership/grant/release mutation | EDGE-28, QODER-F09 | Sanity · P0 · Negative · EG |
| TC-017-361 | race full refund vs package fulfillment for the same PI, using separate event IDs and concurrent transactions | shared PI lock serializes both orders; final state has one `package_refund_markers` row and zero spendable package visits (either no grant or canceled membership with all remaining lots expired); no partial grant/refund state | EDGE-11, QODER-F09 | Regression · P0 · Negative · Concurrency |

### QR-07 · Regression follow-up v1.6 (Qoder v1.5 F1–F12)

- **Traceability**: FR-1701, FR-1703, FR-1704, FR-1705, FR-1706, FR-1709, FR-1712, FR-1718, FR-1719, FR-1721, FR-1723, NFR-1703, NFR-1707 · T007, T014, T017, T020, T021, T023, T025, T027, T028, T029, T032, T046, T047, T051, T063, T070, T077, T082. Post-revoke restore assertions are owned by T047/TC-017-357/362/363, not T025.
- **Pre-conditions**: real PostgreSQL 16; FX-CLOCK/FX-STRIPE/FX-RESEND; canonical PI and N-created package/booking fixtures; fault-injection hooks for commit and network calls. Каждая строка — отдельный TC; wildcard fixture TC-017-131 — generic escaping fixture `evt_A1`/`evtXA1`, а не canonical `late:g<n>` oracle.
- **Execution Steps**: выполнить строку; проверить committed DB state, immutable rollback digest/evidence, external-call journal и PII-presence queries. Повторы используют новые Stripe `event.id`, но тот же canonical PI.
- **Post-conditions**: удалить только owned scratch/fixtures; восстановить env, topology и fault hooks.

| TC | Вход / действие | Expected Result | Трасса | Tier · P · Type · Technique |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-362 | booking consumes package grant; pre-refund cancel with original lot expired/<7d creates standalone restore lot; then full package refund; replay refund with a new event ID; later cancel another consumed visit | membership `canceled`; refund enumerates and expires every remaining `grant` and standalone `restore` lot with that factual `membership_id`, including pre-refund restore; available balance `0`; later restore preserves revoked membership and creates standalone restore+immediate expire in one trx; no negative remainder; replay creates no `package_refund_markers` row/expire/membership mutation | US2-AC9, US2-AC10, US3-AC4, EDGE-02/11/29, QODER-F2/F3, T047 | Regression · P0 · Negative · EG/ST |
| TC-017-363 | client has memberships A and B with package lots A/B; FIFO selects A; consume and snapshot one unit; full refund A; later restore that booking; attempt consume through B | `lotBalanceSql`, `LedgerLot`, `ConsumeCreditsResult`, consume row and snapshot preserve A's factual `membership_id`; refund A revokes A and later restore is standalone restore+immediate expire, net zero; B remains `active`, unchanged and spendable; restore resolves canonical PI via A's grant row under sorted PI lock, never caller candidate | US2-AC10, US3-AC4/8, EDGE-11/12/29, QODER-F3, T047 | Regression · P0 · Functional · ST/EG |
| TC-017-364 | DT dual-run shared fixture matrix (fixture × image × provider/DB outcome) on N and reviewed N-1 compatibility image: package/booking/marker/attempt/job/web-cancel fixtures; checkout/PI/full/partial refunds; restore; paid pre/post-cutoff web cancellation и crash-after-Stripe recovery; both webhook/worker commit orders; definitive-failure retry generation/new key only with fully paginated absence + fresh authorized write-quiescence change-record (stale/forged/wrong-scope negatives); production boot guards; sealed destination + `meta_json.toChatRef` card-bound lookup + redaction `enqueueFromStored` pass-through, same-`update_id` replay, cross-actor Reject presses, reschedule invalidation, stale outbox lease-token finish/fail/heartbeat | immutable commit/image digest; normalized ledger/marker/attempt/job/Stripe-effect and Telegram confirmation/actor/update-ID/lease-token outcomes N == N-1 for every fixture; `grantRef`/`grant_ref_id`/`grantId` stable; no duplicate grant/refund/job, web cancel uses exact `origin:'web-cancel'` attempt/job/key and 0 direct Stripe call; sealed card-bound lookup uses stable `TELEGRAM_OUTBOX_LOOKUP_KEY` across encryption-key rotation, authenticates correct chat, wrong/forwarded chat fails, redaction pass-through produces no double-seal; same ID never confirms, cross-actor never combines, stale finish/fail token writes 0, revoked balance 0; retry generation/key behavior identical; fake gateway and missing/invalid `CLIENT_IP_SOURCE` fail closed; missing Telegram security parity disables workers and blocks rollback | US2-AC3/5/7/8/9, US4-AC2/3/6/8, US5-AC10, EDGE-07/11/16/18/20/29, QODER-V19-F5/R2/N1/N2 | Extended · P0 · Security · Drill/DT |
| TC-017-365 | Telegram client decline + paid web `cancelBooking` decision table: (A) paid pre-cutoff with PI; (B) paid post-cutoff with PI; (C) zero-PI/credit-covered. For A inject handler/commit failure and retry; spy on Stripe/Telegram/email while caller DB trx is open; execute durable worker after commit | A: inbox claim, per-origin CAS `orders.status='completed' AND refund_attempt_id IS NULL` → `refund_requested`, domain mutation, cutoff-eligible restore, immutable `order.refund_requested.entered`, registered `order-refund` job `{attemptId,retryGeneration:0,previousAttemptId:null,orderId,pi,idempotencyKey:'refund-<orderId>:<attemptId>',origin:'client-cancel'}` and configured staff outbox with sealed `to_chat_id` ciphertext commit atomically; pre-commit failure rolls back all transaction-owned rows and returns 5xx; retry commits once; 0 network calls in trx; worker attempt commits before network and shares the staff-approve job handler, uses lock/CAS, bounded timeout/stable key, unknown/pending/ambiguous → `refund_requested` barrier + alert/reconcile, success → idempotent `refunded`+audit. D (web paid pre-cutoff): caller trx commits release + per-origin CAS `orders.status='completed' AND refund_attempt_id IS NULL` → `refund_requested` + cutoff-eligible restore + UUID `attemptId`, `retryGeneration=0`, `previousAttemptId=null`, `orders.refund_attempt_id`, immutable `order.refund_requested.entered`, `refund.attempt.admitted` и registered `order-refund` `{origin:'web-cancel',orderId,pi,idempotencyKey:'refund-<orderId>:<attemptId>'}`; 0 network in trx, 0 direct `createRefund`/`cancel-<orderId>`; worker crash-after-Stripe/finalization recovers only exact attempt/job/key. E (web paid post-cutoff): `refund_requested` + immutable `order.refund_requested.entered`, restore only if cutoff-eligible, 0 job/network. B: order `refund_requested`, restore only if cutoff-eligible, 0 client job/network. C: order `cancelled`, restore only if cutoff-eligible, 0 job/network. worker перед initial create проверяет account-scoped grant и fully paginated no-effective-refund/no-pending oracle; external/parallel refund/missing grant → 0 create/barrier+alert; transactional outbox insert failure откатывает domain/claim/admission/job; Staff outbox dispatches only post-commit | US2-AC8, US4-AC7, EDGE-30, QODER-F5/V16-R1/N1 | Regression · P0 · Negative · DT/EG |
| TC-017-366 | GDPR BVA for every waitlist state (`pending/waiting` by `expires_at+90d`; `notified/converted/expired/cancelled` by `updated_at+90d`) and every tg_links class (linked, dispute-linked, unlinked), each at deadline−1s/exact/+1s; null/invalid anchor; 1 201 eligible rows | captured UTC `now`; PII-presence keyset batches 500/500/201; all deadlines inclusive (`now >= deadline`): deadline−1s retained, exact deadline purged, +1s purged; notified PII is not retained indefinitely; dispute hard cap 365d and unlinked `created_at+90d` enforced; invalid anchor alerts/repairs without silent extension; after deadline email/phone/chat_id absent, non-PII financial refs retained; repeat changes 0 | US5-AC9, EDGE-31, QODER-F6 | Regression · P1 · Boundary · BVA |
| TC-017-367 | inspect migration-only `package_refund_markers`; run two concurrent full-refund handlers for same canonical PI using distinct Stripe event IDs; both attempt marker insert | table has `UNIQUE(provider,provider_ref)` and no `payment_events_full_refund_pi_uidx`; inserts use `ON CONFLICT DO NOTHING` and lookup filters full `(provider,provider_ref,event_type,status)` tuple; exactly one marker; both handlers converge on idempotent revoke/no-op with no duplicate expire or spendable balance; partial refund creates none | US2-AC9, EDGE-11/28, QODER-F7 | Regression · P0 · Negative · Concurrency |
| TC-017-368 | guarded `down()` negative matrix: independently seed each of all 8 created tables (`membership_plans`, `plan_versions`, `plan_versions_rels`, `memberships`, `credit_ledger`, `consent_records`, `telegram_staff_confirmations`, `package_refund_markers`); populate `settlement_json`, `lease_token`, `orders.refund_attempt_id`, confirmation slot binding and each of 5 new rel columns; marker/job usage and foreign/owned-object sentinels | every case aborts before first drop with full schema/data snapshot unchanged; 8/8 tables, `refund_attempt_id` and 5/5 rel columns individually covered; empty scratch succeeds and drops T009 concurrent indexes/rel constraints before columns and only migration-owned objects in reverse FK order; marker/job unsafe reconstruction refuses; foreign sentinels/unrelated objects survive | US1-AC3, EDGE-01, QODER-F8 | Regression · P0 · Negative · EG |
| TC-017-369 | charge/refund BVA: missing/non-finite; `charge=0`; negative charge/refund; fractional minor unit; `Number.MAX_SAFE_INTEGER+1`; `refunded>charge`; valid `charge=100, refunded=0`; valid equality `charge=100, refunded=100` | validator requires safe integers, `charge>0`, `0≤refunded≤charge`; zero refund is valid non-full/no `package_refund_markers` row; equality is the only full-refund case and creates one `package_refund_markers` row; every invalid/missing/non-finite case is retryable, returns 5xx/alert, creates no `package_refund_markers` row and performs no revoke/release/grant mutation | US2-AC11, EDGE-11/28, QODER-F12 | Regression · P0 · Boundary · BVA |
| TC-017-370 | initial staff approve с external full refund + delayed webhook и missing account grant; staff approve a refund while reject races with job enqueue; inject a crash after Stripe succeeds but before job finalization; retry/reconcile unknown outcome; separately inject definitive failure and authorized retry | external full refund или missing/stale account grant → `REFUND_QUIESCENCE_REQUIRED`, 0 attempt/job/provider create; committed durable attempt is reject barrier; unknown/pending/crash reconciles same `attemptId`/job/key `refund-<orderId>:<attemptId>` and finalizes once; definitive failed/canceled + fully paginated terminal no-refund/no-pending evidence + server-verified authorized provider write-quiescence change-record creates `order.refund_requested.entered` + new generation/attempt/job/key, old immutable; absent proof manual-only; reject returns `ALREADY_RESOLVED`; N-1 handler resumes N-created pending job without duplicate refund/job | US2-AC8, US4-AC7, EDGE-09/30/34, NFR-1707, QODER-V19-F1 | Regression · P0 · Negative · Concurrency/EG |
| TC-017-371 | in one Telegram staff group, actor A presses Reject once and actor B presses the same card once; then actor A sends a second distinct update; repeat with same `update_id` and missing/invalid `PAYLOAD_SECRET` | staff card-bound lookup uses `meta_json.toChatRef` (not `to_chat_id`), forwarded/wrong-chat card fails; A/B presses remain separate confirmations under `telegram_confirm:<staffChatRef>:<staffActorRef>:reject:<reservationId>`; A's distinct second update confirms exactly once only while stored `slot_fingerprint`/`schedule_version` match; same ID never confirms; actor pseudonym is derived from validated callback author with separate HMAC domain, raw actor/chat IDs are absent from stored rows, locks and logs; missing secret fails closed | US4-AC6, EDGE-18/23, NFR-1707 | Regression · P0 · Security · EG/ST |
| TC-017-372 | `charge.refunded` with valid `charge=100`, `refunded=0` and `refunded=40`; also full refund `refunded=100` | each valid partial is committed and ACKed `200` with alert, no retry, `package_refund_markers` row, order/reservation/entitlement mutation; equality alone enters full-refund path and writes exactly one `package_refund_markers` row/revocation; invalid amounts remain retryable per TC-017-369 | US2-AC11, EDGE-11/28, V16-R4 | Regression · P1 · Functional · DT |
| TC-017-373 | DT/ST restore recovery matrix: checkpoint before successful Stripe refund/non-terminal job; provider settled vs terminal no-refund vs unavailable/ambiguous; fresh vs stale/forged/wrong-scope `changeRecordId`; states `restored-closed → reconciled → purged → reopened` or `closed/manual-resolution` | settled case applies missing `package_refund_markers` row/order status/membership revocation and unused-lot expiry idempotently; terminal no-refund/no-pending resumes only the same durable job/attempt/key when outcome is unknown; after definitive failure + server-verified provider exclusion record creates new generation/attempt/job/key + `order.refund_requested.entered`; invalid proof/unknown/ambiguous keeps traffic/workers closed, retains barrier, permits neither reject nor another create; isolated `gdprPurge` finishes before reopen; RPO/RTO evidence recorded | US2-AC12, EDGE-27, NFR-1703 | Extended · P0 · Functional · Drill/DT/ST |
| TC-017-374 | table-driven `paid_requires_resolution`: full refund already succeeded; confirmed payment with fully paginated terminal no-refund/no-pending + staff approve body `changeRecordId` server-verified provider exclusion record; pending/ambiguous/unavailable/no-quiescence; unresolved state reaches 24h before any job | already-refunded case applies FR-1704 effects with no create; confirmed/no-refund/quiesced route возвращает `202 RefundAdmissionAccepted`; staff approve atomically records actor/reason, transitions to `refund_requested` + immutable `order.refund_requested.entered` and commits one job; reject unavailable; unresolved branch makes no create and registered 15m sweep uses immutable `order.paid_requires_resolution.entered` anchor (legacy `orders.created_at`) to send SLA email to OWNER + configured Instance DevOps at 24h without state change/manual DB edit | US2-AC13, EDGE-32, FR-1708/1723/1728 | Regression · P0 · Functional · DT/ST/EG |

### QR-08 · v1.8 audit/analyze remediation (TC-017-375…386)

- **Traceability**: run #9 V01/V02/C03/C04/F01/F02/F03/F05/F06/F07/F08/U01/U02/U03 и analyze D1/D2/F1/F3/F5/F6/G1/C1/E1; spec v1.8 / plan v1.5; T013/T014/T018/T022/T026/T028/T033/T047/T050/T051/T053/T054/T057/T059/T061/T070/T077/T082.
- **Pre-conditions**: real PostgreSQL 16, injected UTC clock, FX-STRIPE/FX-BOT/FX-RESEND, canonical PI и owned scratch fixtures; network spies запрещают provider I/O внутри domain transaction.
- **Execution Steps**: выполнить строку, зафиксировать committed DB state, external-call journal, timestamps/lease tokens и audit; повторить с новым delivery ID там, где это указано.
- **Post-conditions**: удалить только owned fixtures, восстановить clock/env/topology.

| TC | Вход / действие | Expected Result | Трасса | Tier · P · Type · Technique |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-375 | outbox lease/heartbeat BVA: claim `T0`, heartbeat `T0+9.999s`/`T0+10s`/`T0+30−ε`/`T0+30`; unknown attempts 2→3→4; dispatch 4→5; alert in same/adjacent UTC hour; confirmed sent/permanent no-op | lease 30 s и heartbeat 10 s; stale token finish/heartbeat = 0 rows/no write; unknown never `sent`; alert after exactly 3 unknown, dedupe per row/UTC hour; automatic dispatch stops at `MAX_ATTEMPTS=5`; confirmed sent/permanent no-op resets unknown counter+alert marker; expired lease retries at-least-once | FR-1717/1728, US4-AC8, EDGE-16/26, EC-08 | Sanity · P0 · Boundary · BVA/ST |
| TC-017-376 | DT provider observation × identity/amount/currency: matched `succeeded` full; `pending`; `requires_action`; matched `failed`; matched `canceled`; missing/unknown status; amount mismatch; currency mismatch; transport unknown | только identity-matched `succeeded` + safe-integer `amount===charge.amount>0` + normalized equal currency → expected-attempt CAS `refunded`; `pending/requires_action` retain `refund_requested`; matched `failed/canceled` → `refund_failed`; mismatch/unknown/timeout retain barrier and alert/reconcile; later notification never regresses final DB state | FR-1708, US2-AC8, EDGE-33, EC-10 | Sanity · P0 · Boundary · DT/ST |
| TC-017-377 | account/order-scoped ops quiescence request/verify/status + initial staff/web/Telegram create gate + staff route retry/paid-resolution ingress + aged-key reconciliation DT: PI+key+metadata match; cached error; pending/action-needed; partial refund; external/parallel Dashboard or other-key refund after absence check; unavailable lookup; incomplete pagination; authoritative terminal no-created/no-pending; trusted-ops signer proof enrollment/current→`_NEXT` rotation и issuer `REFUND_QUIESCENCE_ISSUER_SECRET` current→`_NEXT`/retired/wrong-key, ops request/verify/status authorized, unauthorized, expired/replayed/unknown-key proof и same-actor request+verify; quiescence fresh/stale/forged/wrong-scope/absent; ambiguity | initial create требует account-scoped grant (TTL ≤24 h/15-min revalidation) и fully paginated no-effective-refund/no-pending oracle; external full refund/delayed webhook/missing grant → 0 create; lookup полностью пагинирует refunds по canonical PI/charge и матчит metadata `{orderId,attemptId,retryGeneration,idempotencyKey}`, фиксирует fresh `reconciledAt`; cached/pending/partial/Dashboard/unavailable/incomplete не доказывают absence; unknown/pending outcome reconciles only the same `attemptId`/job/key; новый `attemptId`/generation/job/key допускается только после definitive failure + terminal absence + fresh authorized provider write-quiescence change-record; trusted-ops signer использует dedicated `INSTANCE_DEVOPS_PROOF_SECRET`, global `PAYLOAD_SECRET` никогда не покидает signer; `_NEXT` dual-key window принимает оба key-id до retirement; non-OWNER/non-allowlisted/invalid-expired-replayed-unknown-key proof → `401 OPS_PROOF_INVALID`/`403 OPS_FORBIDDEN` и 0 record; same-actor verify → `403 OPS_SEPARATION_REQUIRED`; authorized distinct actors ops request создаёт `PENDING` audit record, второй Instance DevOps verifier выдаёт `GRANTED` только после Stripe Dashboard/key control evidence, staff GET возвращает `changeRecordId`; route принимает только `changeRecordId`, сервер загружает durable audit record и проверяет issuer/key-id/signature, provider audit event, `otherRefundWritersExcluded=true`, account/order/PI/control scope и TTL ≤5 min post-commit/pre-create; non-matching Dashboard refund не terminal success/absence → barrier/manual; issuer current+`_NEXT` принимаются в bounded window, retired/unknown key-id/signature → no grant; restricted key alone fails; missing/stale/forged/wrong-scope/unverifiable → `409 REFUND_QUIESCENCE_REQUIRED`, retry manual-only, barrier сохранён, 0 нового create | FR-1708, US2-AC8/15, EDGE-34, EC-10 | Regression · P0 · Negative · DT/EG |
| TC-017-378 | full-refund webhook, stale worker и concurrent package/client restore: (A) webhook commits first, worker resumes; (B) worker commits first, webhook arrives; replay both | оба после сети приобретают все required preceding locks в NFR-1707 порядке и `refund_resolve_<orderId>` последним; worker final CAS + FR-1704 effects только `status='refund_requested' AND refund_attempt_id=<attemptId>`; stale CAS = 0 rows и no status/release/restore/final-audit write; worker-first делает webhook idempotent no-op; 0 overwrite и 0 double release/restore | FR-1704/1708, NFR-1707, US2-AC14, EDGE-09/33, EC-04/10 | Regression · P0 · Negative · ST/Concurrency |
| TC-017-379 | future booking уже `RELEASED`, order в money-dispute; full Dashboard refund; later succeeded worker/webhook replay | order → `refunded`; atomic `order.money_dispute_resolved`; reservation остаётся `RELEASED`, нет второго release/restore/history rewrite; later success no-op; PII-free owner notice без дублей | FR-1704/1723, US2-AC1, EDGE-10, EC-04 | Regression · P0 · Functional · ST |
| TC-017-380 | late payment `admittedAt = start−ε`, `start`, `start+ε`; clock captured once at handler entry и persisted in `payment_events` | `< start` перечитывает reservation/locks и может reconfirm после re-consume; `>= start` сразу `paid_requires_resolution`, никогда `BOOKED`; persisted `admittedAt` не заменяется lock/commit time | FR-1707, US2-AC2, US3-AC8, EDGE-07, EC-09 | Sanity · P0 · Boundary · BVA/ST |
| TC-017-381 | actor arms Reject for S1/version V1; reschedule атомарно меняет slot/version; второй press по old intent, затем first press on S2/V2 и distinct second press | old `slot_fingerprint`/`schedule_version` mismatch invalidates intent; reschedule удаляет/invalidates armed row в той же trx и ставит fresh card/strips old buttons; cross-slot presses не combine; только re-armed same actor/current tuple confirms | FR-1719, NFR-1707, US4-AC3, EDGE-18 | Sanity · P0 · Negative · ST/Concurrency |
| TC-017-382 | real concurrent `23P01` после tentative re-consume/allocation/generation/snapshot rewrite, но при conflicting reservation UPDATE внутри одного SAVEPOINT | SQLSTATE `23P01` реально возник; `ROLLBACK TO SAVEPOINT` откатывает consume/allocation/generation/snapshot/reservation UPDATE; prior balance/generation/snapshot идентичны; outer trx committed `paid_requires_resolution`+audit+inbox; route 200 | FR-1707, NFR-1707, US2-AC2, EDGE-14, EC-09 | Sanity · P0 · Negative · Concurrency/EG |
| TC-017-383 | invalid/null retention anchors для `end_time`/`updated_at`/`created_at`/`expires_at`; repeated sweeps at detection, +24h, +7d, +7d+ε без оператора | immediate quarantine from normal reads + PII-free owner alert + repair deadline 24h; unresolved after 7d conservatively anonymize/delete PII, non-PII financial refs retained; bounded repeated sweeps converge, второй run меняет 0 | FR-1723/1728, US5-AC9, EDGE-31, EC-12 | Regression · P1 · Boundary · BVA/ST/EG |
| TC-017-384 | client cutoff `admittedAt = start−cutoff−ε`, exact `start−cutoff`, `+ε`; commit failure after admission then rollback retry; network spy | strict `<`: eligible branch uses тот же captured instant для restore и refund-job admission; equality ineligible; rollback удаляет claim/domain/restore/attempt/job/outbox и возвращает 5xx; retry получает новый `admittedAt`; 0 network inside trx | FR-1718/1708, US4-AC7, EDGE-30, EC-11 | Sanity · P0 · Boundary · BVA/ST/EG |
| TC-017-385 | UTC alert bucket `HH:00−ε`, exact `HH:00`, `HH+1:00−ε`, exact next hour; concurrent same type/order; Resend definite 500 vs timeout | key `(type,orderId\|system,UTC hour)` over `[HH:00,HH+1:00)`; adjacent-hour permits new claim, concurrent same bucket sends once; definite failure releases claim for retry; unknown keeps claim and structured uncertainty log, never marks success | FR-1728, US4-AC9, EDGE-26 | Sanity · P0 · Boundary · BVA/Concurrency |
| TC-017-386 | Telegram dedup `created_at = now−7d−ε`, exact `now−7d`, `now−7d+ε`; reused old ID with/without physical purge; handler/commit rollback retry | valid only `created_at > now−7d`; equality expired; admission atomically deletes expired same `(provider,provider_ref)` before insert; later physical purge lag не влияет; reused ID обрабатывается заново; rollback восстанавливает pre-transaction barrier/claim и retry того же ID не считается вторым press | FR-1718, US4-AC2, EDGE-15, EC-11 | Regression · P0 · Boundary · BVA/ST/EG |

### QR-09 · v1.11 review remediation (TC-017-387)

- **Traceability**: FR-1708, FR-1721, FR-1728, NFR-1703 · T010, T022, T057, T061, T064, T066, T070, T073 · QODER-V19-F1..F5.
- **Pre-conditions**: real PostgreSQL 16, injected UTC clock, FX-STRIPE/FX-RESEND, bounded-map fixtures, both edge modes и N/N-1 images.
- **Execution Steps**: выполнить строку; проверить DB state, provider-call journal, alert journal, image digests и отсутствие money mutation.

| TC | Вход / действие | Expected Result | Трасса | Tier · P · Type · Technique |
| :--- | :--- | :--- | :--- | :--- |
| TC-017-387 | money-resolution aging sweep каждые 15 мин: `refund_requested` с admitted attempt, `refund_requested` без attempt, `refund_failed` после terminal failure и `paid_requires_resolution` до любого job; >500 candidates; crashed/exhausted/lost job; concurrent sweeps; порог 23h59m/24h/24h+ε; repeat/adjacent UTC hour; missing legacy anchor | immutable anchors = `refund.attempt.admitted.created_at`, иначе matching `audit_events` state-entry, для `refund_failed` приоритет terminal outcome; `orders.updated_at` запрещён, legacy fallback `orders.created_at` + `refund-aging-anchor-invalid`; один captured `now` + high-water mark, keyset до исчерпания без skips; `refund-stuck` OWNER+Instance DevOps один раз per order/UTC hour; order/attempt/barrier/ledger не меняются; 0 Stripe create | FR-1708/1728, US2-AC8/13, US4-AC9, EDGE-32/34, QODER-V19-F2/R7/R8 | Regression · P0 · Functional · DT/EG/Concurrency |

---

## 11. Статистика

Инвентарь v1.11: IDs `TC-017-001`…`TC-017-387` уникальны и без пропусков; у каждого TC есть Traceability, Tier, Priority, Type и Technique; все 35 FR/NFR, 50 acceptance scenarios и 34 Edge Case имеют структурную трассу. Requirements-audit run #13, analyze v1.11 и qoder review v1.11 pending re-validation; governance/execution evidence remains PENDING.

| Метрика | Значение |
| :--- | :--- |
| Всего TC | **388** (+ 13 Exploratory Charters EC-01…EC-13) |
| По тирам | Smoke 36 · Sanity 164 · Regression 171 · Extended 16 |
| По приоритетам | P0 148 · P1 158 · P2 71 · P3 10 |
| По типам | Negative 131 · Boundary 104 · Functional 96 · Security 45 · UI-UX 7 · Performance 4 |
| Негатив + граница + security | **280 / 388 = 72.4 %** (порог ≥ 60 %) |
| FR/NFR coverage | **35/35 = 100%** |
| Acceptance scenario coverage | **50/50 = 100%**: US1 4/4, US2 15/15, US3 9/9, US4 9/9, US5 10/10, US6 3/3 |
| Edge Case coverage | **34/34 = 100%** |
| Qoder v1.5 F1–F12 | **12/12**, resolved in design/QA; governance/execution evidence PENDING separately |
| Risk ≥ 20 (13 требований) | DT + ST + EC + UAT mapped **13/13**; detailed anchors in `rtm-matrix.md` §3. Execution evidence remains PENDING |

---

## 11b. zcode Z-remediation additions (v1.12)

- **TC-017-388** [Negative, Contracts/CSRF (Z5)]: запрос к purchase/checkout-confirm БЕЗ заголовка `Origin` (server-to-server клиент) даёт `403 ORIGIN_FORBIDDEN`; запрос с корректным `Origin` идёт по ожидаемому пути; подделанный `Origin` даёт `403`. **F/B**: падает до фиксации контракта в негативе.
- **TC-017-389** [Static/Ledger invariant (Z1/Z2/Z3 documentation guard)]: fresh scratch — `MembershipPlans.title/description` сохраняют localized storage (locale-колонки присутствуют в push/migrate parity fixture T013), `ConsentRecords.defaultColumns` не содержит `acceptedAt`; `notifyOwners` не создаёт Telegram outbox rows (канон FR-1728) и пишет structured `ops.alert.*` лог даже при injected Resend failure.

---

## 12. Шаблон баг-репорта (для прогона)

- **ID**: `BUG-017-NNN` · **Severity**: Blocker / Critical / Major / Minor · **Related TC**: `TC-017-NNN` · **Req**: FR/NFR-ID
- **Environment**: commit SHA, `NODE_ENV`, `CLIENT_IP_SOURCE`, `E2E_GATEWAY`, БД (`undreseller_test` / scratch / staging), браузер (для E2E)
- **Steps to Reproduce**: нумерованные шаги с точными данными TC
- **Actual vs Expected**: факт против ожидания из TC
- **Level 1 Evidence**: сырой лог / `curl -i` / JSON ответа / выборка SQL — в `specs/017-code-review/evidence/bugs/BUG-017-NNN/`

