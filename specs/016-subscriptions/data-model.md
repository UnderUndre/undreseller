# Data Model: 016-subscriptions

**Date**: 2026-11-22 · **Канон**: Payload collections (db-postgres) + raw-SQL миграция Expand-only (Constitution X, канон 002/014). Все новые коллекции `versions: false, drafts: false` → без versions-таблиц → twin-column ловушка 014 (AG-F1) не применяется.

## 1. Collections (новые таблицы)

### MembershipPlan (`membership_plans`)
| Поле | Тип | Правила |
| :--- | :--- | :--- |
| `kind` | enum `visits\|discount` | required |
| `grantSource` | enum `package\|subscription` | required; combo `discount+package` → отклонено сервисом (FR-1602) |
| `active` | boolean | default false; деактивация не трогает существующие членства |
| `ownerRole` | enum `owner\|performer` + `performerId` (nullable → Users) | RBAC-скоуп (FR-1603) |
| `currentVersionId` | → PlanVersion | указатель активной версии |
| Связи | `hasMany` Membership | `adopted: false` (каскад purge канон 013) |

### PlanVersion (`plan_versions`) — write-once
| Поле | Тип | Правила |
| :--- | :--- | :--- |
| `planId` | → MembershipPlan | required |
| `version` | integer | монотонный per-plan |
| `snapshot` | json | `{priceMinor, currency, interval?, discountPercent?, discountFixedMinor?, services[], products[], rules:{rolloverMax, expiryDays, minTermMonths, pauseAllowed, noticePeriodDays, noShowBurnsVisit, refundRestoresCredit, discountAppliesFromPeriod}}` |
| `stripePriceId` | text nullable | W2, синк D7 |
| Invariant | — | `access.update/delete: () => false`; правка плана = INSERT новой версии |

### Membership (`memberships`)
| Поле | Тип | Правила |
| :--- | :--- | :--- |
| `clientId` | → `users` (канон F8) | required; partial unique `(client_id, plan_version_id)` только для subscription (фикс F1 analyze#1) |
| `planVersionId` | → PlanVersion | required |
| `status` | enum `active\|past_due\|paused\|canceled\|unpaid\|expired` | зеркало W2 / прямой active для W1-пакетов |
| `kind` | derived enum `visits\|discount` | денормализовано из версии для фильтров settlement |
| `currentPeriodStart/End` | timestamptz nullable | W2 |
| `stripeSubscriptionId` / `stripeLatestInvoiceId` | text nullable | W2, уникальный индекс на subscriptionId |
| `cancelAtPeriodEnd` | boolean | default false |
| `pausedAt`, `canceledAt`, `expiredAt` | timestamptz nullable | lifecycle-аудит |
| `consentRecordId` | → ConsentRecord nullable | W2 required для subscription |

**State transitions (Membership.status)**: `active → past_due` (invoice.payment_failed) → `active` (recovery) | `active → paused` (pause) → `active` (resume, новый период) | `active → canceled` (self-serve/admin, cancel_at_period_end: привилегии до currentPeriodEnd) | `active → unpaid` (retries exhausted, Dashboard setting) | `package`-членства: `active → expired` (все визиты expired/пакет исчерпан и срок вышел).

### CreditLedger (`credit_ledger`) — append-only
| Поле | Тип | Правила |
| :--- | :--- | :--- |
| `clientId` | → `users` (канон ecommerce customers override: `customers.slug='users'`, фикс F8 antigravity) | required |
| `membershipId` / `planVersionId` | → … | nullable (expire-записи от cron) |
| `type` | enum `grant\|consume\|restore\|expire` | required |
| `amount` | integer (визиты, НЕ деньги) | `grant/restore > 0`, `consume/expire < 0` (знак в записи; баланс = SUM) |
| `grantId` | self-FK nullable → `credit_ledger(id)` | для consume/restore/expire: партионный учёт лота (фикс F3 antigravity); expire списывает `grant.amount − Σconsumed − Σexpired` |
| `sourceRef` | text | гранулярный: `booking:<intentId>:<positionIndex>` / `order:<id>:<positionIndex>` / `stripe:in_<id>` / `cron:expiry:<runId>:<clientId>:<grantId>` (фикс F2 antigravity) |
| `reason` | text | человекочитаемая причина (i18n-ключ) |
| `expiresAt` | timestamptz nullable | для grant; restore наследует expiresAt гранта с полом `GREATEST(original, now+7d)` (фикс F3) |
| Инварианты | — | `access.update/delete: () => false`; `UNIQUE(client_id, source_ref, type)` (идемпотентность, FR-1605 — фикс F2); `INDEX(client_id, expires_at)`; advisory lock `pg_advisory_xact_lock(hashtext('membership:'\|\|client_id))` на каждую операцию |
| PII | — | ноль: только id-ссылки (NFR-1608, GDPR-каскад 013) |

### ConsentRecord (`consent_records`)
| Поле | Тип | Правила |
| :--- | :--- | :--- |
| `clientId`, `planVersionId` | → … | required |
| `termsVersion` | text | канон условий |
| `acceptedAt` | timestamptz | required |
| `channel` | enum `web\|telegram` | канал консента |

## 2. Additive-колонки (существующие таблицы)

| Таблица | Колонка | Тип | Назначение |
| :--- | :--- | :--- | :--- |
| `booking_intents` | `settlement_json` | jsonb NULL | снапшот SettlementDecision на момент брони (US3) |
| `orders` | `settlement_json` | jsonb NULL | снапшот SettlementDecision на момент заказа (US3) |

Backfill не требуется: колонки пишутся только новым кодом, старые записи остаются NULL (Phase 1 Expand; Dual-Write/Cutover/Contract N/A — шаблонный случай «pure CREATE TABLE + nullable columns», Phase 1 only).

## 3. Индексы и конкурентность

| Индекс | Назначение |
| :--- | :--- |
| `UNIQUE(credit_ledger(client_id, source_ref, type))` | идемпотентность операций per-client (фикс F2 antigravity: глобальный индекс падал 23505 на крон-мульти-клиентах и мульти-корзинах) |
| `INDEX(credit_ledger(client_id, expires_at))` | баланс FIFO + expiry sweep |
| partial `UNIQUE(memberships(client_id, plan_version_id)) WHERE status IN ('active','past_due','paused') AND grant_source='subscription'` | одно активное subscription-членство на версию; **package-покупки создают отдельные строки** (spec §3 «второй пакет = второй независимый grant», тест T014) — фикс F1 analyze#1 |
| `ALTER TYPE enum_payload_jobs_task_slug / enum_payload_jobs_log_task_slug ADD VALUE IF NOT EXISTS` для `expiry-sweep` / `pre-expiry-notify` / `renewal-reminders` + регистрация задач в `src/payload.config.ts` (фикс F7 antigravity, канон 013 `20261118_000001_local_ai_triage.ts:10`) | jobs-очередь Payload иначе падает `22P02 invalid input value for enum` |
| `UNIQUE(memberships.stripe_subscription_id)` | W2 зеркало |
| `pg_advisory_xact_lock` per-client | серийность операций баланса (D6) |

## 4. Валидационные правила (payload + Zod API-слой)

1. `discount+package` → `422 DISCOUNT_PACKAGE_INVALID` (FR-1602).
2. `kind=discount`: `discountPercent` XOR `discountFixedMinor > 0`; `minTermMonths ≥ 1`.
3. `noticePeriodDays ∈ [0..60]`; `discountAppliesFromPeriod ≥ 1` (default 2).
4. PERFORMER-план: `snapshot.services ⊆ свои services` → иначе `403 PLAN_SCOPE_FORBIDDEN` (FR-1603).
5. Границы: `MAX_ACTIVE_PLANS_PER_CLIENT = 10`, `MAX_PLANS_PER_INSTANCE = 50` (fix Gate 3 аудита).
6. `grant`: `amount > 0`, `expiresAt > now` (для package — по правилам версии); `consume`: сумма FIFO ≤ текущий баланс.

## 5. Связи с доменом (не мутируются)

- `BookingIntents` (007/014): читает settlement_json, FSM не расширяется; consume-триггер = переход в BOOKED (existing transition point).
- `Orders` (001): settlement_json + полный-покрытие заказ = `amount=0` (NONE-канон AG-F2 расширен меткой `MEMBERSHIP_CREDIT` в settlement_json).
- `Users.roles` (канон): OWNER/PERFORMER-границы планов; OPERATOR без доступа.
- GDPR purge (013): каскад anonymize memberships + hard-delete леджера клиента.
