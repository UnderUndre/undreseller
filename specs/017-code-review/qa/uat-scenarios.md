# UAT Scenarios: 017-code-review

**Назначение**: бизнес-приёмка (ISO/IEC/IEEE 29119-3). QA-кейсы ищут расхождения со спекой; здесь проверяется обещанная владельцу, персоналу и клиентам ценность. **Среда**: staging Care Standard (Stripe test mode, тестовый Telegram-бот/staff-чат, Resend sandbox) после выкатки волны. **Вход**: spec v1.12, plan v1.8, tasks T001–T098. **Связь с QA**: mappings — `rtm-matrix.md`; **389 TC**. Canonical spec v1.12 body inventory — **50 AC** (US1=4, US2=15, US3=9, US4=9, US5=10, US6=3) и **34 Edge Case**; RTM references — **50/50** и **34/34**. Risk ≥20: все 13 требований имеют UAT-привязку; DT+ST+EC+UAT mapped **13/13**, execution PENDING. **T096** принимает UAT-001..006 + Wave A UAT-007; **T097** — только Wave B UAT-007. Requirements-audit run #13 PASS (zcode-method); analyze v1.12 PASS (zcode); qoder review v1.11 PENDING; governance blocked until T098 SHA-bind + qoder PASS.  
> **v1.11 sync (2026-11-28, R1–R9 and N1–N6/A1–A7)**: non-locking Expand completion, per-attempt key + write quiescence, immutable money-resolution aging, expired-only overflow, both-mode probes and money+Telegram-security N/N-1 parity; inventory 389 TC / 50 AC / 34 Edge Cases. Run #13 (zcode-method) PASS / analyze v1.12 PASS (zcode); qoder v1.11 PENDING. T098 re-binds SHA.

| UAT | Персона | Волна | Требования | Опорные TC |
| :--- | :--- | :---: | :--- | :--- |
| UAT-001 | Оператор инстанса | A | FR-1701, FR-1702, FR-1703, FR-1706, FR-1721, NFR-1703 | TC-017-001, 003, 008, 009, 012, 013, 048, 247, 322, 323, 346, 347, 352, 364, 368, 373 |
| UAT-002 | Клиент с пакетом визитов | A | FR-1705, FR-1709, FR-1711, FR-1713, FR-1716, FR-1702, FR-1703, FR-1707 | TC-017-043, 047, 080, 100, 105, 136, 183, 351, 357, 362, 363, 380, 382 |
| UAT-003 | Администратор салона (Telegram) | A | FR-1717, FR-1718, FR-1719, FR-1711, FR-1728 | TC-017-193, 207, 214, 218, 222, 234, 337, 343, 358, 359, 365, 370, 371, 375, 381, 384, 385, 386 |
| UAT-004 | Владелец (деньги и споры) | A | FR-1704, FR-1705, FR-1707, FR-1708, FR-1728 | TC-017-021, 029, 030, 047, 053, 058, 066, 069, 071, 335, 336, 345, 362–364, 367, 369, 370, 372, 374, 376–380, 382, 387 |
| UAT-005 | Владелец как оператор ПДн | A | FR-1723, FR-1718 | TC-017-272, 277, 279, 280, 287, 211, 348, 349, 366, 383, 386 |
| UAT-006 | Клиент из листа ожидания | A | FR-1720, FR-1721 | TC-017-227, 228, 229, 251 |
| UAT-007 | Разработчик / мейнтейнер инстанса | A/B | Wave A: FR-1726, FR-1727(a), NFR-1704, NFR-1705; Wave B: FR-1726, FR-1727(b–d), NFR-1704 | Wave A: TC-017-003, 008–013, 310–316, 326, 338–342, 353, 368; Wave B: TC-017-317–321, 354 |

---

## UAT-001: Новый инстанс разворачивается с нуля без участия разработчика

- **Target Persona**: оператор инстанса Care Standard (Instance DevOps).
- **Business Goal**: поднять новый салон на пустой базе одной выкаткой — без ручного DDL и без риска тестового платёжного шлюза в бою.
- **Success Criteria**:
  1. Пустой Postgres 16 → миграции → automated non-transactional Expand completion (`CREATE INDEX CONCURRENTLY` + FK validation) → первая запись и операции с пакетом визитов проходят за ≤60 с и без ошибок; invalid/missing/unvalidated объект блокирует readiness.
  2. Fresh empty-ledger migrate, push-vs-migrate parity и aligned-ledger rerun — три независимых fixture; исторические миграции не предполагаются идемпотентными.
  3. Созданы все 8 таблиц, включая migration-only `package_refund_markers`; добавлены nullable `orders.refund_attempt_id`, `settlement_json`, `lease_token`; `payment_events` не получает index/constraint/DDL.
  4. Полные `pg_enum` label sets `payload_jobs`/`payload_jobs_log` совпадают; one-label non-`order-refund` negative fixture падает; `order-refund` зарегистрирован.
  5. Guarded `down()` отклоняет непустую любую из 8 таблиц, `orders.refund_attempt_id`, added/confirmation/rel columns и durable job/log references до первого drop; empty scratch удаляет только migration-owned objects.
  6. N-1 compatibility image знает `package_refund_markers`, `orders.refund_attempt_id`, registered job, durable actor-scoped Telegram barrier и outbox lease-token CAS; общий fixture matrix даёт normalized N == N-1 money и Telegram-security outcomes, включая retry generation/new key, paid web cancel/crash-after-Stripe recovery, same-ID replay, cross-actor presses, reschedule и stale finish/fail-token writes; rollback без `down()` даёт 0 double grants/refunds и 0 spendable revoked visits; missing security parity блокирует rollback; post-restore reconciliation завершается до isolated `gdprPurge` и reopening.
- **Validation Steps**:
  1. Поднять пустой Postgres 16 и выкатить образ волны A с `CLIENT_IP_SOURCE=proxy`; убедиться в старте и одной строке режима `proxy`.
  2. Выполнить fixture empty migrate, `tsx scripts/apply-nonlocking-ddl.ts`, отдельный push parity и aligned-ledger rerun; проверить полные enum labels, one-label negative и valid concurrent indexes/FKs.
  3. Открыть admin-разделы Membership Plans, Plan Versions, Memberships, Credit Ledger, Consent Records; создать план и выдать 5 визитов; оформить/отменить запись.
  4. Проверить guarded down negative matrix для 8 таблиц и `orders.refund_attempt_id`; повторить выкатку с `E2E_GATEWAY=fake` и без `CLIENT_IP_SOURCE` — production boot fail closed.
  5. Выполнить restore drill R6: traffic/workers закрыты; сверить Stripe refund outcomes и все non-terminal cases; terminal no-refund/no-pending возобновляет только тот же job/attempt/key; ambiguous запрещает reject/create; затем purge и smoke.
  6. Выполнить both-mode origin/proxy probe (Cloudflare direct-origin deny; Traefik XFF/X-Real-IP overwrite + pass-through negative) и dual-run N/N-1 parity; сохранить backport commit, immutable image digest, normalized comparison и RTO; любой security/money mismatch блокирует приёмку.
- **Business Sign-off**: [PENDING]

## UAT-002: Клиент покупает пакет и записывается, расплачиваясь визитами

- **Target Persona**: постоянный клиент салона, англоязычный интерфейс.
- **Business Goal**: купить пакет и записаться за визиты; при отмене визит не сгорает, а refund пакета не делает его расходуемым.
- **Success Criteria**:
  1. Путь «выбрал пакет → вошёл → оплатил → увидел баланс» проходит без повторного выбора после входа.
  2. Запись, полностью оплаченная визитами, сразу подтверждена (IN_CALL) и не отменяется через 15 минут.
  3. Live eligible restore даёт spendable delta +1; revoked restore+immediate expire — net 0; cutoff-ineligible paid release — без restore и delta 0.
  4. Mixed A/B FIFO сохраняет фактический membership A во всех слоях; refund A отзывает A, B остаётся активным/расходуемым.
  5. Late payment использует server UTC `admittedAt`: start−ε допускает reconfirm, start/start+ε → `paid_requires_resolution`; реальный `23P01` откатывает все tentative credit/snapshot/reservation writes.
- **Validation Steps**:
  1. Гостем открыть `/en/memberships`, нажать Buy, войти и вернуться с выделенным пакетом; покупка не стартует сама.
  2. Оплатить тестовой картой; проверить 5 визитов и название пакета.
  3. Записаться на Deep Tissue 60 через месяц — 0 к оплате, письмо paid by visits; через 20 минут запись подтверждена.
  4. Отменить до cutoff — live restore +1; записаться снова и проверить расход.
  5. Повторить на `/ru/memberships`; выполнить mixed A/B fixture и revoked restore branch.
  6. Для late payment проверить start−ε/start/start+ε и real `23P01`; prior balance/generation/snapshot неизменны, resolution/audit/inbox committed.
- **Business Sign-off**: [PENDING]

## UAT-003: Администратор управляет записями из Telegram без ложных срабатываний

- **Target Persona**: администратор салона в общем staff-чате Telegram.
- **Business Goal**: получать карточки и действовать по ним; случайное/повторное нажатие не отменяет запись клиента.
- **Success Criteria**:
  1. Каждая новая запись приходит карточкой не позже чем через 1 минуту.
  2. Карточка после оплаты/ack остаётся **eligible** к arm/proceed при неизменившемся slot; после переноса старая карточка гаснет, приходит новая. SC-004 измеряет card/staleness eligibility, не завершение двух нажатий.
  3. Одно нажатие Reject не отменяет; два сотрудника по одному нажатию не подтверждают; второй distinct update того же actor подтверждает. Key: `telegram_confirm:<staffChatRef>:<staffActorRef>:reject:<reservationId>`.
  4. Cross-slot/version intent невалиден; reschedule атомарно инвалидирует armed row, ставит fresh card и strips old buttons.
  5. Outbox: lease 30 s, heartbeat 10 s, alert после 3 unknown, stop at MAX 5, row/UTC-hour dedupe, reset только на sent/permanent no-op; stale worker `finish`/`fail` не перезаписывает результат; `to_chat_id` — sealed AES-256-GCM ciphertext, staff card-bound lookup использует `meta_json.toChatRef`, redaction — `enqueueFromStored` без double-seal, plaintext отсутствует в БД/логах, row удаляется в 30 дней.
  6. Telegram dedup valid только `created_at > now−7d`; equality expired; reused old ID не ложный dedup независимо от physical purge lag.
  7. Client decline использует один `admittedAt`; cutoff equality ineligible; rollback retry получает новый instant; claim/domain/restore/attempt/job/outbox atomic, network post-commit.
- **Validation Steps**:
  1. Клиент с визитами оформляет OUT_CALL — карточка пришла; Approve выполняется одним нажатием, письмо отправлено. Два нажатия требуются только для destructive Reject/Blacklist.
  2. Перенести другую запись — старые кнопки исчезли, новая карточка пришла; проверить cross-slot armed intent.
  3. Два администратора по одному Reject — действие не выполнено; тот же actor вторым distinct update подтверждает ровно один раз.
  4. Инъецировать long send/lease expiry и stale worker; проверить 30/10 heartbeat, unknown alert after 3, max 5, reset/dedupe.
  5. Проверить exact 7-day admission boundary и reused ID с задержанным physical purge.
  6. Выполнить paid pre-cutoff, exact cutoff, paid post-cutoff и zero-PI client decline с commit fault/retry и network spy; reject race, timeout/unknown/success, same-attempt reconciliation и definitive-failure new generation/key проверяются post-commit.
  7. Проверить UTC alert bucket adjacent hours, definite failure release и unknown keep/log.
  8. Проверить staff card-bound lookup через `meta_json.toChatRef`: correct chat проходит, wrong/forwarded chat получает auth-denied; в БД `to_chat_id` только `tg:v1` ciphertext, в логах нет plaintext.
  9. Запустить GDPR redaction: `redaction.ts` читает stored ciphertext+chatRef и создаёт edit через `enqueueFromStored`; проверить отсутствие double-seal и доставку redacted text.
- **Business Sign-off**: [PENDING]

## UAT-004: Деньги владельца сходятся со Stripe, возвраты не «оживают»

- **Target Persona**: владелец салона (OWNER).
- **Business Goal**: статусы заказов совпадают со Stripe; спорные случаи видимы; неизвестный исход не теряется и не создаёт второй refund.
- **Success Criteria**:
  1. На 10 тестовых сценариях статусы заказов совпадают со Stripe Dashboard (0 расхождений).
  2. Refunded order не становится снова paid ни при каком порядке событий.
  3. Только identity-matched `succeeded` + safe full amount + equal normalized currency → `refunded`; `pending/requires_action`/unknown сохраняют `refund_requested`; matched `failed/canceled` → `refund_failed`.
  4. Aged-key reconciliation ищет PI + key/metadata; cached/pending/partial/Dashboard/unavailable не доказывают absence; unknown/pending reconcilят same attempt/job/key; definitive failed/canceled + полностью пагинированный terminal no-refund/no-pending + fresh authorized provider write-quiescence change-record (protected ops request/verify/status → staff `changeRecordId` → server lookup, issuer/key-id+signature/provider audit evidence, provider-verified exclusion of Dashboard/other-key writers, account/order/PI/control scope, TTL ≤5 min, revalidated post-commit/pre-create; restricted key alone not proof) CAS + immutable `order.refund_requested.entered` создаёт новую generation/attempt/job/key `refund-<orderId>:<attemptId>`; stale/forged/wrong-scope/no proof retry manual-only, old immutable.
  5. Webhook/worker оба commit orders безопасны; stale expected-attempt CAS = 0 rows/no write; future уже `RELEASED` получает dispute event без второго release/restore.
  6. Full refund future-active освобождает слот и возвращает визит; past service сохраняет историю+alert; package refund отзывает все grant/standalone restore lots; post-revoke restore net zero.
  7. Marker существует только в `package_refund_markers` с `UNIQUE(provider,provider_ref)`; `payment_events_full_refund_pi_uidx` отсутствует.
  8. Late payment start−ε/start/start+ε и real `23P01` дают точные resolution/oracle; concurrent UTC-hour alerts не дублируются.
- **Validation Steps**:
  1. Оплатить запись и выполнить full refund из Dashboard; повторно доставить succeeded — order остаётся refunded.
  2. Выполнить provider status/amount/currency matrix, включая pending/action-needed/failed/canceled/transport unknown.
  3. Сымитировать timeout: order остаётся refund_requested, reject ALREADY_RESOLVED; aged-key ambiguous не создаёт новый refund; unknown outcome reconciles same attempt/key; ops auth требует OWNER+allowlist+trusted-ops signer с dedicated `INSTANCE_DEVOPS_PROOF_SECRET`/`_NEXT`, same-actor request/verify → `403 OPS_SEPARATION_REQUIRED`; protected ops request создаёт PENDING, второй Instance DevOps verifier выдаёт GRANTED после Stripe Dashboard/key control evidence, staff GET получает changeRecordId; initial staff/web/Telegram create с external full refund+delayed webhook или missing/stale account grant даёт 0 create; issuer current+`_NEXT` принимается в bounded window, retired/wrong-key отклоняется; definitive failure + fully paginated terminal absence + fresh authorized record создаёт `202 RefundAdmissionAccepted` и audited new generation/attempt/key + state-entry event; stale/forged/wrong-scope/no proof → `409 REFUND_QUIESCENCE_REQUIRED`/manual-only.
  4. Выполнить webhook-first и worker-first commit orders; проверить 0-row stale CAS и no final audit/release/restore write.
  5. Для future BOOKED, future уже RELEASED, past service и package выполнить full refund; проверить dispute event/no double effect/all-lot revoke.
  6. Выполнить concurrent `package_refund_markers` writers, mixed A/B, amount BVA и N-1 replay; сохранить evidence.
  7. Для valid partial refund проверить committed 200 + alert, 0 `package_refund_markers` rows/revoke/release/order mutation (TC-017-372).
  8. Для `paid_requires_resolution` проверить existing refund/no create, confirmed fully paginated no-refund + write-quiescence approve, reject unavailable и 24h OWNER+DevOps escalation через registered 15m sweep с immutable state-entry anchor; для crash/exhausted/lost `order-refund` job проверить те же anchors/high-water mark и `refund-stuck` без money mutation (TC-017-374/387).
  9. Для paid web `cancelBooking` проверить pre-cutoff durable `origin:'web-cancel'` attempt/job/key, 0 direct Stripe call, crash-after-Stripe/finalization recovery только exact attempt/job/key; post-cutoff — immutable `order.refund_requested.entered`, 0 job; worker finalization и concurrent webhook/restore соблюдают NFR-1707 lock order (TC-017-365/378).
- **Business Sign-off**: [PENDING]

## UAT-005: Персональные данные не хранятся дольше срока

- **Target Persona**: владелец салона как оператор персональных данных (152-ФЗ / GDPR).
- **Business Goal**: PII удаляется по сроку, повреждённый timestamp не оставляет данные навсегда, финансовые ссылки сохраняются.
- **Success Criteria**:
  1. После purge старше 90 дней (кроме споров) — 0 читаемых ПДн.
  2. Открытые споры сохраняются до resolution+90 дней, но не дольше 365 дней; exact deadline уже purge (`now >= deadline`), deadline−1 ε ещё retained.
  3. Балансы визитов после purge не меняются.
  4. Audit metadata не содержит raw `chatId`; outbox destination — только sealed ciphertext; linked/unlinked `chatRef` и outbox rows удаляются по своим срокам (outbox 30 дней); rotation script `TELEGRAM_OUTBOX_KEY`→`TELEGRAM_OUTBOX_KEY_NEXT` worker-quiesced re-encrypt+verify даёт zero undecryptable live rows до key switch; lookup key и global Payload secret не меняются; >500 строк обрабатываются без пропусков.
  5. Waitlist/tg_links матрица соблюдается для каждого status/link class на deadline−1s/exact/+1s.
  6. Null/invalid anchor немедленно quarantine + owner alert + repair deadline 24h; unresolved after 7d conservative PII purge; repeated bounded sweeps сходятся без оператора.
  7. Telegram admission exact 7-day boundary и reused ID не зависят от physical purge lag.
- **Validation Steps**:
  1. На staging seeded наборе 30/91/200/366 дней и 2 dispute orders запустить `gdpr-purge`.
  2. Проверить выборку каждой группы: моложе срока — PII на месте, старше — Anonymized Client/скрытый телефон.
  3. Проверить dispute 200 и 366 дней, resolution event и hard cap.
  4. Сравнить балансы 5 клиентов до/после — без изменений.
  5. Прогнать 1 201 запись: батчи 500/500/201, повторный run меняет 0.
  6. Проверить waitlist/tg_links matrix и invalid anchors на detection/+24h/+7d/+7d+ε; financial refs сохранены.
  7. Проверить raw/chatRef cleanup и Telegram admission boundary/reused ID.
  8. Задать `TELEGRAM_OUTBOX_KEY_NEXT`, запустить `pnpm rotate:telegram-outbox-key`; all-producer advisory lock должен заблокировать concurrent enqueue и final sweep исключить old-key rows. Инъецировать corrupt row: nonzero, no key switch, evidence с row ref/counts; исправить и возобновить без пропусков. Проверить zero undecryptable live rows/decrypt новым ключом, неизменность `TELEGRAM_OUTBOX_LOOKUP_KEY`/global `PAYLOAD_SECRET`, затем key switch и old-key retirement.
- **Business Sign-off**: [PENDING]

## UAT-006: Клиент из листа ожидания узнаёт об освободившемся времени

- **Target Persona**: клиент в листе ожидания на занятое время.
- **Business Goal**: получить письмо с названием услуги; сбой почты не лишает следующих уведомлений.
- **Success Criteria**:
  1. Письмо приходит не позже чем через 2 минуты после отмены.
  2. В письме указано настоящее название услуги.
  3. Definite send failure восстанавливает status/campaign_count; timeout/unknown оставляет notified.
- **Validation Steps**:
  1. Клиент B встаёт в лист ожидания; клиент A отменяет запись.
  2. Клиент B получает письмо с названием услуги и переходит к записи.
  3. Повторить с Resend 500 и AbortError; проверить CAS-откат только для definite failure.
- **Business Sign-off**: [PENDING]

## UAT-007: Регрессия не попадает в main

- **Target Persona**: разработчик или мейнтейнер инстанса Care Standard.
- **Business Goal**: свежий клон проходит гейты, push с ошибкой блокируется локально.

### Wave A часть — принимает T096

- **Success Criteria**:
  1. Чистый клон → `pnpm install` → validate/lint/test:int зелёные; pre-push активен.
  2. Push с ошибкой типов, schema drift или one-label enum drift отклоняется hook.
  3. Runtime dependencies не выросли; E2E GET не мутирует, защищённый POST требует secret+Origin+capability+allowlist.
  4. QA inventory reconciled: 389 TC / 50 AC / 34 EDGE / 13 critical DT+ST+EC+UAT; run #13/analyze/qoder v1.11 PENDING re-validation; execution evidence будет собрана на T096/T097.
- **Validation Steps**:
  1. Клонировать ветку, выполнить install и проверить hooksPath.
  2. Внести ошибку типов/schema/enum и выполнить push — отклонено; исправить — проходит.
  3. Сравнить dependency manifests; проверить E2E seam negatives.
  4. Сформировать Wave A `qa/signoff-report.md` со всеми UAT/evidence.
- **Business Sign-off**: [PENDING]

### Wave B часть — принимает T097

- **Success Criteria**:
  1. `SITE_NAME` используется в title; без него нет template suffix.
  2. Время в письмах — `ShopSettings.timeZone` с TZ-меткой.
  3. Collection hygiene применена; Wave B performance/regression evidence собрана.
- **Validation Steps**:
  1. Задать `SITE_NAME`, открыть страницу и письмо.
  2. Проверить ConsentRecords/MembershipPlans и Wave B reports.
  3. Дописать отдельный Wave B signoff.
- **Business Sign-off**: [PENDING]

### Signoff contract

Вердикт каждой волны: `APPROVED` / `APPROVED WITH RISKS` / `BLOCKED`. `APPROVED WITH RISKS` требует Residual Risk Register и owner confirmation. **Только `BLOCKED` запрещает следующий gate.** T098 commit/snapshot/formal analyze/external reviews — отдельный governance gate до implementation, не бизнес-UAT и не блокировка Gate 2.5.
