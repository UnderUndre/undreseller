# Data Model: 017-code-review

**Revision**: v1.11 · **Date**: 2026-11-27 · **Revised**: 2026-11-28 (R1–R9 and N1–N6/A1–A7 remediation) · **Requirements-audit**: run #13 **PENDING** · **Analyze**: v1.11 **PENDING** · **Qoder review**: v1.11 **PENDING** · **Implement**: **blocked** until T098 binds current PASS evidence to an immutable SHA, creates stage tags and records ≥ 2 recognized external PASS reviews; UAT/execution T096/T097 and rollback evidence T070 remain pending  
> **v1.11 supersession (2026-11-28, R1–R9 and N1–N6/A1–A7)**: non-locking Expand completion, canonical refund retry generation/new key with write quiescence, immutable 24 h aging anchors, expired-only bounded maps, both-mode IP probes and money+Telegram-security N-1 parity are encoded. Counts: **35 requirements (28 FR + 7 NFR) / 50 AC / 34 Edge Cases / 389 TC / 98 tasks / 78 edges**. Prior PASS fingerprints are superseded; QA/plan/tasks are synchronized, and run #13 (zcode-method) PASS / analyze v1.12 PASS (zcode); qoder v1.11 PENDING.
**Канон**: spec v1.11 / plan v1.7 / tasks T001–T098 (98 tasks; task graph 78 edges); QA target — 389 TC, 50 AC, 34 Edge Cases, 13 critical technique sets. Payload collections + ручные raw-SQL миграции, только Expand (Constitution X, канон 002/014/016). DDL-поставка состоит из `20261122_000002_memberships_schema` и отдельного non-transactional `scripts/apply-nonlocking-ddl.ts`: 8 созданных таблиц, включая migration-only `package_refund_markers`; `telegram_staff_confirmations` со slot binding; стабильная Payload-связь `grantRef` / DB `grant_ref_id`; nullable `telegram_outbox.lease_token`, `orders.refund_attempt_id`, settlement snapshot и зарегистрированный durable job `order-refund`. Partial unique index на существующей `payment_events` удалён из дизайна; новых блокирующих DDL на ней нет. Payload-поле `grantRef` не переименовывается.

## 1. Новая миграция `20261122_000002_memberships_schema` (Expand, Phase 1)

Регистрируется в `src/migrations/index.ts` **перед** `20261122_000003_memberships` (research D1). Все операторы идемпотентны. Как источник берётся `pg_dump --schema-only` scratch-БД после push; окончательный арбитр — проверка совпадения схем (FR-1726 f).

### 1.1 Enum-типы (`DO $$ BEGIN CREATE TYPE … EXCEPTION WHEN duplicate_object THEN NULL; END $$`)

| Тип | Значения |
| :--- | :--- |
| `enum_membership_plans_kind` | `visits`, `discount` |
| `enum_membership_plans_grant_source` | `package`, `subscription` |
| `enum_membership_plans_owner_role` | `owner`, `performer` |
| `enum_plan_versions_interval` | `month`, `week`, `year` |
| `enum_memberships_grant_source` | `package`, `subscription` |
| `enum_memberships_kind` | `visits`, `discount` |
| `enum_memberships_status` | значения `MEMBERSHIP_STATUSES` (`src/collections/Memberships.ts`) |
| `enum_credit_ledger_type` | `grant`, `consume`, `restore`, `expire` |
| `enum_consent_records_channel` | `web`, `telegram` |

Существующие job-enum-типы расширяются идемпотентно для зарегистрированного Payload Job:

```sql
ALTER TYPE "public"."enum_payload_jobs_task_slug"
  ADD VALUE IF NOT EXISTS 'order-refund';
ALTER TYPE "public"."enum_payload_jobs_log_task_slug"
  ADD VALUE IF NOT EXISTS 'order-refund';
```

Фактические таблицы job-контура — `payload_jobs.task_slug` и `payload_jobs_log.task_slug`. `order-refund` MUST be registered in `jobsConfig.tasks` with its task handler; migration and Payload dev push MUST expose the same task slug, and schema parity MUST compare the complete `pg_type`/`pg_enum` label sets of both job enum columns (plus a negative fixture differing by one non-`order-refund` label). It is not a migration-only allowlist exception.

### 1.2 Таблицы (`CREATE TABLE IF NOT EXISTS`; колонки — как у Payload push, snake_case; `id serial PRIMARY KEY`, `updated_at` / `created_at timestamptz(3) DEFAULT now() NOT NULL` у всех)

| Таблица | Колонки (помимо id/timestamps) | FK |
| :--- | :--- | :--- |
| `membership_plans` | `kind` enum NOT NULL, `grant_source` enum NOT NULL, `active boolean DEFAULT false`, `owner_role` enum NOT NULL DEFAULT `'owner'`, `performer_id integer`, `current_version_id integer`, `title varchar NOT NULL`, `description varchar` | `performer_id → users(id) ON DELETE SET NULL`; `current_version_id → plan_versions(id) ON DELETE SET NULL` (добавляется после создания `plan_versions`) |
| `plan_versions` | `plan_id integer NOT NULL`, `version numeric NOT NULL`, `visits_count numeric`, `price_minor numeric NOT NULL`, `currency varchar NOT NULL DEFAULT 'USD'`, `interval` enum, `discount_percent numeric`, `discount_fixed_minor numeric`, `rules jsonb NOT NULL`, `stripe_price_id varchar` | `plan_id → membership_plans(id) ON DELETE SET NULL` (поведение как у Payload push) |
| `plan_versions_rels` | `order integer`, `parent_id integer NOT NULL`, `path varchar NOT NULL`, `products_id integer` (hasMany `services` и `products`) | `parent_id → plan_versions(id) ON DELETE CASCADE`; `products_id → products(id) ON DELETE CASCADE` |
| `memberships` | `client_id integer NOT NULL`, `plan_version_id integer NOT NULL`, `grant_source` enum NOT NULL, `kind` enum NOT NULL, `status` enum NOT NULL DEFAULT `'active'`, `current_period_start timestamptz`, `current_period_end timestamptz`, `stripe_subscription_id varchar`, `stripe_latest_invoice_id varchar`, `cancel_at_period_end boolean DEFAULT false`, `paused_at timestamptz`, `canceled_at timestamptz`, `consent_record_id integer` | `client_id → users(id)`, `plan_version_id → plan_versions(id)`, `consent_record_id → consent_records(id)` |
| `credit_ledger` | `client_id integer NOT NULL`, `membership_id integer`, `plan_version_id integer`, `type` enum NOT NULL, `amount numeric NOT NULL`, **`grant_ref_id integer`** (D2), `source_ref varchar NOT NULL`, `reason varchar NOT NULL`, `expires_at timestamptz` | `client_id → users(id)`, `membership_id → memberships(id)`, `plan_version_id → plan_versions(id)`, `grant_ref_id → credit_ledger(id)` (self-FK лота) |
| `consent_records` | `client_id integer NOT NULL`, `plan_version_id integer NOT NULL`, `terms_version varchar NOT NULL`, `channel` enum NOT NULL | `client_id → users(id)`, `plan_version_id → plan_versions(id)` |
| `telegram_staff_confirmations` | `staff_chat_ref varchar NOT NULL`, `staff_actor_ref varchar NOT NULL`, `action varchar NOT NULL` (`reject`/`blacklist`), `reservation_id integer NOT NULL`, `slot_fingerprint varchar NOT NULL`, `schedule_version integer NOT NULL`, `first_update_id bigint NOT NULL`, `expires_at timestamptz NOT NULL` | `reservation_id → slot_reservations(id) ON DELETE CASCADE` |
| `package_refund_markers` | `provider varchar NOT NULL`, `provider_ref varchar NOT NULL`, `event_type varchar NOT NULL DEFAULT 'purchase.fully_refunded'`, `status varchar NOT NULL DEFAULT 'REVOKED'` | `UNIQUE(provider, provider_ref)`; migration-only, не Payload collection |

> Точные `ON DELETE`-правила и имена FK-констрейнтов (`<table>_<col>_<ref>_fk`) берутся из push-схемы, чтобы прошла проверка совпадения схем; таблица выше — целевой контракт.
>
> `telegram_staff_confirmations` имеет unique key `(staff_chat_ref, staff_actor_ref, action, reservation_id)` и индекс `expires_at`. `staff_chat_ref` и `staff_actor_ref` — keyed pseudonyms; actor is derived only from validated `callback_query.from.id` with a separate HMAC domain. Neither raw `chatId` nor raw actor ID is persisted. Первый нажим сохраняет `first_update_id`, `slot_fingerprint`, `schedule_version` и `expires_at = now + 30 seconds`. Второй distinct `update_id` в пределах окна от того же pseudonymous actor удаляет строку и выполняет доменное действие, только если текущие slot tuple/version совпадают с сохранёнными; иной actor создаёт собственное подтверждение. Reschedule атомарно invalidates/deletes затронутые rows в той же транзакции, что меняет слот/version. Вставка/обновление/удаление строки и действие входят в транзакцию Telegram inbox claim. Просроченная строка заменяется при следующем нажатии; `gdpr-purge` удаляет просроченные строки батчами ≤ 500. Unchanged-slot card остаётся eligible после общего `schedule_version` bump, но уже armed intent после bump требует re-arm.

### 1.3 Изменения существующих таблиц (`ADD COLUMN IF NOT EXISTS`, nullable → metadata-only в PG ≥ 11)

| Таблица | Изменение | Причина |
| :--- | :--- | :--- |
| `slot_reservations` | `settlement_json jsonb` | FR-1702 (F-02) |
| `orders` | `refund_attempt_id varchar(36) NULL` | FR-1708: additive metadata-only durable attempt identity/CAS barrier |
| `telegram_outbox` | `lease_token uuid NULL` | FR-1717 / F19: claim token, finish CAS, heartbeat; без изменения существующих status semantics |
| `payload_locked_documents_rels` | `membership_plans_id`, `plan_versions_id`, `memberships_id`, `credit_ledger_id`, `consent_records_id` (`integer NULL`) + `NOT VALID` FK `ON DELETE CASCADE`; индексы создаются отдельно non-transactionally | Payload добавляет такие колонки на каждую коллекцию (прецедент `20261112_000002_complete_domain_schema.ts:177-178`); Principle X требует split Expand |

Expand completion для существующей `payload_locked_documents_rels` выполняется `scripts/apply-nonlocking-ddl.ts` вне транзакции после `payload migrate`: пять `CREATE INDEX CONCURRENTLY IF NOT EXISTS`, затем пять `VALIDATE CONSTRAINT`; `lock_timeout`/`statement_timeout` ограничены, invalid concurrent index перед retry удаляется через `DROP INDEX CONCURRENTLY`. Скрипт идемпотентен, сохраняет частичный прогресс и возвращает nonzero, пока любой индекс invalid/missing или FK `NOT VALID`; deploy/readiness и parity fixtures обязаны ждать успешного завершения. Обычные transactional `CREATE INDEX`/validating FK scan для существующей таблицы запрещены. Миграционные `ADD COLUMN`/`NOT VALID` FK также ограничены `lock_timeout`/`statement_timeout`; lock timeout откатывает migration до ledger commit и допускает безопасный rerun.

### 1.4 Индексы (`CREATE [UNIQUE] INDEX IF NOT EXISTS` для новых таблиц; `CONCURRENTLY` для существующих)

- Payload-стандартные: `<table>_updated_at_idx`, `<table>_created_at_idx`, индексы по каждому FK (`…_client_idx`, `…_plan_version_idx`, `…_grant_ref_idx`, `plan_versions_rels_{order,parent,path,products_id}_idx`, …).
- **`plan_versions_plan_version_uidx` UNIQUE `(plan_id, version)`** (FR-1714). Таблица в проде новая, данных нет, поэтому `CONCURRENTLY` не требуется (Constitution X: блокировки нет).
- **`package_refund_markers`** — migration-only durable full-refund marker, ровно один на canonical PI. Partial unique index `payment_events_full_refund_pi_uidx` удалён из дизайна; миграция не выполняет `CREATE/DROP INDEX`, constraint или иную блокирующую DDL над существующей `payment_events`. Scratch/dev БД со старым предложенным индексом пересоздаются по политике spec, а не мигрируются.

```sql
CREATE TABLE IF NOT EXISTS package_refund_markers (
  id serial PRIMARY KEY,
  provider varchar NOT NULL,
  provider_ref varchar NOT NULL,
  event_type varchar NOT NULL DEFAULT 'purchase.fully_refunded',
  status varchar NOT NULL DEFAULT 'REVOKED',
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT package_refund_markers_provider_provider_ref_key UNIQUE (provider, provider_ref)
);
```

Marker вставляется до package lookup/mutation или unmatched-event return, включая pre-fulfillment refund, под `package_entitlement:<pi>`:

```sql
INSERT INTO package_refund_markers (provider, provider_ref)
VALUES ('STRIPE', $1)
ON CONFLICT DO NOTHING;

SELECT id
FROM package_refund_markers
WHERE provider = 'STRIPE'
  AND provider_ref = $1
  AND event_type = 'purchase.fully_refunded'
  AND status = 'REVOKED';
```

Каждый marker lookup фильтрует полный tuple `(provider, provider_ref, event_type, status)`; частичный refund маркер не создаёт. `payment_events` остаётся audit ledger для обычных событий и `refund.attempt.admitted` / outcome records, а не marker store.
- Индексы `000003` (`credit_ledger_client_source_type_uidx`, `credit_ledger_client_expires_idx`, `memberships_client_version_sub_uidx`) **не дублируются**: они остаются за `000003`, которая теперь идёт после таблиц.
- 017-specific D3 migration-only allowlist entries are `telegram_staff_confirmations`, `telegram_outbox.lease_token` and `package_refund_markers` (in addition to established platform entries such as `slot_reservations_no_overlap`). `orders.refund_attempt_id` MUST match Payload push and is not suppressed. The registered `order-refund` task enum in both `payload_jobs` and `payload_jobs_log` MUST match dev push, including complete enum-label sets, and is excluded from that allowlist. Allowlist does not suppress columns/FK/constraints that must match push.

### 1.5 `down()` с защитой (FR-1701, NFR-1703)

```sql
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM membership_plans)
     OR EXISTS (SELECT 1 FROM plan_versions)
     OR EXISTS (SELECT 1 FROM plan_versions_rels)
     OR EXISTS (SELECT 1 FROM memberships)
     OR EXISTS (SELECT 1 FROM credit_ledger)
     OR EXISTS (SELECT 1 FROM consent_records)
     OR EXISTS (SELECT 1 FROM telegram_staff_confirmations)
     OR EXISTS (SELECT 1 FROM package_refund_markers)
     OR EXISTS (SELECT 1 FROM slot_reservations WHERE settlement_json IS NOT NULL)
     OR EXISTS (SELECT 1 FROM telegram_outbox WHERE lease_token IS NOT NULL)
     OR EXISTS (SELECT 1 FROM orders WHERE refund_attempt_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM telegram_staff_confirmations
                WHERE slot_fingerprint IS NOT NULL OR schedule_version IS NOT NULL)
     OR EXISTS (SELECT 1 FROM payload_locked_documents_rels
                WHERE membership_plans_id IS NOT NULL
                   OR plan_versions_id IS NOT NULL
                   OR memberships_id IS NOT NULL
                   OR credit_ledger_id IS NOT NULL
                   OR consent_records_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM payload_jobs WHERE task_slug::text = 'order-refund')
     OR EXISTS (SELECT 1 FROM payload_jobs_log WHERE task_slug::text = 'order-refund') THEN
    RAISE EXCEPTION '017: refusing down() — migration-owned data or durable effects exist (roll forward instead)';
  END IF;
END $$;
-- один preflight проверяет также зависимости shared job-enum и foreign/owned-object sentinels;
-- если безопасная reconstruction невозможна — RAISE EXCEPTION до первого DROP.
-- только после успешного preflight: DROP в обратном FK-порядке, package_refund_markers,
-- пять T009 concurrent indexes и rel constraints, пять rel-колонок, settlement_json, lease_token, refund_attempt_id и собственные enum-типы 016.
```

`down()` не трогает `000003`-индексы — их снимает `down()` самой `000003`, которая откатывается первой. Guard применяется ко **всем 8 таблицам**, confirmation/rel rows, трём added columns (`settlement_json`, `lease_token`, `refund_attempt_id`), confirmation slot binding, каждой из 5 новых rel-колонок и durable marker/job usage. Negative matrix проверяет идентичность schema/data snapshot до и после отказа; empty scratch удаляет только migration-owned objects. The additive `order-refund` job-enum label is **permanent** (PostgreSQL has no `DROP VALUE`): `down()` never attempts to remove it and does not block on it, and any other additive enum label follows the same permanent-additive rule. `down()` refuses rather than performing a destructive partial rollback.

## 2. Phase 2–4 (Dual-Write / Cutover / Contract)

- **N/A для data backfill.** Прод-инстанса нет (spec, Data Assumption), а dev-БД с дрейфом пересоздаются. Контрактной очистки нет: удаляемых колонок нет. Payload-поле `grantRef` остаётся стабильным; raw SQL переводится на `grant_ref_id`, который миграция создаёт сразу.
- **N/N-1 compatibility image обязателен.** Неизменный pre-017 image не является rollback target. Compatibility image собирается из baseline `814a55bf06830dfd77c227bdb84da95db3392577` + отдельно review immutable backport: SQL `grant_id → grant_ref_id`, production fake-gateway guard, fail-closed `CLIENT_IP_SOURCE`, canonical PI string/object normalization, `pkg:<pi>`, durable marker check/write against migration-only `package_refund_markers`, marker-aware fulfillment/refund/no-op, revoke всех grant+standalone restore lots, restore+immediate expire, nullable `orders.refund_attempt_id`, retry generation, exact `{attemptId,retryGeneration,previousAttemptId,origin,orderId,pi,idempotencyKey:'refund-<orderId>:<attemptId>'}` job recovery/admission, durable actor-scoped Telegram confirmation/distinct-`update_id` barrier и outbox lease-token CAS/heartbeat/unknown bookkeeping. Digest/commit, negative production boot tests, N-created replay и shared N/N-1 normalized parity фиксируются до Wave A (§13).

## 3. CreditLedger: модель лотов (FR-1709, FR-1712, SC-003)

| Строка | `type` | `amount` | `grant_ref_id` | `expires_at` | `source_ref` (детерминированный) |
| :--- | :--- | :---: | :--- | :--- | :--- |
| Грант-лот | `grant` | +N | `NULL` | срок пакета | `order:<pi_id>` (пакет) |
| Списание | `consume` | −k | id лота | `NULL` | `booking:res<id>:p<i>:lot<lotId>`; поздняя оплата: `booking:res<id>:late:g<n>:lot<lotId>`, где `g<n>` — новый snapshot generation |
| Возврат в лот (лот живёт ≥ 7 дн) | `restore` | +k | id лота | `NULL` | `booking:res<id>:restore:g<n>:p<i>:lot<lotId>` (`g<n>` читается из `settlement_json.restoreGeneration`); сохраняет `membership_id` исходного лота |
| **Отдельный restore-лот** (лот истёк или истекает < 7 дн) | `restore` | +k | **`NULL`** | `now + 7 дн` (от единого UTC `now` операции) | `booking:res<id>:restore:g<n>:p<i>:lot<origLotId>`; сохраняет `membership_id` исходного лота |
| Экспайр по расписанию | `expire` | −r | id лота | `NULL` | `cron:expiry:<clientId>:<lotRowId>` |
| Аннулирование остатка пакета при полном refund | `expire` | −remaining | id лота | `NULL` | `refund:<pi>:lot:<lotRowId>`; `UNIQUE(client_id, source_ref, type)` делает повтор no-op |
| Restore потребления после refund пакета | `restore` | +k | `NULL` | `now + 7 дн` | `booking:res<id>:restore:revoked:<pi>:g<n>:p<i>:lot<lotId>` |
| Немедленное сжигание такого restore | `expire` | −k | id изолированного restore-лота | `NULL` | `refund:<pi>:restore:<restoreLotRowId>` |

- **Лот** = `type = 'grant'` **или** (`type = 'restore'` AND `grant_ref_id IS NULL`).
- **Фактическая FIFO-атрибуция**: `lotBalanceSql` проецирует `membership_id` выбранного лота; `LedgerLot.membershipId` и `ConsumeCreditsResult.lots[].membershipId` возвращают её. Каждая consume-строка и `settlement_json.coveredByCredit[].lots[]` сохраняют `membershipId` фактического лота. Входной `membershipId` — только candidate filter и никогда не подменяет атрибуцию.
- `remaining(L) = L.amount − Σ|consume, expire|(grant_ref_id = L.id) + Σ restore(grant_ref_id = L.id)`.
- Доступный баланс = Σ `remaining(L)` по лотам с `expires_at IS NULL OR expires_at > now()`, порядок списания FIFO по `expires_at NULLS LAST, id`.
- Экспайр: на каждый лот с `expires_at ≤ now()` и `remaining > 0` — ровно одна строка `expire` (ключ по строке лота). Выборка идёт keyset-pagination по `(expires_at, id)` ограниченными страницами и циклом до исчерпания под одним captured `now`; результат содержит backlog lots/units и lag. Возврат в лот разрешён, только пока лот живёт ≥ 7 дн, поэтому `remaining` истёкшего лота после экспайра не растёт.
- **Инвариант SC-003**: для любого лота `remaining(L) ≥ 0`; после `expires_at` и свипа `remaining(L) = 0`.
- `package_refund_markers` содержит ровно один durable refund marker на полный refund и canonical PI: `provider='STRIPE'`, `provider_ref=<pi>`, `event_type='purchase.fully_refunded'`, `status='REVOKED'`; маркер без PII создаётся через `ON CONFLICT DO NOTHING` под `package_entitlement:<pi>` даже при отсутствии grant и защищён `UNIQUE(provider,provider_ref)`. Перед fulfillment проверяется полный marker tuple. `payment_events` — отдельный audit ledger обычных событий/attempts, не marker store. Full refund отзывает **все** лоты revoked membership с `remaining > 0`: grant и standalone restore (`type='restore' AND grant_ref_id IS NULL`), включая restore, созданный до refund. Для определения PI у consumed lot читается фактический `membership_id`, затем grant row этого membership (`type='grant'`, `source_ref='order:<pi>'`); каждая restore-строка сохраняет `membership_id` исходного лота. При последующем restore потребления revoked package создаются standalone `restore` + немедленный `expire` в одной транзакции с `membership_id = revoked membership`; на commit баланс от этой ветки равен нулю. Partial refund маркер не создаёт.
- `restoreCredits`, `runExpirySweep` и `runGdprPurge` принимают необязательный инжектируемый UTC `now`, захватывают одно значение на операцию (по умолчанию `new Date()`) и передают его bind-параметром во все сравнения времени; их retention/expiry-предикаты не используют `now()` БД.
- Все membership/ledger записи идут под `pg_advisory_xact_lock(hashtext('membership:' || client_id))` с повторным чтением остатков внутри lock (NFR-1707). Restore package-backed lots first resolves their PI from the snapshot's `membershipId` through the membership grant row, acquires sorted `package_entitlement:<pi>` locks, then acquires the client lock; it re-reads the locked snapshot and checks the refund marker in `package_refund_markers` before writing restore/expire rows.

## 4. `settlement_json` (orders, booking_intents, slot_reservations)

```jsonc
{
  "clientId": 42,                         // FR-1709; очищается GDPR-purge (FR-1723)
  "restoreGeneration": 0,                 // FR-1709/F17; durable integer, late re-consume +1 в той же trx
  "coveredByCredit": [
    { "productId": "17", "creditsCount": 1,
      "lots": [ { "grantId": 901, "membershipId": 42, "units": 1, "expiresAt": "2027-02-01T00:00:00Z" } ] } // grantId = id строки лота; membershipId сохранён для проверки revoke при restore
  ],
  "chargeable": [ { "productId": "18", "finalMinor": 4500 } ],
  "discounted": [ ]
}
```

`chargeTotalMinor = Σ chargeable.finalMinor` (FR-1715). Ключ лота оставлен `grantId` для совместимости с `SettlementDecision`; это не DB-имя. `restoreGeneration` читается под reservation/client lock, инкрементируется и сохраняется в одной транзакции late re-consume; restart не сбрасывает поколение. Late re-consume, allocation, generation increment, snapshot rewrite и conflicting reservation UPDATE находятся внутри одного SAVEPOINT; `23P01` откатывает все tentative money/credit/snapshot writes до outer resolution.

## 5. Состояния и переходы

### 5.1 Бронь и заказ при покрытии визитами (FR-1711, FSM-событие `CREDIT_COVERED`)

| Из | Событие | Условие | Бронь → | Заказ → |
| :--- | :--- | :--- | :--- | :--- |
| `HELD` | `CREDIT_COVERED` | IN_CALL, `amountMinor = 0` | `BOOKED` (`hold_expires_at = NULL`, `schedule_version + 1`) | `completed` |
| `HELD` | `CREDIT_COVERED` | OUT_CALL, `amountMinor = 0` | `PENDING_APPROVAL` | `processing` |
| `PENDING_APPROVAL` | `STAFF_APPROVE` | заказ с нулевой суммой и покрытием визитами | `BOOKED` | `completed` |
| `PENDING_APPROVAL` | `STAFF_REJECT` | — | `RELEASED` + restore визитов | `cancelled` |

### 5.2 Заказ под вебхуками Stripe (FR-1704, FR-1707, FR-1708)

| Событие | `orders.status` до | Результат |
| :--- | :--- | :--- |
| `payment_intent.succeeded` | `processing` | CAS брони `HELD/PAYMENT_PENDING → BOOKED`, заказ `completed`; `admittedAt` server UTC сохраняется в `payment_events` |
| `payment_intent.succeeded` | `cancelled` (бронь `RELEASED`) | server UTC `admittedAt` захвачен до trx и сохранён в `payment_events`; только `admittedAt < start_time`; lock ресурса → один SAVEPOINT (re-consume/allocation/generation/snapshot/UPDATE) → clash-check с буферами → при `23P01` полный rollback tentative writes и `paid_requires_resolution` + immutable `order.paid_requires_resolution.entered` audit/inbox в живой trx; при успехе → `BOOKED` + `completed`; `admittedAt ≥ start_time` сразу `paid_requires_resolution` |
| `payment_intent.succeeded` | `refunded`, `refund_requested`, `refund_failed`, `refund_rejected`, `paid_requires_resolution`, `completed` | без мутаций; запись в `payment_events` + `audit_events` (`completed` = безвредный повтор) |
| `payment_intent.payment_failed` | `processing` (бронь `HELD/PAYMENT_PENDING`) | бронь `RELEASED`, заказ `cancelled`, restore визитов (в trx) |
| `charge.refunded` (классификация суммы) | любое | full iff `Number.isSafeInteger(charge) && Number.isSafeInteger(refunded) && charge > 0 && 0 ≤ refunded ≤ charge && refunded === charge`; invalid/missing/non-finite/fractional/unsafe/out-of-range → retryable `amount-mismatch` + alert, 0 marker/revoke/release; `refunded = 0` — валидный non-full |
| `charge.refunded` (полный, future active booking: `start_time > captured now`, `HELD`/`BOOKED`/`PENDING_APPROVAL`) | любой ≠ `refunded` | `refund_resolve_<orderId>`; одна trx: CAS заказа в `refunded` (+ resolution event при выходе из dispute), slot release, reservation `RELEASED`, `hold_expires_at = NULL`, restore визитов; ошибка restore откатывает всё |
| `charge.refunded` (полный, future booking уже `RELEASED`) | любой ≠ `refunded` | `refund_resolve_<orderId>`; CAS заказа в `refunded` + `order.money_dispute_resolved`; нет второго release/restore; поздний succeeded worker/webhook — no-op |
| `charge.refunded` (полный, past service) | любой ≠ `refunded` | заказ `refunded`; reservation/history не меняются; owner alert |
| `charge.refunded` (полный, package PI) | package purchase | marker `package_refund_markers` `ON CONFLICT DO NOTHING`; grant `source_ref = order:<pi>` → membership `canceled`; **каждый** лот этой membership с `remaining > 0` (grant + standalone restore) → `expire(refund:<pi>:lot:<lotRowId>)`; consumed visits остаются историей; owner alert |
| `charge.refunded` (полный, до package fulfillment) | grant отсутствует | под `package_entitlement:<pi>` создать marker в `package_refund_markers`; последующие fulfillment-события → terminal no-op, 0 membership/grant; PII-free owner alert |
| `charge.refunded` (полный, package уже отозван, затем отмена брони) | membership `canceled`, PI marker есть | restore в отдельный standalone lot и немедленный `expire` в одной trx; повтор идемпотентен; доступный баланс не увеличивается |
| `charge.refunded` (частичный) | любой | committed ACK + `PARTIAL_REFUND`; без marker, release/revoke/expire или order-status mutation |
| staff `approve` (рефанд) | `refund_requested`, `refund_attempt_id IS NULL` | под `refund_resolve_<orderId>` создать `attemptId`, `retryGeneration=0`, `previousAttemptId=null`, key `refund-<orderId>:<attemptId>`; CAS `status='refund_requested' AND refund_attempt_id IS NULL`; записать `payment_events(provider='STRIPE', provider_ref=<attemptId>, event_type='refund.attempt.admitted', status='ADMITTED', payload_json={retryGeneration,previousAttemptId,idempotencyKey})`; enqueue `order-refund` `{attemptId,retryGeneration:0,previousAttemptId:null,origin:'staff',orderId,pi,idempotencyKey:'refund-<orderId>:<attemptId>'}`; post-commit worker final CAS только по тому же status/attempt |
| staff `approve` (resolution) | `paid_requires_resolution`, `refund_attempt_id IS NULL` | reconcile canonical PI/refund first; completed refund → idempotent FR-1704 effects, no create; confirmed payment + fully paginated terminal no-refund/no-pending evidence + server-verified `changeRecordId` → audited CAS to `refund_requested` + immutable `order.refund_requested.entered` + `refund_attempt_id=<attemptId>` + `retryGeneration=0` + admission event + one durable job with `refund-<orderId>:<attemptId>`; pending/ambiguous/unavailable → retain dispute, no create |
| web `cancelBooking` (paid pre-cutoff) | `completed`, PI non-null | caller trx: release + per-origin CAS `orders.status='completed' AND refund_attempt_id IS NULL` → `status='refund_requested'` + restore + UUID `attemptId`, `retryGeneration=0`, `previousAttemptId=null`, `orders.refund_attempt_id`, immutable `order.refund_requested.entered`, `refund.attempt.admitted`, registered `order-refund` `{origin:'web-cancel',orderId,pi,idempotencyKey:'refund-<orderId>:<attemptId>'}`; прямой Stripe call/`cancel-<orderId>` key запрещены; post-commit worker uses shared finalization |
| web `cancelBooking` (paid post-cutoff) | `completed`, PI non-null | `refund_requested` + immutable `order.refund_requested.entered`, 0 job/network; staff resolution path |
| staff `retry` (рефанд) | nonterminal `refund_failed`, current `refund_attempt_id=<oldAttemptId>` | only authoritative terminal `failed`/`canceled` + fully paginated terminal no-refund/no-pending evidence + server-loaded authorized provider write-quiescence change-record permits CAS with old attemptId → `refund_requested` + immutable `order.refund_requested.entered`, `retryGeneration=<old+1>`, new `attemptId`, new admission event, new job/key `refund-<orderId>:<newAttemptId>` + audit `order.refund_retry_requested`; no second approve; old attempt/job/input/key immutable; unknown/transport-unknown/pending/`requires_action`/cached/partial/Dashboard/unavailable/aged-key ambiguity reconciles same attempt/job/key and forbids new generation/create |
| staff `reject` (рефанд) | `refund_requested`, `refund_attempt_id IS NULL` | allowed only before any durable attempt → `refund_rejected`; from `refund_failed`, `paid_requires_resolution` or non-null attempt → `ALREADY_RESOLVED` |
| staff `approve` (рефанд) | `refunded` / любой terminal / non-`refund_requested` / non-`paid_requires_resolution` | idempotent no-op → `ALREADY_RESOLVED`; no attempt/job created (full-refund webhook won the race) |

### 5.3 Durable refund attempt и provider finality (FR-1708)

- `orders.refund_attempt_id varchar(36) NULL` — additive metadata-only identity **текущего** attempt. `retryGeneration` хранится durable в `payload_jobs.input` и append-only `payment_events.payload_json` admission/outcome records; отдельная колонка/DDL не нужна. Initial admission = `0`; increment только после authoritative terminal `failed`/`canceled` + полностью пагинированного terminal no-refund/no-pending evidence + authorized provider write-quiescence change-record. Admission CAS использует ровно один из двух source-предикатов; `paid_requires_resolution` дополнительно переводит заказ в `refund_requested`:

```sql
-- A. Обычный staff approve из refund_requested:
UPDATE orders SET refund_attempt_id = $attemptId
WHERE id = $orderId AND status = 'refund_requested' AND refund_attempt_id IS NULL;

-- B. Альтернативный staff approve из paid_requires_resolution (не выполняется вместе с A):
UPDATE orders SET status = 'refund_requested', refund_attempt_id = $attemptId
WHERE id = $orderId AND status = 'paid_requires_resolution' AND refund_attempt_id IS NULL;
```

При переходе `paid_requires_resolution → refund_requested` или `refund_failed → refund_requested` в той же транзакции пишется immutable `audit_events(action='order.refund_requested.entered', aggregate_type='ORDER', aggregate_id=String(order.id))`; затем `payment_events(provider='STRIPE', provider_ref=$attemptId, event_type='refund.attempt.admitted', status='ADMITTED', payload_json={retryGeneration:0,previousAttemptId:null,idempotencyKey:'refund-<orderId>:<attemptId>'})` и enqueue job `{attemptId,retryGeneration:0,previousAttemptId:null,origin,orderId,pi,idempotencyKey:'refund-<orderId>:<attemptId>'}`. Для retry source CAS — `status='refund_failed' AND refund_attempt_id=$oldAttemptId`; результат — `status='refund_requested'`, новый `$attemptId`, `retryGeneration=$oldGeneration+1`, `previousAttemptId=$oldAttemptId`, новый admission event и новый job/key в той же транзакции. Прежние attempt/job/input/key не изменяются и не requeue-ятся.
- Worker после commit берёт `refund_resolve_<orderId>` для admission/re-read, отпускает lock на network I/O; finalization открывает новую trx, приобретает preceding locks в NFR-1707 порядке и refund lock последним, затем re-read order. Final CAS + FR-1704 effects:

```sql
UPDATE orders SET status = $terminal
WHERE id = $orderId AND status = 'refund_requested' AND refund_attempt_id = $attemptId;
```

0 строк = stale/no-op без status/release/restore/final-audit writes. Full-refund webhook использует тот же lock.
- Accepted statuses: `succeeded | pending | requires_action | failed | canceled`; missing/unrecognized → unknown. Identity match требует canonical PI/charge + durable key/refund metadata. Успех требует `refund.currency.trim().toUpperCase() === charge.currency.trim().toUpperCase()`.

| Provider observation | Classification | DB result |
| :--- | :--- | :--- |
| identity-matched `succeeded`, safe-integer `refund.amount === charge.amount > 0`, normalized equal currency | terminal success | expected-attempt CAS → `refunded`; FR-1704 effects once; outcome + resolution audit |
| `pending` / `requires_action` | nonterminal barrier | остаётся `refund_requested`; reconcile, no new create |
| identity-matched `failed` / `canceled` | provider-terminal failure; order remains nonterminal | append `refund.outcome.failed` / `refund.outcome.canceled` with current attemptId/generation/key, then expected-attempt CAS → `refund_failed`; owner alert; new generation still requires terminal no-refund/no-pending evidence |
| timeout/unavailable/cached error without fresh evidence/missing or unknown status/amount-currency mismatch | unknown/ambiguous | остаётся `refund_requested`; barrier retained; alert + reconcile/manual |
| partial or non-matching Dashboard refund | not terminal full success | barrier retained; only authoritative matching effects, else manual |
| later notification after final DB attempt | replay/no-regression | no overwrite; audit no-op; discrepancy alert |

- Aged-key reconciliation ищет PI + текущего attempt's `refund-<orderId>:<attemptId>` key/refund metadata. `createRefund` MUST persist `metadata={orderId,attemptId,retryGeneration,idempotencyKey}`. Cached error требует свежего lookup; unknown/transport-unknown, pending/action-needed, partial/Dashboard refund и unavailable lookup не доказывают отсутствие и реконсилируют только тот же attempt/job/key. Любой initial provider create (staff approve, web/Telegram cancellation) требует свежего account-scoped grant (TTL ≤24 h, 15-min revalidation) и fully paginated no-effective-refund/no-pending oracle; external/parallel refund или missing/stale grant блокирует create. Новый generation допускается только из `refund_failed` после authoritative terminal `failed`/`canceled`, полностью пагинированного terminal no-refund/no-pending evidence с fresh `reconciledAt` и protected ops endpoints (OWNER+`INSTANCE_DEVOPS_USER_IDS`+trusted-ops signer `INSTANCE_DEVOPS_PROOF_SECRET`/`_NEXT`, distinct actors) создают `refund.write_quiescence.requested`, второй Instance DevOps verifier выдаёт `refund.write_quiescence.granted` после Stripe control evidence (Dashboard refund roles disabled, other keys revoked/rotated, app restricted-key inventory, provider audit event/evidence); staff получает `changeRecordId` из ops status endpoint. Record: issuer/key-id (`REFUND_QUIESCENCE_ISSUER_KEY_ID` + dedicated `REFUND_QUIESCENCE_ISSUER_SECRET`/`_NEXT` dual-key rotation), provider/account, order/PI scope, control type, actor, provider audit evidence, `otherRefundWritersExcluded=true`, TTL ≤5 min; restricted key alone не proof, запись revalidated post-commit/pre-create, stale/forged/wrong-scope/unverifiable → retry manual-only. CAS с old attemptId, новый attemptId/admission/job/`refund-<orderId>:<newAttemptId>`; old history immutable.

Каждый переход из `paid_requires_resolution`, `refund_requested` или `refund_failed` в состояние вне этого набора записывает в той же транзакции `audit_events(action='order.money_dispute_resolved', actor_id=<инициатор либо SYSTEM для webhook>, aggregate_type='ORDER', aggregate_id=String(order.id), metadata_json={fromStatus,toStatus})`. GDPR-retention использует самый поздний `created_at` этого события; при отсутствии события действует только 365-дневный hard cap. Для `orders.customer_email` недиспутные статусы (включая terminal и `processing`) используют `orders.updated_at + 90 дней`; спор — `created_at` resolution event + 90 дней, с hard cap 365 дней от linked reservation `end_time` либо `orders.created_at`, если reservation отсутствует; без resolution event действует только cap.

## 6. `inbox_events` (без DDL)

| Источник | `provider` | `provider_ref` | Хранение |
| :--- | :--- | :--- | :--- |
| Stripe (брони) | `STRIPE` | `event.id` (`evt_…`) | бессрочно (как сейчас) |
| Stripe (пакеты) | `STRIPE` | `pkg:<pi_id>` (только канонический PI; без PI — retryable + alert, без fallback) | бессрочно |
| Telegram staff | `TELEGRAM_STAFF` | `update_id`; claim + handler в одной trx | 7 дней (`gdpr-purge`) |
| Telegram client | `TELEGRAM_CLIENT` | `update_id`; claim + handler в одной trx | 7 дней (`gdpr-purge`) |
| Instance DevOps step-up | `INSTANCE_DEVOPS` | proof nonce; one-time claim в ops auth transaction | 7 дней (`gdpr-purge`); proof expiry ≤5 min |

`UNIQUE(provider, provider_ref)` уже существует (`provider_providerRef_idx`, `20261112_000002_complete_domain_schema.ts:196`). Telegram: `200` только после committed success/confirmed duplicate; retryable handler failure откатывает claim и возвращает `5xx`.

Package revocation marker is an append-only `package_refund_markers` row keyed by canonical PI, not by Stripe event ID; it is written once while holding `package_entitlement:<pi>`. Stripe inbox remains keyed by `event.id`, so distinct retries/orderings are not collapsed. Telegram admission uses one captured server UTC `now`: a row deduplicates only if `created_at > now − 7 days`; equality is expired, and an expired same `(provider,provider_ref)` row is atomically deleted before inserting the new claim. Physical purge later removes rows with `created_at <= captured now − 7 days` and cannot cause false dedup of a reused old ID.

## 7. Staff-карточка (FR-1719; durable barrier table в §1.2)

- `callback_data = s:<action>:<reservationId>:<fp8>`, `action ∈ {approve, reject, complete, blacklist}` (reschedule удалена), `fp8 = sha256(resourceId|startISO|endISO)[0..8]`.
- Карточка устарела, если `fp8` ≠ текущему отпечатку; legacy-числовой формат считается устаревшим. Отпечаток не проверяется для `blacklist`.
- Двухшаговое подтверждение использует `telegram_staff_confirmations`, а не in-memory `Map`: lock key `telegram_confirm:<staffChatRef>:<staffActorRef>:<action>:<reservationId>`, два различных `update_id` от того же actor не старше 30 секунд и совпадающие текущие `slot_fingerprint`/`schedule_version`. Inbox claim, first-update state, удаление barrier row и доменное действие атомарны; commit/handler rollback не оставляет подтверждения вне DB-транзакции. Reschedule атомарно invalidates/deletes armed rows. **SC-004** измеряет eligibility карточек/staleness: 100% slot-unchanged карточек eligible к arm/proceed, 100% slot-changed возвращают `ALREADY_PROCESSED`; это не метрика завершения двух нажатий, а armed intent после version bump требует re-arm.
- Сырой `chatId` и actor ID не входят ни в barrier/advisory key, ни в таблицу/audit/outbox. `staffChatRef` и `staffActorRef` — keyed pseudonyms; actor derived from validated `callback_query.from.id` with a separate HMAC domain. Единственный ключ — `telegram_confirm:<staffChatRef>:<staffActorRef>:<action>:<reservationId>`.

### 7.1 Client webhook: атомарный claim и условный post-commit refund (FR-1718)

- В одной caller `trx`: `inbox_events` claim `update_id` через `INSERT ... ON CONFLICT DO NOTHING RETURNING`, domain decline/cancel, cutoff-eligible credit restore и configured staff outbox row с sealed `to_chat_id` ciphertext через transactional `enqueue(...,trx)`; DB failure throws и откатывает caller trx. Никаких Stripe/Telegram/email вызовов внутри транзакции. Server UTC `admittedAt` захватывается один раз на delivery до trx; `beforeCutoff iff admittedAt < start_time − cutoff`, equality ineligible; rollback retry — новая admission с новым instant; тот же instant управляет restore и job admission.
- Registered durable Payload Job `order-refund` создаётся для eligible Telegram client cancellation, paid pre-cutoff web cancellation и staff approve, включая refund-only resolution из `paid_requires_resolution` после PI reconciliation. Initial job input `{ attemptId, retryGeneration: 0, previousAttemptId: null, origin: 'client-cancel' | 'web-cancel' | 'staff', orderId, pi, idempotencyKey: 'refund-<orderId>:<attemptId>' }`; per-origin CAS `orders.status='completed' AND refund_attempt_id IS NULL` → `status='refund_requested'` сохраняет `orders.refund_attempt_id`, пишет immutable `order.refund_requested.entered` и `payment_events(refund.attempt.admitted)` и enqueue в той же trx. Один order имеет один текущий attempt/job; unknown/pending/transport-unknown reconciliation переиспользует текущие attemptId/input/key. Authorized terminal-failure retry создаёт новый generation/attempt/job/key и оставляет старые immutable. Paid post-cutoff client branch ставит `refund_requested` без cancel job; zero-PI/credit-covered ветка ставит `cancelled` без job.
- Commit failure откатывает claim, domain mutation, restore, job, admission event и outbox; handler возвращает `5xx`, retry использует тот же `update_id`, но получает новый `admittedAt`. Worker под `refund_resolve_<orderId>` lock re-read order и вызывает Stripe только после commit и reconciliation gate, с bounded timeout и persisted key `refund-<orderId>:<attemptId>`; finalization открывает новую trx, приобретает preceding locks в NFR-1707 порядке и refund lock последним. Final CAS + FR-1704 effects требует `status='refund_requested' AND refund_attempt_id=<attemptId>`; stale 0-row result — no-op. Exact `succeeded` + full amount/currency → `refunded`; definite `failed`/`canceled` → nonterminal `refund_failed`; pending/action-needed/unknown/transport-unknown сохраняют `refund_requested` barrier и реконсилируют тот же attempt/job/key. Attempt/generation/job/key history survives crash/N-1 rollback; только FR-1708 terminal-failure evidence допускает новую generation. Staff outbox также dispatches только post-commit.

### 7.2 Telegram outbox lease (FR-1717, F19)

- `lease_token uuid NULL`; claim атомарно выставляет UUID, lease 30 секунд, и возвращает его worker.
- `to_chat_id` хранит только `tg:v1:<base64url(iv|ciphertext|tag)>` AES-256-GCM ciphertext с ключом SHA-256(`TELEGRAM_OUTBOX_KEY`); enqueue seal, dispatch open в памяти, plaintext никогда не логируется, missing key/invalid tag fail closed. `meta_json.toChatRef` — keyed HMAC lookup token из стабильного `TELEGRAM_OUTBOX_LOOKUP_KEY` для staff card-bound auth; redaction использует `enqueueFromStored` pass-through без double-seal. Historical plaintext encrypt/purge идемпотентны; outbox row физически удаляется в 30 дней; `scripts/rotate-telegram-outbox-key.ts` quiesces всех producers/workers через shared `telegram_outbox_key_rotation` advisory locks под exclusive lock rotation, делает final locked sweep и с `TELEGRAM_OUTBOX_KEY_NEXT` resumable bounded re-encrypts+verifies все live rows; corrupt/undecryptable row → nonzero/no switch/resumable evidence; global `PAYLOAD_SECRET` не участвует.
- `finish`, `fail` и heartbeat обновляют только `WHERE id = <id> AND status = 'sending' AND lease_token = <token>`; `0` строк = потеря lease, запись результата запрещена. Heartbeat каждые 10 секунд во время долгой отправки.
- Timeout/unknown outcome не помечается `sent`; после expiry возможен at-least-once retry, но не потеря. Non-PII bookkeeping в `telegram_outbox.meta_json`: `dispatchAttempts`, `unknownAttempts`, `unknownAlertHour`; после 3 unknown attempts — owner alert с dedupe per row/UTC hour, при `MAX_ATTEMPTS=5` automatic dispatch прекращается. Confirmed `sent` или permanent no-op сбрасывает unknown counter/alert marker.

### 7.3 Owner-alert throttle (FR-1728, F16/F21)

- Hourly claim хранится в `audit_events` (`action = 'ops.alert.<type>'`, metadata/order ref без ПДн).
- Отдельная короткая транзакция: `pg_advisory_xact_lock(hashtext('ops_alert:' || type))` → check `(type, orderId|system, hourBucket)` → insert claim → send. `hourBucket` — UTC-aligned `[HH:00,HH+1:00)`, не rolling window.
- Definite send failure освобождает claim для retry; timeout/unknown сохраняет claim и структурированно логирует uncertainty, не помечая success. Adjacent-hour BVA: `HH:00−1 ε`, exact `HH:00`, next-hour−1 ε, exact next hour.
- `payment-dispute`, `refund-failed`, `refund-stuck`, unknown refund outcome, `amount-mismatch`, `partial-refund`, `package-pi-missing`, `refund-past-service`, `package-refund-revoked`, `refund-released-booking`, invalid retention anchor и package/refund exceptions используют тот же PII-free email path. `refund-stuck` fires from a registered bounded idempotent money-resolution aging sweep every 15 minutes (`*/15 * * * *`), one captured UTC `now` + immutable high-water mark, keyset `(agingAnchorAt,orderId)`, pages ≤500 until exhausted, threshold `now >= agingAnchorAt + 24h`; scope `refund_requested|refund_failed|paid_requires_resolution`. Immutable anchors: current `refund.attempt.admitted.created_at`; иначе matching `audit_events` state-entry (`order.refund_requested.entered`, `order.refund_failed.entered`, `order.paid_requires_resolution.entered`); для `refund_failed` приоритет latest current-attempt terminal `refund.outcome.failed`/`canceled.created_at`. `orders.updated_at` запрещён; missing legacy anchor использует immutable `orders.created_at`, `refund-aging-anchor-invalid` alert и backfill без reset. Age detects crashed/exhausted/lost jobs and pre-job disputes; `refund_failed` remains nonterminal. Recipients are OWNER + configured Instance DevOps, deduped per order/UTC hour under `ops_alert:refund-stuck`; no money/order/barrier/job/key mutation or provider create. Runbook R8 owns registration/schedule/anchors/reconciliation; T057/T061 and TC-017-387 own implementation/tests.

## 8. Валидация и константы

| Где | Правило |
| :--- | :--- |
| `Products.bufferBeforeMin` / `bufferAfterMin` | `min: 0`, **`max: 240`** (`MAX_BUFFER_MIN`, FR-1725) |
| `MAX_COMPOSITE_MIN` | `480` (max composite duration; availability lower bound `dayStart − (MAX_COMPOSITE_MIN + MAX_BUFFER_MIN)`, FR-1725) |
| `MembershipPlans` (hook `beforeValidate`) | `kind = discount AND grantSource = package` → ошибка валидации (FR-1714) |
| `planService.validatePlanConfig` | `0 < discountPercent ≤ 100` (FR-1714) |
| `planService.updatePlan` | `version = MAX(version) + 1` по `plan_id` + unique-индекс (FR-1714) |
| Stripe full-refund amounts | invalid/missing/non-safe/non-integer/`charge ≤ 0`/`refunded < 0`/`refunded > charge` → retryable `amount-mismatch`, без marker/mutation; valid partial `0 ≤ refunded < charge` → committed `200` + `PARTIAL_REFUND` alert, без marker/revoke/release; full только при `refunded === charge` (FR-1704) |
| `package_refund_markers` | `UNIQUE(provider,provider_ref)` + `ON CONFLICT DO NOTHING`; lookup по полному tuple provider/PI/event_type/status; defaults `purchase.fully_refunded` / `REVOKED` (FR-1704) |
| `orders.refund_attempt_id` | nullable UUID string (`varchar(36)` + UUID validation) for current attempt; initial admission only with null; reject only with null; retry CAS `status='refund_failed' AND refund_attempt_id=<oldAttemptId>`; final worker CAS `status='refund_requested' AND refund_attempt_id=<attemptId>` (FR-1708) |
| Refund retry generation/key | initial `retryGeneration=0`, key `refund-<orderId>:<attemptId>`; increment only after terminal `failed`/`canceled` + terminal no-refund/no-pending evidence; new attempt/admission/job/key, old history immutable; unknown/pending/transport-unknown reconciles same attempt/key (FR-1708) |
| Refund aging sweep | every 15 min; threshold 24 h; keyset `(agingAnchorAt,orderId)`, pages ≤500; anchors per §7.3; `refund-stuck` OWNER + Instance DevOps per order/UTC hour; no money/state/barrier mutation; R8 (FR-1728) |
| Refund aging constants | `REFUND_AGING_CRON='*/15 * * * *'`; `REFUND_AGING_THRESHOLD_MS=86_400_000`; `REFUND_AGING_PAGE_SIZE=500` (contracts §4) |
| Stripe refund finality | accepted `succeeded`, `pending`, `requires_action`, `failed`, `canceled`; success only identity-matched `succeeded` + safe full amount + equal normalized currency (FR-1708) |
| Telegram outbox | lease 30 s; heartbeat 10 s; alert after 3 unknown; `MAX_ATTEMPTS=5`; row/UTC-hour alert dedupe; reset on sent/permanent no-op (FR-1717) |
| Telegram dedup | valid only `created_at > now−7d`; equality expired; delete expired same key before insert; physical purge later (FR-1718) |
| Staff confirmation | actor-scoped key; `slot_fingerprint` + `schedule_version`; 30 s; distinct update from same actor; reschedule invalidates atomically; SC-004 measures card eligibility (FR-1719) |
| Client cutoff | `admittedAt < start_time − cutoff`; equality ineligible; same instant for restore/job; rollback retry new admission (FR-1718) |
| Invalid retention anchor | quarantine from normal reads + owner alert; repair deadline 24 h; unresolved after 7 d → conservative PII anonymize/delete, non-PII financial refs retained; bounded sweeps converge (FR-1723) |
| `ConsentRecords.defaultColumns` | без `acceptedAt` (FR-1727 d) |
| `MembershipPlans.title/description` | без `localized: true` (FR-1727 d; в БД изменений нет — localization не сконфигурирован) |

## 9. Порядок блокировок (NFR-1707)

`telegram_confirm:<staffChatRef>:<staffActorRef>:<action>:<reservationId>` → `resource_slot_lock_<resourceId>` → `resource_slot_cancel_<reservationId>` / row-lock `slot_reservations … FOR UPDATE` → all required `package_entitlement:<pi>` locks sorted lexicographically by PI → `membership:<clientId>` → `refund_resolve_<orderId>`. Paths that do not need an earlier lock skip it. The PI locks are shared by full-refund marker writes, package fulfillment, and restores of package-backed lots. Initial staff/web-cancel/Telegram-client admission commits `attemptId`, `retryGeneration=0`, `orders.refund_attempt_id`, `refund.attempt.admitted` and registered `order-refund` with `refund-<orderId>:<attemptId>` before any Stripe call. Retry admission under the same refund lock CASes `refund_failed + oldAttemptId` and atomically commits new generation/attempt/admission/job/key while old history stays immutable. The worker's network I/O is post-commit; finalization opens a new trx, acquires all required preceding locks in the global order and the refund lock last, re-reads and atomically CASes final state + FR-1704 effects only with `status='refund_requested' AND refund_attempt_id=<attemptId>`. Full-refund webhook shares the lock; stale 0-row CAS performs no write. Inbox claim/domain/restore/job/admission/outbox remain one trx. `40P01` → `409 CONFLICT` (пользовательский запрос) / throw → 5xx (Stripe/Telegram webhook, retry). Alert throttle — отдельная короткая транзакция с `ops_alert:<type>`, не вложенная в domain locks.

## 10. Классификация данных (без изменений, уточнения)

- `plan_versions` — публично только `version.id === plan.currentVersion` при active parent; list и direct-by-ID используют один predicate, admin bypass отдельно (FR-1714).
- `slot_reservations.settlement_json.clientId` — псевдонимный идентификатор, очищается purge (FR-1723); `restoreGeneration` — неперсональный operational integer.
- `credit_ledger.*` — финансовая запись без ПДн; Payload `grantRef` стабилен, DB self-FK — `grant_ref_id`, JSON lot key — `grantId`; связь с бронью сохраняется (research D18, правовое основание).
- `audit_events.metadata_json` — `chatRef` keyed pseudonym/reservation ref, сырой `chatId` запрещён; исторические raw values очищаются/псевдонимизируются (FR-1723).
- `inbox_events` (Telegram) — `update_id` без ПДн, TTL 7 дн; claim+handler транзакционны.
- `telegram_staff_confirmations.staff_chat_ref` и `staff_actor_ref` — keyed pseudonyms, не raw Telegram IDs; строка содержит action/reservation/update IDs, slot fingerprint/version и короткий срок жизни ≤ 30 с, просроченные строки удаляются bounded purge.
- `package_refund_markers` — canonical PI и фиксированные internal event/status значения, без raw Stripe payload и PII; финансовый marker сохраняется как часть audit trail.
- `orders.refund_attempt_id` / `payment_events(refund.attempt.admitted, refund.outcome.*)` / `payload_jobs.input` — неперсональные financial/operational refs; current attempt identity plus durable retryGeneration/previousAttemptId/key metadata, append-only history, без raw Stripe object/PII.
- `telegram_outbox.lease_token` — operational UUID, не PII; nullable после finish/expiry по политике worker.

## 11. Restore oracle и durability checks (FR-1726 g, F17/F18)

- Тест передаёт original lot row id и инжектируемый `now`; без исходного лота orphan-restore oracle не допускается.
- Живой eligible лот ≥ 7 дней → `restore(grant_ref_id = lot.id)`, spendable delta `+1`; истёкший/близкий лот → standalone `restore(grant_ref_id = NULL, expires_at = now + 7d)`, spendable delta `+1`.
- Revoked membership → standalone restore + immediate expire в одной trx, оба ledger rows сохраняются, spendable delta `0`; cutoff-ineligible paid release → нет restore, delta `0`. SC-003 conservation проверяется для всех трёх веток.
- Late re-consume/allocation/generation/snapshot/reservation UPDATE находятся в одном SAVEPOINT; реальный `23P01` откатывает все tentative writes, после чего outer trx записывает resolution.
- Multi-restart/multi-late-consume сценарий проверяет, что `restoreGeneration` не сбрасывается и новые `source_ref` не конфликтуют со старым dedup.
- Initial hold release writes restore generation `g0`; a successful late re-consume increments `restoreGeneration` from 0 to 1 in the same transaction. The next cancellation restores with `g1` and leaves generation at 1; only another successful late re-consume increments it again.

## 12. GDPR retention matrix: booking/order, waitlist и Telegram links (FR-1723)

Все выборки используют один captured UTC `now`, keyset/bounded batches ≤ 500 и PII-presence predicate; повтор не сканирует уже очищенные строки как кандидатов.

| Данные / класс | Deadline | Действие |
| :--- | :--- | :--- |
| `slot_reservations` PII + `settlement_json.clientId` | `RELEASED`: `updated_at + 90 days`; прочие статусы: `end_time + 90 days`; open money dispute: latest `order.money_dispute_resolved.created_at + 90 days`, hard cap `end_time + 365 days` | очистить `customer_name`, `customer_phone`, `customer_notes`, `ai_triage_json`, `settlement_json.clientId`; historical reservation/FK сохраняются |
| `orders.customer_email` | non-dispute (terminal/`processing`): `updated_at + 90 days`; dispute: latest resolution event + 90 days, hard cap 365 days от linked reservation `end_time`, иначе `orders.created_at` | очистить email; без resolution event действует только hard cap |
| `audit_events.chatRef` / historical raw `chatId` | linked reservation/order deadline; unlinked — `created_at + 90 days` | удалить `chatRef`; raw `chatId` удаляется/псевдонимизируется идемпотентно, новые raw values запрещены |
| `waitlist_entries` `pending` / `waiting` | `expires_at + 90 days` | удалить PII-bearing строку |
| `waitlist_entries` `notified` / `converted` / `expired` / `cancelled` | `updated_at + 90 days` | удалить PII-bearing строку; `notified` не получает бессрочного исключения |
| `tg_links`, linked reservation/order | retention deadline связанной reservation/order | удалить `chat_id`/строку, включая dispute-linked rows |
| `tg_links`, open money dispute | resolution event + 90 days, hard cap 365 days | cap применяется и к dispute-linked link; anchor — linked reservation `end_time`, иначе `orders.created_at` |
| `tg_links`, unlinked | `created_at + 90 days` | удалить `chat_id`/строку |
| `telegram_staff_confirmations` | `expires_at` | bounded purge ≤ 500; срок жизни ≤ 30 s |
| Telegram `inbox_events` | admission valid only `created_at > now−7d`; physical delete at `created_at + 7 days` | admission atomically deletes expired same key before insert; later bounded physical purge |
| `telegram_outbox` / sealed `to_chat_id` | `created_at + 30 days` | physical row delete; historical plaintext destination encrypt/purge идемпотентно, sealed destination не переживает row deadline |
| Null/invalid `end_time`, `updated_at`, `created_at`, `expires_at` | немедленно quarantine + owner alert; repair deadline 24 h; если unresolved после 7 d — conservative PII purge | исключить строку из normal reads; bounded repair/conservative sweeps очищают/удаляют PII, сохраняя non-PII financial refs; повторные runs сходятся без оператора |

Null/invalid deadline anchor никогда не продлевает retention молча. Все retention deadlines inclusive: строка eligible при `now >= deadline`; exact deadline уже очищается/удаляется. BVA для каждого status/link класса: deadline −1 ε → retained, exact deadline → purged, +1 ε → purged; 1 201 eligible rows проверяют две полные страницы + 1 и отсутствие skips. Все purge/repair выборки используют один captured UTC `now` и батчи ≤ 500. Не-PII финансовые/audit references сохраняются по своему legal basis.

## 13. N-1 compatibility image и replay oracle (NFR-1703)

- Compatibility image = baseline `814a55bf06830dfd77c227bdb84da95db3392577` + отдельно reviewed immutable backport commit. Обязательный backport: все raw-SQL `grant_id → grant_ref_id`; production fake-gateway guard; fail-closed `CLIENT_IP_SOURCE`; PI string/object normalization; `pkg:<pi>`; durable marker check/insert; marker-aware fulfillment/refund/no-op; revoke всех grant+standalone restore lots; revoked-package restore + immediate expire; registered `order-refund` handler able to reconcile pending N-created jobs with exact `{attemptId,retryGeneration,previousAttemptId,origin,orderId,pi,idempotencyKey:'refund-<orderId>:<attemptId>'}` input, same-attempt unknown/pending recovery, terminal-failure retry generation/new key only after fully paginated absence evidence and fresh authorized provider write-quiescence change-record, durable actor-scoped Telegram confirmation/distinct-`update_id` barrier, sealed outbox destination with `meta_json.toChatRef` lookup and `enqueueFromStored` redaction pass-through, key-rotation script, and outbox lease-token CAS/heartbeat/unknown bookkeeping. Unchanged baseline in-memory barrier or id-only `finish()`/`fail()` is forbidden; missing security parity keeps Telegram/provider workers disabled and blocks rollback.
- Rollback rehearsal: deploy N schema → application-only rollback на compatibility image **без `down()`** → admin/ledger consume+restore+expiry/security/money smoke. Записать source commit, image digest и reviewed diff.
- Negative production boot tests: `E2E_GATEWAY=fake` и missing/invalid `CLIENT_IP_SOURCE` обязаны fail closed. Любой успешный boot блокирует rollback evidence.
- Replay matrix использует данные/события/jobs, созданные N, с записанным `N` replay count: paid pre/post-cutoff web cancellation и crash-after-Stripe recovery; duplicate package checkout/PI success; full/partial/invalid-amount refund; pre-fulfillment refund; post-fulfillment refund; post-revoke restore; queued/in-progress `order-refund` before and after Stripe response; webhook/worker в обоих commit orders; restored `refund_requested`, `refund_failed` и `paid_requires_resolution`; unknown/pending/transport-unknown same-attempt reconciliation; retry generation `0→1` with new attemptId/job/key; sealed destination/chatRef lookup and redaction pass-through, same-`update_id` replay, cross-actor confirmation, reschedule invalidation and stale outbox lease-token writes. N-created job input восстанавливается как точный `{attemptId,retryGeneration,previousAttemptId,origin,orderId,pi,idempotencyKey}`. Оракул: 0 duplicate membership/grant/refund jobs/Stripe effects, 0 spendable revoked visits, один PI marker, balance 0 для revoked package, 0 stale-worker overwrites, сохранение N-created financial history, successful same-attempt pending-job recovery and correct new-generation/key admission.
- **Behavioral parity**: одна и та же shared fixture matrix запускается независимо на N и compatibility image; сравниваются normalized ledger rows/balances, marker tuples, attempt chain (generation/previousAttemptId/status/key), job inputs/statuses, Stripe effects (operation/PI/amount/currency/key/result/count), durable confirmation/actor/update-ID state и outbox lease-token/CAS outcomes, включая оба webhook/worker commit orders, retry generation/new key, same-ID replay, cross-actor presses, reschedule invalidation и stale-token writes. Нормализация исключает только run-specific UUID/timestamp/id values, сохраняя semantic links/counts; N-created replay остаётся отдельным обязательным oracle.
- После DB restore traffic и business workers остаются закрыты, пока сверяются Stripe refund outcomes новее checkpoint и все восстановленные non-terminal refund cases. Settled effects применяются идемпотентно; queued/running/crashed и unknown/pending/`requires_action`/transport-unknown attempt восстанавливается только с точным durable job/attempt/`refund-<orderId>:<attemptId>` key. Из `refund_failed` новая generation допускается только после terminal `failed`/`canceled` + полностью пагинированного terminal no-refund/no-pending evidence + fresh authorized provider write-quiescence change-record по FR-1708; old history immutable. Unresolved/ambiguous outcome сохраняет attempt barrier и запрещает reject или другой create. Изолированный `gdprPurge` завершается до reopening.
