# Implementation Plan: 017-code-review

**Branch**: `specs/017-code-review` (planning) → `017-code-review` (implementation)  
**Plan revision**: **v1.8** · **Date**: **2026-11-28** · **Revised**: **2026-11-29 (zcode Z1-Z5; R1–R9 and N1–N6/A1–A7 remediation)** · **Spec**: [spec.md](./spec.md) **v1.12**  
**Review basis**: requirements-audit run #9 (**REJECTED**) and analyze v1.7 (**CRITICAL**) remain historical remediated baselines; run #10, analyze v1.8 and qoder v1.8 working-tree PASS fingerprints are superseded. Qoder review **v1.9 HIGH F1–F5**, analyze/qoder **v1.10 R1–R9** and qoder/analyze **v1.11 N1–N6/A1–A7/RV-01–RV-04/C1/M1–M2/F1–F4/A1–A3/H1–H2/M1/INT-F1–F4/IA1–IA3** are the current remediation input; qoder v1.5 and copilot v1.6 remain historical inputs. Implementation closure is not claimed.  
**Gate 2.5**: requirements-audit run **#13**, analyze **v1.11** and qoder review **v1.11** are **PENDING** re-validation after R1–R9 and N1–N6/A1–A7. No working-tree PASS is claimed for this revision.  
**Implementation status**: **BLOCKED** until the current audit/analyze/review checks reach PASS and T098 binds that evidence to an immutable planning SHA, creates the planning commit and stage tags, and records ≥ 2 recognized external reviewer PASS reviews bound to the same SHA.

Канон этой ревизии: spec/contracts/research **v1.12**, data-model **v1.11** (без изменений), plan **v1.8**, tasks **T001–T098** (98 tasks; task graph 78 edges). QA target — **389 TC / 50 AC / 34 Edge Cases / 13 critical technique sets**; это inventory target, не execution evidence. Findings V01, V02, C03, C04, F01, F02, F03, F05, F06, F07, F08, U01, U02, U03 и analyze D1, D2, F1, F3, F5, F6, G1, C1, E1 закодированы в дизайне, но их implementation closure не заявлен. Qoder v1.9 F1–F5 remediate retry generation/new key, refund aging, expired-only maps, both-mode IP probes и N/N-1 parity. Requirements-audit run #13, analyze v1.11 и qoder review v1.11 — **PENDING** re-validation; QA/RTM execution, T096/T097 signoff, rollback evidence T070 и T098 governance остаются **PENDING**; `/speckit.implement` — **BLOCKED**.

> **v1.11 supersession (2026-11-28, R1–R9 and N1–N6/A1–A7)**: fixes are folded into existing FRs/EDGEs/tasks/alert-types without changing the 98-task / 157-edge graph; the QA target is 389 TC. Historical working-tree PASS fingerprints are superseded; current checks must be rerun and T098 must bind the new SHA.

## Summary

017 делает существующий продукт развёртываемым и честным по деньгам без новых фич.

- **Схема.** Ручная `20261122_000002_memberships_schema` создаёт 8 таблиц: 5 membership-коллекций, `plan_versions_rels`, `telegram_staff_confirmations` и migration-only `package_refund_markers` с `UNIQUE(provider,provider_ref)`. Добавляет `slot_reservations.settlement_json`, стабильный self-FK `credit_ledger.grant_ref_id`, nullable `telegram_outbox.lease_token`, nullable `orders.refund_attempt_id`, confirmation binding `slot_fingerprint + schedule_version` и зарегистрированный job enum `order-refund` в обоих job-контурах. `payment_events_full_refund_pi_uidx` не создаётся; новой блокирующей DDL над `payment_events` нет. Existing `payload_locked_documents_rels` получает nullable columns + `NOT VALID` FK, а non-transactional `apply-nonlocking-ddl.ts` создаёт concurrent indexes и validates FK с readiness gate. Guarded `down()` проверяет все 8 таблиц, added/relationship/confirmation columns и durable job/log references до первого drop. Payload-поле остаётся `grantRef`; raw SQL использует `grant_ref_id`, JSON-ключ лота — `grantId`.
- **Вебхуки и рефанды.** Дедуп по `event.id` сочетается с business-state CAS. Full-refund marker живёт в `package_refund_markers`, вставляется под общим PI lock до lookup/mutation и проверяется по полному tuple; partial refund не создаёт marker. Будущая активная бронь освобождается и восстанавливает визиты атомарно, уже `RELEASED` не получает повторный release/restore, прошедшая услуга остаётся историей с owner alert. Revoke гасит **все** grant и standalone restore lots отозванного membership с остатком >0; поздняя fulfillment блокируется marker, поздний restore даёт standalone restore+immediate expire, net zero. Durable initial `attemptId`, `retryGeneration=0`, `previousAttemptId=null` и key `refund-<orderId>:<attemptId>`, admission CAS по `orders.refund_attempt_id`, зарегистрированный `order-refund`, expected-attempt final CAS и общий `refund_resolve_<orderId>` разделяют admission и provider outcome для staff, Telegram и paid web cancellation; web cancel больше не вызывает Stripe напрямую. Unknown/pending/transport-unknown реконсилирует тот же attempt/job/key; только authoritative terminal `failed`/`canceled` + полностью пагинированный terminal no-refund/no-pending evidence + authorized provider write-quiescence change-record допускает staff retry (иначе manual-only) с CAS old attempt, новым `attemptId`, `retryGeneration+1`, admission event/job/key; old history immutable, stale worker не пишет статус/release/restore/final audit.
- **Визиты.** `lotBalanceSql`, `LedgerLot`, consume result и snapshot сохраняют `membership_id` фактического FIFO-лота. Три restore-исхода явны: live eligible `+1`, revoked restore+expire net `0`, cutoff-ineligible paid release без restore. Лот-модель, durable `restoreGeneration`, единый `SAVEPOINT` для re-consume/allocation/generation/snapshot/reservation UPDATE, реальный `23P01` rollback, keyset-expiry и backlog исключают потерю, повторное начисление и refund A → spendable B attribution. Restore переиспользует caller `trx`.
- **Пейджер и waitlist.** Outbox получает lease 30 s / heartbeat 10 s / alert после 3 unknown / `MAX_ATTEMPTS=5`, token CAS, row/UTC-hour dedupe и AES-256-GCM sealed destination с 30-day physical purge; stale worker не пишет результат. Staff barrier использует `telegram_confirm:<staffChatRef>:<staffActorRef>:<action>:<reservationId>` и хранит `slot_fingerprint + schedule_version`; reschedule атомарно инвалидирует armed rows. Telegram admission принимает dedup только при `created_at > now−7d`, удаляет expired same-key row до insert; client cutoff использует один server UTC `admittedAt`, строгий `<`, equality ineligible. Inbox claim, domain mutation, eligible restore, durable attempt/job/admission event и configured staff outbox commitятся в одной caller transaction; network — только post-commit. Paid post-cutoff → `refund_requested` без client job, zero-PI/credit-covered → `cancelled` без job. Waitlist и `tg_links` получают полную PII retention matrix; invalid anchors — quarantine/alert/24 h repair/7 d conservative purge.
- **Безопасность и данные.** Wave A включает US1–US5: composite/date/replay, GDPR, ICS, booking-links и OTP закрываются до пилота. Публичный каталог отдаёт только current version активного плана; E2E-seam изолирован отдельным POST. Оба `CLIENT_IP_SOURCE` режима требуют versioned mode-specific edge config/runbook и внешнего direct-origin probe; `proxy` перезаписывает XFF/X-Real-IP, pass-through/append — блокирующий negative. Bounded maps вытесняют только expired entries: full live map → `rateLimiter` 429 для нового ключа, `slotCache` bypass/recompute, без reset живых окон. Owner alerts используют UTC-aligned hourly bucket; definite send failure освобождает claim, unknown сохраняет его и логирует неопределённость. Зарегистрированный money-resolution aging sweep работает каждые 15 минут, порог 24 h, keyset ≤500, immutable anchors/high-water mark; покрывает `refund_requested`, `refund_failed` и pre-job `paid_requires_resolution`, `refund-stuck` OWNER + Instance DevOps per order/UTC hour, без money/state/barrier mutation.
- **Гейты.** Planning governance (T098) предшествует реализации. Requirements-audit run **#13** (zcode-method) **PASS** и analyze **v1.12** **PASS**; qoder review v1.11 **PENDING**; исторические working-tree PASS не являются evidence этой ревизии. QA target — **389 TC / 50 AC / 34 Edge Cases / 13 critical technique sets**, execution evidence не заявлен. T098 только привязывает immutable SHA, создаёт planning commit/stage tags и фиксирует ≥ 2 recognized external PASS после текущих checks. В каждой волне ручной UAT завершает `qa/signoff-report.md`; после `APPROVED` или `APPROVED WITH RISKS` выполняется независимый code-review, только `BLOCKED` останавливает цепочку.

Поставка идёт двумя волнами под локальным pre-push гейтом. Wave A — полный prerelease-контур пилота; Wave B — только оставшийся performance/hygiene scope.

## Source Map

| Источник | Авторитет / ревизия | Использование в плане и задачах |
| :--- | :--- | :--- |
| [`spec.md`](./spec.md) | Нормативные требования, **v1.12 / 2026-11-29** | Scope, US1–US6, FR/NFR, AC, EDGE-09..13/26..34, Kill Criteria, governance |
| [`data-model.md`](./data-model.md) | Схема, состояния, retention, **v1.11 (без изменений в Z-цикле)** | 8 таблиц, marker/attempt/generation/CAS, aging anchors, restore-ветки, lock order, GDPR matrix, N-1 replay/parity |
| [`contracts/remediation-contracts.md`](./contracts/remediation-contracts.md) | HTTP/internal contracts, **v1.12** | Exact job input/key, retry generation, lease constants, aging sweep, expired-only map, strict cutoff/dedup, both-mode IP probe, error shapes |
| [`research.md`](./research.md) | Решения D1–D43, **v1.12** | Migration placement, parity fixtures, refund finality/retry, aging sweep, bounded map, compatibility image/parity |
| [`requirements-audit.md`](./requirements-audit.md) | Run #9 **REJECTED** historical; run **#13 PASS** (zcode-method, v1.12) | Current gate PASS, bound at T098 |
| [`reviews/analyze.md`](./reviews/analyze.md) | Analyze **v1.12 PASS** (zcode-method; supersedes v1.7 CRITICAL и v1.9 kilo PASS — historical в reviews/historical/) | Current gate PASS, bound at T098 |
| [`reviews/qoder.md`](./reviews/qoder.md) | Qoder **v1.9 HIGH F1–F5** — remediation basis; qoder review **v1.11 PENDING** | Retry generation/new key, aging sweep, expired-only maps, both-mode probes, N/N-1 parity; qoder v1.5/copilot v1.6 — historical inputs |
| [`tasks.md`](./tasks.md) | T001–T098; task graph **98 tasks / 78 edges** | Phase 0 T098 governance root; T096/T097 execution/signoff gates; lane ownership and dependency order |
| `qa/{rtm-matrix,test-cases,uat-scenarios,regression-suite}.md` | Inventory target **389 TC / 50 AC / 34 Edge Cases / 13 critical technique sets** | QA owner has synchronized F1–F5/R1–R9/N1–N6/A1–A7 cases/RTM/UAT; execution evidence remains pending under T096/T097 |
| [`.specify/memory/constitution.md`](../../.specify/memory/constitution.md) | v1.10.1 | Principle VI/VII/IX — governance; X — Expand/Contract; XII — QA contour; XIV — GTM-only |

## Technical Context

**Language/Version**: TypeScript 5.7.2, Next.js 16.4.1 (App Router), React 19, Node ^22.23.4 / ≥ 24.22.1  
**Primary Dependencies**: Payload 3.93.0 (`@payloadcms/db-postgres`, `plugin-seo` 3.93.0), `stripe` 18.5.0, grammY ^1.46, next-intl ^4.15 — **0 новых зависимостей** (NFR-1705; `tsx` 4.23.15 и `vitest` 4.0.18 уже devDependencies)  
**Storage**: PostgreSQL 16; ручные raw-SQL миграции; 8 новых таблиц, включая migration-only `package_refund_markers`; `orders.refund_attempt_id`, `slot_reservations.settlement_json`, `telegram_outbox.lease_token`; GiST exclusion `slot_reservations_no_overlap`  
**Testing**: vitest int (declared `4.0.18`, effective override/lockfile `4.1.0`; 232 существующих, `fileParallelism: false`) + новые наборы на временных scratch-БД; Playwright e2e; mock `BotLike`; harness Stripe; реальные конкурентные PostgreSQL-тесты для `23P01`; QA inventory 389 TC / 50 AC / 34 Edge Cases / 13 critical technique sets, не execution evidence  
**Target Platform**: Linux docker, single-instance (`REPLICA_COUNT=1`, app ≤ 500 MB); edge — Cloudflare Tunnel с закрытым origin **либо** trusted proxy с overwrite XFF/X-Real-IP; оба режима требуют versioned config и внешнего direct-origin probe  
**Project Type**: Next.js + Payload admin, модульный монолит  
**Performance Goals**: availability p95 < 50 мс / p99 < 120 мс при ≥ 50k броней (NFR-1701); expired-only map O(1) с капами 10k / 1k / 10k и явным overflow (NFR-1702); fresh deploy ≤ 60 с (NFR-1703)  
**Constraints**: денежный канон 003/012/014/016; существующие FSM-состояния + одно новое событие `CREDIT_COVERED`; refund retry только через существующие статусы заказа и новую generation/attempt/key после terminal-failure + fully paginated absence + write-quiescence evidence; Expand-only; i18n ru/en; parameterized SQL  
**Scale/Scope**: 28 FR + 7 NFR; T001–T098; одна DDL-миграция в Foundational/Wave A; Wave B без DDL  
**Security Surface & STRIDE Triggers**: деньги, IP trust boundary, токены, ПДн, staff-actions, E2E fulfillment — STRIDE required  
**Database Migration Trigger**: да; Expand Phase 1, совместимость N/N-1 обязательна  
**Supply Chain & Licensing**: без новых runtime-зависимостей; `allowBuilds` для существующих `@parcel/watcher`/`@swc/core`; `pnpm audit --audit-level=high` = 0  
**Research Spikes & Disposal**: спайков нет; research D1–D40 synced to v1.11 contracts; QA target is 389 TC / 50 AC / 34 Edge Cases / 13 critical technique sets, with execution evidence pending.

## Architectural Topology Evaluation

Модульный монолит сохраняется. Новых сервисов и очередей нет: alerts остаются функцией приложения через Resend, refund retry и aging sweep — зарегистрированными Payload Jobs `order-refund`/`refundAgingSweep`, гейты — локальным git hook. Durable retry Telegram выражается существующими `inbox_events`/outbox-механизмами, а не новой инфраструктурой. Критерии выделения сервиса не выполняются.

## Constitution Check

*Requirements-audit run #13, analyze v1.11 и qoder review v1.11 — **PENDING** re-validation после R1–R9 and N1–N6/A1–A7. Historical working-tree PASS результаты не являются evidence этой ревизии. `PENDING` ниже относится к analyze/review, immutable governance binding, execution/signoff и rollback/origin evidence. До T098, T096 и T097 запрещено заявлять closure этих внешних gates.*

| Принцип | Статус | Комментарий |
| :--- | :--- | :--- |
| I–III | N/A | AI-конфиг не затрагивается |
| IV | N/A | app-репозиторий |
| V | PASS | ultrathink-маркеры не трогаем |
| VI (Cross-AI review) | **PENDING: run #13 / analyze v1.11 / qoder review v1.11 / SHA binding** | Сначала текущие audit/analyze/review должны получить PASS; затем T098 привязывает их к immutable planning SHA, создаёт planning commit/stage tags и фиксирует ≥ 2 recognized external PASS на том же SHA. Qoder v1.9 F1–F5 — remediation input, не gate PASS. |
| VII (Artifact versioning) | **PENDING / T098** | Зафиксировать spec/data-model/contracts/research v1.11 / plan v1.7 / tasks 98 и QA target 389 TC, затем `snapshot-stage.ps1`. Тегов на незакоммиченных артефактах нет. |
| VII-B (Business plan) | PASS | waiver VII-B.5 на BP v2.8.0; новых SKU/цен/провайдеров/runtime-зависимостей нет |
| VIII | PASS | кандидаты `/learn`: migration-only marker, actual-lot membership attribution, durable attempt/generation/CAS, aging sweep, expired-only maps, both-mode probes, N/N-1 parity |
| IX (Two-phase branches) | **PENDING / T098** | Planning-ветка и immutable snapshot создаются владельцем после текущих checks; implementation-ветка — только после merge planning. |
| X (Expand/Contract) | **DESIGN ENCODED / evidence PENDING** | 8 новых таблиц, nullable columns и additive enum labels; `payment_events` не получает DDL. Existing rel table indexes/FKs use non-transactional concurrent/validation completion with readiness gate. N-1 compatibility image с marker/attempt/generation/job/Telegram-security awareness, shared parity и rehearsal — T070. `down()` только empty scratch. |
| XI | PASS | throwaway-PoC не требуются |
| XII (QA contour) | **PENDING: run #13 / analyze v1.11 / qoder review v1.11 / execution** | QA inventory — 389 TC / 50 AC / 34 Edge Cases / 13 critical technique sets. T098 выполняет только immutable SHA/tags/≥2 recognized external PASS после текущих checks; T096/T097 производят staging/manual QA execution evidence и `qa/signoff-report.md`; BLOCKED останавливает code-review/merge. |
| XIII (Capacity) | PASS | одна implementation-ветка, WIP ≤ 2; Phase 0 не считается implementation WIP |
| XIV | N/A | Principle XIV is GTM-only; 0 клиентов не используется как capacity gate. Wave A закрывает security/privacy/money-контур до любого production pilot |
| XV | N/A | клиентских артефактов нет |

## Project Structure

### Documentation (this feature)

```text
specs/017-code-review/
├── spec.md                     # v1.11; F1–F5/R1–R9/N1–N6/A1–A7 remediation design, re-validation pending
├── business-plan-waiver.md     # VII-B.5, BP v2.8.0
├── requirements-audit.md       # run #9 REJECTED / run #10/#12 PASS historical; run #13 PENDING
├── plan.md                     # этот файл, v1.7
├── research.md                 # D1–D40 + backlog; решения v1.11
├── data-model.md               # v1.11: marker/attempt/generation/CAS, immutable aging anchors, restore branches, retention
├── contracts/remediation-contracts.md  # v1.11
├── quickstart.md
├── tasks.md                    # T001–T098, Phase 0–11
├── checklists/requirements.md
├── qa/preliminary-rtm.md
├── qa/{rtm-matrix,test-cases,uat-scenarios,regression-suite}.md  # target 389 TC / 50 AC / 34 Edge Cases / 13 critical technique sets; QA synchronized, execution pending
├── qa/signoff-report.md        # создаётся T096/T097; трёхпозиционный вердикт
├── evidence/                   # e2e, rollback, origin probes, restore drill
└── reviews/                    # code-copilot, qoder v1.9/v1.10 remediation lineage, analyze, external wave reviews; v1.11 checks pending
```

### Source Code — карта изменений

```text
Planning governance (T098; внешний владелец, не implementation)
└── specs/017-code-review/**     # run #13 PENDING + analyze v1.11 PENDING + qoder review v1.11 PENDING; после PASS — immutable commit snapshot/stage tags + recognized external PASS

Setup
├── pnpm-workspace.yaml                    # FR-1727a allowBuilds
├── package.json                           # FR-1727a packageManager + FR-1726 prepare
└── .githooks/pre-push                     # FR-1726

Foundational / Wave A — US1–US5, FR-1701..FR-1724
├── src/migrations/20261122_000002_memberships_schema.ts
│   # 8 tables; package_refund_markers; grant_ref_id; settlement_json;
│   # lease_token/refund_attempt_id; confirmation slot binding; order-refund enums
├── src/migrations/index.ts                # регистрация ПЕРЕД 000003
├── scripts/apply-nonlocking-ddl.ts        # concurrent rel indexes + NOT VALID FK validation, readiness gate
├── scripts/rotate-telegram-outbox-key.ts   # bounded old→next re-encrypt + verify + rotation evidence
├── scripts/sign-instance-devops-proof.ts    # trusted-ops signer for dedicated step-up proof secret
├── src/collections/CreditLedger.ts        # grantRef остаётся; DB grant_ref_id
├── src/lib/memberships/creditLedger.ts + src/jobs/expirySweep.ts
│   # все raw-SQL точки переведены на grant_ref_id; JSON grantId не меняется
├── src/collections/{SlotReservations,MembershipPlans,PlanVersions,ConsentRecords}.ts + src/plugins/index.ts (ordersCollectionOverride)
├── src/payload-types.ts
├── src/payload.config.ts                   # registered order-refund task + */15 refundAgingSweep
├── src/jobs/orderRefund.ts                 # durable post-commit worker, exact attempt/generation/key, expected-attempt CAS, write-quiescence gated retry
├── src/instrumentation.ts                  # fake gateway + CLIENT_IP_SOURCE guards
├── src/lib/kernel/{bookingFsm,locks}.ts
├── src/lib/booking/bookingService.ts       # CAS, refund lifecycle, restoreGeneration, savepoint
├── src/lib/booking/refundService.ts        # durable attempt admission/reject/retry
├── src/app/api/staff/refunds/[id]/route.ts # typed approve/reject/retry + changeRecordId server lookup
├── src/app/api/ops/refund-quiescence/**   # protected request/verify/status control-plane
├── src/lib/payments/{webhookHandlers,stripeGateway}.ts
├── src/lib/memberships/{settlement,bookingIntegration,packageFulfillment,planService}.ts
├── src/lib/ops/ownerAlerts.ts              # money + job alerts, UTC-aligned atomic throttle
├── src/jobs/refundAgingSweep.ts            # registered */15 sweep, 3 states, immutable anchors/high-water mark, keyset ≤500, alert-only
├── src/lib/telegram/{outbox,staffBot,staffCard,staffAuth,redaction}.ts
├── src/app/api/telegram/{staff,client}/webhook/route.ts
├── src/app/api/memberships/{purchase,me,checkout-confirm,buy}/route.ts
├── src/app/api/e2e/memberships/fulfill/route.ts   # отдельный защищённый POST
├── src/app/[locale]/memberships/{page.tsx,account/page.tsx} + src/i18n/*
├── src/lib/security/{clientIp,boundedMap,rateLimiter}.ts + src/lib/availability/slotCache.ts
│   # both-mode IP trust; expired-only timing-wheel; overflow → 429 / cache bypass, no live reset
├── src/lib/booking/{compositeService,intentService,trustCookie}.ts
├── src/app/api/{booking,availability}/route.ts
├── src/jobs/{expirySweep,holdSweep,gdprPurge,bookingEmail}.ts
├── src/lib/calendar/ics.ts + src/app/api/booking/[id]/{cancel,reschedule}/route.ts
├── src/lib/email/resendAdapter.ts + src/lib/waitlist/waitlistService.ts
├── scripts/push-schema.ts
└── tests/int/** + tests/e2e/memberships.e2e.spec.ts

Wave B — FR-1725, FR-1727(b–d), NFR-1701, NFR-1702 (cooldowns/combined burst)
├── src/lib/availability/{resolver,constants}.ts + src/collections/Products/index.ts
├── src/lib/telegram/clientBot.ts            # bounded cooldowns
├── src/plugins/index.ts                     # SITE_NAME
├── src/lib/email/templates.ts + src/jobs/bookingEmail.ts
├── src/collections/ConsentRecords.ts
└── tests/int/{availability-perf,hygiene}.int.spec.ts
```

**Structure Decision**: правки in-place. Новые файлы минимальны: `clientIp.ts`, `boundedMap.ts`, `ownerAlerts.ts`, `orderRefund.ts`, `refundAgingSweep.ts`, миграция, отдельный E2E POST и `scripts/push-schema.ts`. Versioned mode-specific origin-lock/proxy-overwrite конфигурация и внешние probes версионируются отдельно от исходников приложения. Упоминания прежнего DB-имени self-FK, `payment_events_full_refund_pi_uidx`, same-key refund retry и GET-based E2E fulfillment в справочных артефактах не являются каноном этой ревизии.

## Threat Modeling & Security Boundaries (STRIDE)

| Threat | Target / Asset | Attack Vector | Mitigation | Остаточный риск |
| :--- | :--- | :--- | :--- | :--- |
| **S**poofing | Rate-limit / email caps | Подделка IP-заголовков, смена регистра email, открытый origin | `CLIENT_IP_SOURCE`, fail-closed boot, `normalizeEmail`; versioned mode-specific config + внешний direct-origin probe для обоих режимов; proxy overwrite XFF/X-Real-IP и pass-through/append negative (T073) | Ошибка конфигурации после deploy блокируется probe; in-memory caps работают только при single-instance |
| **S**poofing | E2E package fulfillment | Публичный запрос выдаёт визиты произвольному клиенту | Отдельный POST; `E2E_GATEWAY=fake` + non-prod; test secret; `Origin`; короткоживущая capability/allowlist; клиент derives server-side (T045) | Утечка test secret требует ротации; production guard остаётся вторым рубежом |
| **T**ampering | Money / entitlements | Повтор/out-of-order webhook, refund без release/revoke, stale worker, late `succeeded` | `event.id` + business CAS; migration-only marker; durable attempt/generation + expected CAS; full refund → release+restore или all-lot revoke; savepoint `23P01`; `restoreGeneration` (T015–T028) | Неизвестный исход Stripe требует same-attempt reconciliation; новая generation только после terminal `failed`/`canceled` + terminal no-refund/no-pending evidence |
| **T**ampering | Telegram actions | Retry после claim, два worker, устаревшая карточка, cross-actor confirmation | Lease-token claim/finish/heartbeat CAS; retryable failure освобождает claim + 5xx; slot `fp8`; actor-scoped durable barrier + slot/version binding (T050–T054) | Timeout отправки может дать неизвестный исход; `dead` и fallback через `/admin` остаются операционной процедурой |
| **R**epudiation | Refund / ledger | «Рефанд не дошёл», повторный restore, скрытый dispute | Durable attempt/admission/outcome audit; per-attempt Stripe key; same-attempt reconcile для unknown/pending; audited new generation/attempt/job/key только после terminal-failure evidence; append-only ledger; deterministic refs; owner alerts с atomic UTC-hour throttle (T017, T022, T028, T057) | Компенсационные ручные записи требуют ticket и reviewer |
| **I**nformation Disclosure | PII / backups | Бессрочные PII, сырой `chatId`, invalid retention anchor, restore старого снапшота | GDPR PII-presence batches; audit `chatRef`; quarantine/24 h repair/7 d conservative purge; Restic retention+prune; post-restore Stripe refund/attempt reconciliation and barrier recovery, then isolated purge before traffic (T070, T077) | До prune старые snapshots временно содержат PII; legal hold требует отдельного документированного решения |
| **I**nformation Disclosure | Каталог / token routes | Старые цены, внутренние IDs, перебор booking id | Только current version активного плана; field-level RBAC; единый `404 BOOKING_LINK_INVALID` + rate limit | POST cancel/reschedule сохраняют различимые коды — принятый LOW residual |
| **D**enial of Service | Память / БД | Флуд ключей, скан истории, тяжёлый expiry sweep | Expired-only bounded maps O(1): full live map → rateLimiter 429 / slotCache bypass без reset живых окон; day-window GiST; keyset expiry + backlog metric; outbox attempt cap | In-memory state не переживает restart и не разделяется между инстансами; overflow является явным fail-closed/cache-bypass контрактом |
| **E**levation of Privilege | Package purchase | Устаревшая версия, CSRF/get mutation, чужой E2E fixture | Единственный публичный `POST` + `Origin` + current-version guard; `GET /buy` read-only; E2E capability allowlist | Ошибочная выдача capability ограничена non-prod сроком и allowlist |

## Database Migration Strategy (Expand/Contract)

- **Phase 1 (Expand)**: `20261122_000002_memberships_schema` перед `000003`: 9 новых enum, 8 таблиц (`membership_plans`, `plan_versions`, `plan_versions_rels`, `memberships`, `credit_ledger`, `consent_records`, `telegram_staff_confirmations`, `package_refund_markers`), FK, Payload-индексы, `UNIQUE(plan_id, version)`, `UNIQUE(provider,provider_ref)` marker table, `slot_reservations.settlement_json jsonb NULL`, `orders.refund_attempt_id varchar(36) NULL`, `telegram_outbox.lease_token uuid NULL`, confirmation `slot_fingerprint varchar NOT NULL` + `schedule_version integer NOT NULL`, 5 nullable колонок и `NOT VALID` FK в `payload_locked_documents_rels`; их индексы создаются отдельным non-transactional `scripts/apply-nonlocking-ddl.ts` через `CREATE INDEX CONCURRENTLY`, затем `VALIDATE CONSTRAINT`, с bounded lock/statement timeouts, invalid-index cleanup/resume и readiness gate; миграционные `ADD COLUMN`/`NOT VALID` FK также используют bounded `lock_timeout`/`statement_timeout` и безопасный rerun при lock timeout; additive `order-refund` в `enum_payload_jobs_task_slug` и `enum_payload_jobs_log_task_slug`.
  - `credit_ledger.grant_ref_id integer NULL REFERENCES credit_ledger(id)` — стабильное DB-имя; Payload relationship `grantRef` **не переименовывается**.
  - `package_refund_markers` — migration-only durable marker; `payment_events_full_refund_pi_uidx` не создаётся, `payment_events` не получает новой блокирующей DDL.
  - `order-refund` регистрируется в `jobsConfig.tasks`; migration/dev push обязаны совпадать по полным `pg_enum` label sets обоих job enums.
  - Все raw-SQL операции в `creditLedger.ts`, `expirySweep.ts`, settlement/refund путях используют `grant_ref_id`; `settlement_json.coveredByCredit[].lots[].grantId` остаётся прежним JSON-контрактом.
- **Phase 2 (Dual-Write & Backfill)**: **N/A** для данных: production/pilot нет, dev/QA БД пересоздаются. N/N-1 compatibility обеспечивается reviewed minimal backport и nullable-добавлениями, а не dual-write.
- **Phase 3 (Cutover)**: **N/A**: переименований колонок и data migration нет. Миграция применяется до candidate image; N-1 compatibility image продолжает работать с `grant_ref_id`, marker table, `refund_attempt_id`, retry generation и exact per-attempt job/key semantics.
- **Phase 4 (Contract)**: **N/A**: ни одной колонки не удаляется и не меняется destructively. Guarded `down()` — только empty scratch/test и никогда не production rollback.
- **Rollback Path**: production rollback — application-only на проверенный N-1 compatibility image (T070); schema остаётся expanded. `down()` запрещён.
- **Verification**: три отдельных fixture — empty-ledger fresh migrate, push-vs-migrate parity и aligned-ledger migration rerun. Исторические non-idempotent миграции не переписываются ради push schema. Parity сравнивает columns/types/nullability/defaults/indexes/constraints и полные label sets обоих job enums; negative fixture отличается ровно одним non-`order-refund` label. T013/T014/T046/T070 собирают evidence; T070 deploy/readiness entrypoint and parity fixtures MUST run the non-transactional Expand-completion script and fail on invalid/missing concurrent indexes or unvalidated FKs. T070 additionally runs one shared fixture matrix independently on N and compatibility image and compares normalized ledger/marker/attempt/generation/job/Stripe-effect plus Telegram barrier/outbox-lease outcomes, including same-`update_id` replay, cross-actor confirmation, reschedule invalidation, stale-token writes, both commit orders and retry generation/new key.

## GDPR: правовое основание и retention (FR-1723)

- Брони и заказы: Art. 5(1)(e), анонимизация по времени для всех статусов. Открытые денежные споры — 90 дней после atomic resolution event, hard cap 365 дней.
- Batch selection использует **PII-presence predicate**: обрабатываются только строки, где ещё есть обезличиваемые PII/`settlement_json.clientId`, плюс retention condition; лимит ≤ 500, идемпотентный повтор не сканирует уже очищенные строки как кандидатов.
- `cancelBookingByClientChat` перестаёт писать сырой `chatId`; `chatRef = "tg:" + base64url(HMAC-SHA256(PAYLOAD_SECRET, "telegram-chat:" + chatId)).slice(0, 22)`. T077 удаляет исторический raw `chatId` и переводит существующие ссылки на `chatRef`; `chatRef` удаляется при достижении связанной reservation/order того же retention deadline, а при отсутствии связи — через 90 дней после `audit_events.created_at`. Ротация `PAYLOAD_SECRET` разрывает связуемость, но не отменяет retention.
- `credit_ledger`: Art. 6(1)(b) + Art. 6(1)(c), РФ 402-ФЗ ст. 29; псевдонимная финансовая запись сохраняется, `settlement_json.clientId` очищается.
- Telegram `inbox_events` — admission valid только при `created_at > now−7d`, equality expired; physical purge позже. Outbox — канон 30 дней; `to_chat_id` только AES-256-GCM sealed ciphertext, `meta_json.toChatRef` keyed lookup для staff/redaction, `enqueueFromStored` без double-seal, dispatch decrypts в памяти, historical plaintext encrypt/purge, row physical delete в 30 дней; rotation script `TELEGRAM_OUTBOX_KEY`→`TELEGRAM_OUTBOX_KEY_NEXT` с all-producer shared/exclusive advisory lock, final locked sweep, resumable bounded re-encrypt+verify и corrupt-row nonzero/no-switch evidence до key switch; stable `TELEGRAM_OUTBOX_LOOKUP_KEY` и global `PAYLOAD_SECRET` не меняются.
- Null/invalid `end_time`, `updated_at`, `created_at` или `expires_at`: quarantine из normal reads, PII-free owner alert, repair deadline 24 h; unresolved после 7 d — conservative PII anonymize/delete с сохранением non-PII financial references. Bounded repeated sweeps сходятся без оператора (T077/T082).
- Backups: базовая Restic policy — **35 суток nightly snapshots**, `restic forget --keep-within 35d --prune`; долгосрочная финансовая обязанность исполняется в БД, не бесконечными PII-snapshots. После restore до открытия трафика запускается `gdprPurge` с актуальным `now` и проверяется отсутствие PII сверх retention.

## Observability & Operational Readiness

### Telemetry (структурные логи, без ПДн)

- Старт: `client_ip.mode`, `gateway.mode`; boot guards закрыты.
- Webhooks: `webhook.processed`, `webhook.deduped`, `webhook.ignored_order_state`, `webhook.cas_retry`, `webhook.refund_applied`.
- Refunds: `refund.attempt_admitted` (`attemptId`, `retryGeneration`, `previousAttemptId`, key), `refund.retry_requested`, `refund.failed`, `refund.resolved`, `refund.stale_worker_noop`; package revoke — счётчики lots/units без клиентских PII.
- Ledger: `ledger.op`, `settlement.restore_generation`, `ledger.restore_branch`; expiry — `expiry_sweep.backlog`, `expiry_sweep.last_success`.
- Telegram: `outbox.lease_conflict`, `outbox.unknown_send`, `outbox.dead`, `telegram.claim_released`, `telegram.confirmation_invalidated`.
- Ops: `ops.alert.<type>` (`sent`/`throttled`/`failed`/`unknown`), `refund_aging.pages/candidates/alerted/throttled/failed`, `bounded_map.evicted_expired/overflow`, `job.failed`, `gdpr.batch`, `retention.anchor_quarantined`.
- SLI: 0 `outbox.dead` после деплоя; backlog expiry не растёт; число money alerts; `refund-stuck` backlog/age; 0 live-window resets; 0 stale-worker writes.
- Correlation: structured logs используют `requestId`, `eventId`, `attemptId`, `orderId`, `reservationId`; PII/secret значения не логируются.
- **OpenTelemetry traces: N/A для 017.** В репозитории нет OTel dependency/infrastructure, а NFR-1705 запрещает новые runtime-зависимости. Single-process modular monolith остаётся на structured logs + correlation IDs; полноценный tracing требует отдельной спеки.

### Rollback Strategy

- **Rollback triggers**: Kill Criterion; QA signoff BLOCKED; webhook 5xx > 1 % за 15 мин; новый `outbox.dead`; расхождение баланса и lots; refund lifecycle расходится со Stripe.
- **R1 procedure**: (1) деактивировать планы; (2) откатить docker image на проверенный **N-1 compatibility image** из T070: pre-Wave-A baseline + reviewed minimal parity backport `grant_id → grant_ref_id`, production fake-gateway guard, fail-closed `CLIENT_IP_SOURCE`, canonical PI normalization, `pkg:<pi>`, `package_refund_markers` check/write, marker-aware fulfillment/refund/no-op, all-lot revoke, revoked restore+immediate expire, nullable `orders.refund_attempt_id`, retry generation и registered `order-refund` с exact `{attemptId,retryGeneration,previousAttemptId,origin,orderId,pi,idempotencyKey:'refund-<orderId>:<attemptId>'}` input/key, durable actor-scoped `telegram_staff_confirmations` with distinct-`update_id` enforcement, and `telegram_outbox.lease_token` claim/heartbeat/finish CAS with unknown-attempt bookkeeping; unchanged pre-017 image is not eligible, and missing Telegram security parity keeps Telegram/provider workers disabled and blocks rollback; (3) выполнить negative production boot checks, schema/guard/availability, shared N/N-1 normalized parity и package/refund/job replay smoke против данных N; (4) `down()` запрещён. T070 фиксирует backport commit, image digest, parity output и rehearses N → compatibility-image rollback before Wave A.
- **Data recovery**: Restic S3, RPO ≤ 24 ч / RTO ≤ 4 ч. Before reopening after any restore, reconcile Stripe refund outcomes newer than the checkpoint and every restored non-terminal refund case (`refund_requested`, `refund_failed`, `paid_requires_resolution`), включая jobs/attempts, потерянные со snapshot. Apply settled refund/order/entitlement effects idempotently. Queued/running/crashed и unknown/pending/`requires_action`/transport-unknown cases resume only their exact durable attempt/job/`refund-<orderId>:<attemptId>` key. Из `refund_failed` новая generation допускается только после authoritative terminal `failed`/`canceled` + полностью пагинированного terminal no-refund/no-pending evidence + authorized provider write-quiescence change-record через CAS old attempt/new attempt/admission/job/key; old history immutable. Unknown/ambiguous outcomes retain the attempt barrier, forbid reject/another create and keep traffic/workers closed. Then run isolated GDPR purge. Ledger append-only; approved manual financial correction uses compensating entries with `source_ref = manual:<ticket>`.

### Runbooks (ORR)

| ID | Ситуация | Действия |
| :--- | :--- | :--- |
| R1 | Откат волны | Деактивировать планы → проверенный N-1 compatibility image (SQL + security + marker/attempt/generation/job parity) → negative boot checks, schema/guard/availability, shared N/N-1 normalized parity и package/refund replay smoke. `down()` запрещён. |
| R2 | `outbox-dead` / unknown sends | Проверить `lastError`, токен/права бота; lease 30 s, heartbeat 10 s, alert после 3 unknown, automatic dispatch stops at 5. Unknown никогда не помечается `sent`; stale token не пишет. Устаревшие `dead`-карточки не переотправлять; staff работает через `/admin`. |
| R3 | Массовые `429` / prod не стартует / edge probe failed | Сверить `CLIENT_IP_SOURCE` с versioned mode-specific config/runbook. Оба режима требуют passing external direct-origin probe: origin недоступен напрямую и доступен только через выбранный trusted edge. `proxy` дополнительно перезаписывает XFF/X-Real-IP; pass-through/append — блокирующий negative. Неуспех блокирует go/no-go. |
| R4 | `refund_failed` | Сначала Stripe reconciliation по canonical PI + current attempt key/metadata: полностью пагинированный refund list, metadata match и свежий `reconciledAt`. Завершённый refund применить идемпотентно. Новый generation/attempt/job/`refund-<orderId>:<newAttemptId>` допускается только после authoritative terminal `failed`/`canceled` + terminal no-refund/no-pending evidence + OWNER+`INSTANCE_DEVOPS_USER_IDS`+`scripts/sign-instance-devops-proof.ts` с dedicated `INSTANCE_DEVOPS_PROOF_SECRET`/`_NEXT`, distinct requester/verifier, account-scoped single-writer grant (TTL ≤24 h/15-min revalidation) обязателен для всех initial creates; protected ops request/verify/status endpoints → staff `changeRecordId` → server-loaded durable authorized provider write-quiescence change-record (issuer/key-id, provider/account+order/PI scope, control type, actor, provider audit evidence, TTL ≤5 min), revalidated post-commit/pre-create; production требует provider-verified exclusion всех Dashboard/other-key writers: CAS old attempt, `retryGeneration+1`, новое admission; second `approve` не нужен, old history immutable. Без quiescence retry manual-only. Pending/`requires_action`/unknown/transport-unknown/cached/partial/Dashboard/unavailable/aged-key uncertainty реконсилирует тот же attempt/job/key и сохраняет barrier. |
| R5 | `paid_requires_resolution` | Сверить canonical PaymentIntent/refund. Завершённый refund применить идемпотентно; подтверждённая оплата с fully paginated terminal no-refund/no-pending evidence и свежим authorized provider write-quiescence change-record позволяет staff `approve` создать один durable initial attempt (`retryGeneration=0`)/job/key. `reject` и slot replacement запрещены. Через 24 h — зарегистрированный 15-minute money-resolution aging sweep использует immutable `order.paid_requires_resolution.entered` audit anchor (legacy fallback `orders.created_at`) и отправляет email-эскалацию всем OWNER и Instance DevOps без изменения заказа/ручной правки БД. |
| R6 | Restore drill | Restic restore в scratch → traffic/business workers закрыты; сверить Stripe refund outcomes после checkpoint и все restored non-terminal cases, включая jobs/attempts → settled effects применить идемпотентно; queued/running/crashed и unknown/pending/`requires_action`/transport-unknown восстанавливаются только с exact attempt/job/key; новая generation из `refund_failed` требует terminal `failed`/`canceled` + fully paginated terminal no-refund/no-pending evidence + свежего authorized provider write-quiescence change-record; ambiguous сохраняет barrier, запрещает reject/another create и удерживает сервис закрытым → изолированный `gdprPurge` → migrate no-op/counts/invariants/retention-prune → RPO/RTO evidence. |
| R7 | Invalid retention anchor | Quarantine строки из normal reads → PII-free owner alert → repair deadline 24 h → если unresolved после 7 d, conservative anonymize/delete PII с сохранением non-PII financial refs; bounded repeated sweeps до сходимости. |
| R8 | Stuck `refund_requested` / `refund_failed` / `paid_requires_resolution` | Зарегистрированный `runRefundAgingSweep` выполняется каждые **15 мин** (`*/15 * * * *`) с одним captured UTC `now` и immutable high-water mark, keyset `(agingAnchorAt,orderId)`, pages ≤500 до исчерпания и inclusive threshold `now >= agingAnchorAt + 24h`. Anchors: current `refund.attempt.admitted.created_at`; иначе immutable `audit_events` state-entry (`order.refund_requested.entered`, `order.refund_failed.entered`, `order.paid_requires_resolution.entered`); для `refund_failed` приоритет имеет latest current-attempt terminal `refund.outcome.failed`/`canceled.created_at`. `orders.updated_at` запрещён; missing legacy anchor использует immutable `orders.created_at`, alert `refund-aging-anchor-invalid` и backfill без reset возраста. Age, а не job status/presence, обнаруживает crashed/exhausted/lost job и pre-job dispute. `refund-stuck` идёт OWNER + configured Instance DevOps per order/UTC hour через `ops_alert:refund-stuck`; money/order/`refund_attempt_id`/attempt/job/key не меняются, Stripe create запрещён; далее ручной reconcile по R4. **Resend-outage residual (zcode Z3)**: alerts идут только email по канону FR-1728 «never via Telegram»; при длительном outage компенсации — structured `ops.alert.*` логи, ручной sweep по R8 и SLI-набор. |

## Delivery Waves

| Волна | Содержимое | Go/no-go |
| :--- | :--- | :--- |
| **Phase 0 / Governance** | Требования: requirements-audit run **#13 PENDING**, analyze **v1.11 PENDING**, qoder review **v1.11 PENDING**; run #9 REJECTED, analyze v1.7 CRITICAL и более ранние working-tree PASS — historical/superseded. Внешний владелец сначала получает текущие PASS, затем T098 привязывает audit/analyze/planning и recognized external review evidence к immutable SHA, создаёт planning commit/stage tags и фиксирует ≥ 2 recognized external PASS на том же SHA. T098 не заменяет audit/analyze/review и не выполняет QA reconciliation. QA target — 389 TC / 50 AC / 34 Edge Cases / 13 critical technique sets; task graph — 98 tasks / 78 edges; execution остаётся T096/T097, rollback evidence — T070. | Блокирует `/speckit.implement`; git не выполняется в текущей сессии |
| **Setup** | FR-1727(a), pre-push/scratch infrastructure FR-1726 | `pnpm validate`, `pnpm lint`, `pnpm test:int`; hook активен |
| **Wave A** | **US1–US5, FR-1701..FR-1724**; Setup/quality gates, FR-1728; NFR-1702 Wave A part, NFR-1703..NFR-1707 | Все AC US1–US5 + Kill Criteria; e2e; N-1 rollback; origin probe; 13 critical DT+ST+EC+UAT; T096 `APPROVED` / `APPROVED WITH RISKS`; затем T069 independent code-review |
| **Wave B** | **Только FR-1725, FR-1727(b–d), NFR-1701 и NFR-1702 (cooldowns/combined burst)**; общие regression/review gates | T094 e2e до signoff; T097 Wave B UAT-007 + полный int regression + `APPROVED` / `APPROVED WITH RISKS`; затем T093 independent code-review; T095 финальная документация |

GDPR-код, технические тесты FR-1723 и бизнес-UAT-005 находятся в Wave A (T077/T082/T096). Wave B не откладывает privacy-приёмку до после пилота.

## Risk Focus

Critical (Risk ≥ 20): **FR-1701, FR-1702, FR-1703, FR-1704, FR-1707, FR-1708, FR-1709, FR-1711, FR-1713, FR-1717, FR-1718, FR-1723, NFR-1703**. Для каждого обязательны Decision Table + State Transition + Exploratory Charter + UAT; RTM technique links необходимы до analyze PASS; execution evidence требуется позже на T096/T097 и не является предусловием analyze.

| Requirement | Фокус | Задачи | Exploratory Charter |
| :--- | :--- | :--- | :--- |
| FR-1701 | Fresh migrate, 8 tables, guarded down, no `payment_events` DDL | T006, T007, T013, T014 | существующий critical charter |
| FR-1702 | Read-only settlement snapshot и parity | T005, T013, T032 | существующий critical charter |
| FR-1703 | `grantRef`/`grant_ref_id`, raw SQL, N-1 compatibility | T004, T006, T070 | существующий critical charter |
| FR-1704 | Refund lifecycle, marker, release/revoke, stale CAS | T015–T026 | существующий critical charter |
| FR-1707 | `admittedAt < start_time`, единый SAVEPOINT, реальный `23P01` | T018, T019, T047 | **EC-09** |
| FR-1708 | Durable initial attempt `retryGeneration=0`/per-attempt key; finality; unknown/pending same-attempt reconciliation; terminal-failure retry → new attempt/generation/job/key; old immutable | T012, T022, T026, T051, T059, T070 | **EC-10** |
| FR-1709 | FIFO membership attribution, restore generation, три restore branch | T027–T033, T046, T047 | существующий critical charter |
| FR-1711 | Credit-covered FSM, zero PaymentIntent | T011, T034–T036 | существующий critical charter |
| FR-1713 | Membership API/RBAC/current-version contracts | T039–T042, T048 | существующий critical charter |
| FR-1717 | Outbox 30/10/3/5, token CAS, unknown semantics | T050, T058 | существующий critical charter |
| FR-1718 | Transactional Telegram claim, 7-day admission, client cutoff/job | T051, T059 | **EC-11** |
| FR-1723 | Dispute retention, invalid anchors, PII purge | T077, T082 | **EC-12** |
| NFR-1703 | N-1 image, shared dual-run normalized parity incl. generation/new key, restore/replay, post-restore reconciliation | T070, T096 | **EC-13** |

Дополнительный фокус из audit/analyze:

| Область | Обязательное доказательство | Задачи |
| :--- | :--- | :--- |
| N/N-1 schema и behavior | Стабильный `grant_ref_id`; 8 таблиц; migration-only marker; full enum-label parity; immutable image; одна shared fixture matrix независимо на N и compatibility image; normalized ledger/marker/attempt/generation/job/Stripe-effect parity, оба commit orders, retry `0→1`/new key; отдельный N-created replay | T004, T006, T013, T014, T046, T070 |
| Package/refund lifecycle | Durable marker by PI (including pre-fulfillment); future `RELEASED` no-double-effect; later fulfillment blocked; all-lot revoke; partial refund no marker | T016, T017, T020, T025, T028, T047 |
| PostgreSQL/refund recovery | Реальный `23P01` через единый savepoint; durable restore generation; durable initial attempt/generation/per-attempt key + expected CAS; unknown/pending same-attempt reconciliation; terminal-failure retry с новым attempt/generation/job/key и immutable old history | T018, T019, T022, T026, T047, T059, T070 |
| Refund aging operations | Зарегистрированный `*/15` sweep; 24 h inclusive BVA; normative admission/state-entry/terminal-failure anchors; keyset ≤500; crashed/exhausted/lost-job detection; repeat/hour idempotency; OWNER + Instance DevOps; no mutation/provider create | T057, T061 |
| Telegram reliability | 30 s lease/10 s heartbeat/3 unknown/5 cap; transactional durable actor+slot/version confirmation; 7-day admission; commit rollback/retry; exact client refund admission input | T050, T051, T053–T059 |
| Public catalog / E2E seam | Current active version only на list/direct ID; защищённый отдельный POST | T038, T045, T048, T049 |
| Privacy / DR | PII-presence batches; audit `chatRef`; invalid-anchor quarantine/repair/purge; backup retention; post-restore Stripe refund/attempt reconciliation + exact-attempt/generation barrier recovery + purge before traffic | T070, T077, T082, T096 |
| Trusted edge | Оба режима: versioned mode-specific config/runbook + внешний direct-origin probe; proxy overwrite XFF/X-Real-IP и pass-through/append negative; failing evidence blocks deploy | T063, T066, T073 |
| Bounded maps | Hierarchical timing-wheel с non-empty bitmasks/cursor jump; mixed/sparse-TTL и long-idle BVA; full live map overflow без mutation/reset; rateLimiter 429, slotCache bypass/recompute | T010, T064, T066, T086 |
| Expiry scale | Keyset pagination под одним `now`; backlog metric; >500 lots regression | T030, T046 |

## Complexity Tracking

До закрытия governance evidence таблица фиксирует **pending gates**, а не утверждение об отсутствии нарушений.

| Pending gate | Почему нужен | Более простое решение отклонено |
| :--- | :--- | :--- |
| VI / VII / IX / T098 | Без immutable planning snapshot, stage tags и SHA-bound recognized external reviews implement не имеет законного gate; requirements-audit run #13, analyze v1.11 и qoder review v1.11 должны сначала получить PASS | Ревью незакоммиченных файлов, исторические PASS или T098 без текущих checks не дают доказуемого результата для v1.11 |
| XII / T096, T097 | 13 critical technique sets, QA target 389 TC / 50 AC / 34 Edge Cases, ручной UAT и трёхпозиционный signoff обязательны до code-review/merge | Inventory target без execution evidence и code-review до signoff не удовлетворяют QA contour |
| X / T070 | Первый production rollback требует реального N-1 image с marker/attempt/generation/job/Telegram-security awareness, shared dual-run normalized parity и rehearsal | «Остановить инстанс», unchanged pre-017 image или односторонний N-created replay не обеспечивают money/security/behavior parity и RTO |

## Backlog (вне скоупа 017)

- **BL-1701** — подтверждение мастером денежной предоплаты OUT_CALL и рефанд при отказе.
- **BL-1702** — поздняя оплата после клиентской отмены → авто-рефанд вместо возврата брони.
- **BL-1703** — обновить базовый JSON-снапшот миграций Payload, после чего снова разрешить `migrate:create`.
