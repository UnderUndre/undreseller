# Contracts: 017-code-review

**Revision**: v1.12 · **Date**: 2026-11-27 · **Revised**: 2026-11-28 (R1–R9 and N1–N6/A1–A7 remediation) · **Requirements-audit**: run #13 **PENDING** · **Analyze**: v1.12 **PENDING** · **Qoder review**: v1.12 **PENDING** · **Implement**: **blocked** until T098 binds current PASS evidence to an immutable SHA, creates stage tags and records ≥ 2 recognized external PASS reviews; UAT/execution T096/T097 and rollback evidence T070 remain pending  
> **v1.12 supersession (2026-11-28, R1–R9 and N1–N6/A1–A7)**: contracts now require non-locking Expand completion, a new attemptId/key per admitted retry only with fully paginated absence + write quiescence, a 15-minute/24 h immutable money-resolution aging sweep, expired-only `setBounded`, both-mode IP probes and money+Telegram-security N/N-1 parity. Counts: **35 requirements (28 FR + 7 NFR) / 50 AC / 34 Edge Cases / 389 TC / 98 tasks / 78 edges**. Prior PASS fingerprints are superseded; QA/plan/tasks are synchronized, and run #13 (zcode-method) PASS / analyze v1.12 PASS (zcode); qoder v1.11 PENDING.
**Канон**: spec v1.12 / plan v1.7 / tasks T001–T098 (98 tasks; task graph 78 edges); QA target — 389 TC, 50 AC, 34 Edge Cases, 13 critical technique sets.
Все изменения формы HTTP-ответов фиксируются в `tests/int/error-shapes.int.spec.ts` до merge (Via Negativa: NO Silent Contract Breaks). Валидация — типизированные guard-функции (research D19: без zod, NFR-1705).

## 1. HTTP: memberships

### `POST /api/memberships/purchase` — единственный вход покупки пакета (FR-1713)

- **Auth**: обязательна (Payload-сессия), иначе `401 UNAUTHENTICATED`.
- **CSRF**: заголовок `Origin` должен совпадать с origin сайта, иначе `403 ORIGIN_FORBIDDEN`; ОТСУТСТВУЮЩИЙ `Origin` также даёт `403 ORIGIN_FORBIDDEN` (browser-only контракт; server-to-server вызывающий обязан прислать Origin) *(новый код; zcode Z5, TC-017-388)*.
- **Rate limit**: ключ `membership-purchase:<ip>` + `membership-purchase:<userId>`, при превышении `429 RATE_LIMITED` + `Retry-After`.
- **Request**: `{ "planVersionId": number }` (имя поля 016 сохраняется; `?versionId=` — только параметр URL страницы).
- **Логика**: `findByID(plan-versions)`: Payload `NotFound` → `404 PLAN_VERSION_NOT_FOUND` *(новый)*, любая другая ошибка → `500 INTERNAL`; `plan.currentVersion` нормализуется (объект или число); `currentVersion !== planVersionId` → `409 PLAN_VERSION_SUPERSEDED`; неактивный план → `409 PLAN_INACTIVE` (существующий).
- **201**: `{ "checkoutUrl": string }`.

### `GET /api/memberships/buy` (FR-1713)

- Ничего не создаёт в Stripe. Ответ `302` на `/{locale}/memberships?versionId=<id>` (id — положительный integer, иначе без параметра; локаль из `NEXT_LOCALE` / `Accept-Language` с fallback `ru`).

### `GET /api/memberships/me` (FR-1713)

- `memberships[].planTitle` — заголовок плана, не пустая строка (populate `depth: 2` или резолв по id).

### `POST /api/memberships/checkout-confirm` — **только заказы магазина** (016 FR-1608, FR-1713)

- `orderId` + `accessToken` (сравнение `timingSafeEqual`, неверный → `404 ORDER_NOT_FOUND`); rate limit `checkout-confirm:<ip>`.
- Заказ с любой строкой в `slot_reservations` (`order_id`) → `422 NOT_A_CREDIT_ORDER`: брони подтверждает FSM, а не этот маршрут.
- `amount === 0 && Array.isArray(settlement.coveredByCredit) && coveredByCredit.length > 0`, иначе `422 NOT_A_CREDIT_ORDER`.
- `UPDATE orders SET status = 'completed' WHERE id = $1 AND status = 'processing'`: 0 строк → `200 { status: <текущий> }`, идемпотентно.

### Страницы `/[locale]/memberships`, `/[locale]/memberships/account` (FR-1716, research D17)

- `?versionId=<id>` подсвечивает план; покупка только по клику (`POST /purchase`); для устаревшей версии показывается актуальная версия того же плана.
- Гость: `/login?redirect=<getSafeRedirect('/{locale}/memberships?versionId=<id>')>`.
- Пустые состояния: «нет активных планов», «у вас нет членств»; состояние «покупка не удалась» (`?purchase=failed`). Всё в `ru.json` / `en.json`.
- **Только E2E**: GET-страницы ничего не мутируют; query `e2eCheckout` удалён. Fulfillment вынесен в отдельный `POST /api/e2e/memberships/fulfill`, доступный только при `E2E_GATEWAY=fake && NODE_ENV !== 'production'`.

### `POST /api/e2e/memberships/fulfill` — защищённый test-only seam (FR-1726 b, F14)

- Заголовок `X-E2E-Runtime-Secret` должен timing-safe совпасть с `E2E_RUNTIME_SECRET`; `Origin` — точный site origin; иначе `403 E2E_FORBIDDEN`.
- Тело: `{ fixtureId, capability }`; `clientId`, `planVersionId` и canonical PI резолвятся server-side из versioned fixture allowlist, а не принимаются из произвольного тела. Capability — подпись HMAC на существующем Node crypto, привязанная к runtime secret, fixture allowlist, derived client/plan/PI и короткому expiry.
- Fixture обязан быть в versioned allowlist; неизвестный fixture → `403 E2E_FIXTURE_FORBIDDEN`, неверная/просроченная подпись → `403 E2E_CAPABILITY_INVALID`.
- Только канонический PI передаётся в `fulfillPackagePurchase`; `201 { status: 'fulfilled' | 'duplicate' }`. В production route отсутствует/запрещён, а `E2E_GATEWAY=fake` дополнительно роняет boot (FR-1706).

### Публичные collection reads: `MembershipPlans` / `PlanVersions` (FR-1714, F11)

- Anonymous/public list и direct-by-ID `PlanVersions.read`: только `version.id === plan.currentVersion` и active parent plan; superseded/draft версии эквивалентны `404`/отсутствуют в list.
- Admin bypass явный; `performerId` и `stripePriceId` не отдаются non-admin caller.

## 2. HTTP: booking / availability

### `GET /api/booking/[id]/cancel`, `GET /api/booking/[id]/reschedule` (FR-1724)

- Rate limit `booking-link:<ip>` → `429 RATE_LIMITED`.
- Неизвестный `id` **и** неверный или чужой токен → одинаковый `404 { "error": "BOOKING_LINK_INVALID" }` *(новый; заменяет `404 BOOKING_NOT_FOUND` / `403 INVALID_TOKEN` на этих GET)*.
- Сначала проверяется токен, затем статус брони; только валидный токен при неактивной брони получает прежние ответы.
- POST-варианты (`cancelBooking`, `rescheduleBooking`) сохраняют свои коды: они защищены секретом токена и rate limit. Остаточный риск принят в plan (STRIDE).

### `GET /api/availability` (FR-1722, FR-1725)

- `date` проверяется на календарную корректность (`2026-02-31` → `400 { "error": "INVALID_DATE" }` *(новый)*).
- `items[]` содержит 1–6 позиций (`MAX_ITEMS = 6`): пустой список → `422 COMPOSITE_INVALID`, больше 6 → `422 COMPOSITE_TOO_LONG`; каждая позиция существует, `bookable === true`, не soft-deleted, иначе `422 COMPOSITE_INVALID`; в `resolveAvailability` передаётся `derived.composite.primaryItemId`.
- Ключ кэша строится **после** валидации.

### `POST /api/booking` (FR-1721, FR-1722)

- `items[]` содержит 1–6 позиций (`MAX_ITEMS = 6`): пустой список → `422 COMPOSITE_INVALID`, больше 6 → `422 COMPOSITE_TOO_LONG`; каждая позиция существует, `bookable === true`, не soft-deleted, иначе `422 COMPOSITE_INVALID`.
- `customerEmail` нормализуется (`trim().toLowerCase()`) до rate-limit, ключей идемпотентности, сравнения с trust-cookie и lock интента.
- Невалидный `start` на пути с trust-cookie → `422 VALIDATION_FAILED` (не `500`).
- Повтор с тем же серверным ключом идемпотентности (включая гонку `23505`) → `201` с существующей бронью: реальные `paymentMode`, `paymentIntentId`, `clientSecret` (`retrieveClientSecret`), `items`, `totalDurationMin`.

## 3. Вебхуки

### Stripe — `/api/payments/stripe/webhooks` (FR-1704, FR-1705, FR-1707, FR-1708)

- Ключ дедупа gateway-события: `inbox_events(provider='STRIPE', provider_ref=event.id)`; canonical package fulfillment key — `pkg:<pi_id>`. Claim в транзакции обработки, при rollback событие снова доступно для ретрая. Refund marker keyed by PI, не по Stripe event ID.
- `payment_intent` нормализуется из string id или expanded object. Платный пакет без PI → retryable outcome + owner alert, без membership/grant; `pkg:<session_id>` запрещён.
- Full refund iff `Number.isSafeInteger(chargeAmountMinor) && Number.isSafeInteger(amountRefundedMinor) && chargeAmountMinor > 0 && 0 ≤ amountRefundedMinor ≤ chargeAmountMinor && amountRefundedMinor === chargeAmountMinor`. Missing/non-finite/fractional/unsafe/out-of-range input → retryable `amount-mismatch` + alert, never full. Valid partial (`0 ≤ refunded < charge`) → committed ACK `200` plus alert only, no marker, revoke, release or retry; `refunded = 0` is valid partial/non-full.
- Under shared `package_entitlement:<pi>` lock, persist one PII-free migration-only `package_refund_markers` row (`provider='STRIPE'`, `provider_ref=<canonical PI>`, default `event_type='purchase.fully_refunded'`, `status='REVOKED'`) through `INSERT ... ON CONFLICT DO NOTHING` before package lookup/mutation or unmatched-event return, including when no grant exists. `UNIQUE(provider,provider_ref)` защищает канонический PI; lookup фильтрует полный `(provider,provider_ref,event_type,status)` tuple. `payment_events_full_refund_pi_uidx` не создаётся, новая blocking DDL над `payment_events` запрещена; `payment_events` остаётся ordinary event/attempt audit ledger. Fulfillment checks the marker under the same lock and returns terminal no-op + owner alert. Settlement snapshots retain each lot's factual `membershipId`; restore resolves its canonical PI via the membership's grant row (`source_ref = order:<pi>`), acquires sorted package-entitlement locks before the client lock, then checks the marker. A later restore from that package emits an isolated standalone restore lot with the revoked `membershipId` plus immediate expire in the same trx.
- **Матрица** «событие × `orders.status`» — [data-model.md §5.2](../data-model.md#52-заказ-под-вебхуками-stripe-fr-1704-fr-1707-fr-1708).
- Late reconfirm допустим только при server UTC `admittedAt < start_time`; `admittedAt` захватывается один раз до trx и сохраняется в `payment_events`, equality/after-start → `paid_requires_resolution`. Late re-consume/allocation/`restoreGeneration` increment/snapshot rewrite/reservation UPDATE находятся в одном SAVEPOINT; `23P01` → ROLLBACK TO SAVEPOINT, затем `paid_requires_resolution` + immutable `order.paid_requires_resolution.entered` audit/inbox в живой транзакции.
- Полный refund берёт `refund_resolve_<orderId>`. Future active booking: атомарно `refunded` + release + `RELEASED` + `hold_expires_at = NULL` + restore. Future уже `RELEASED`: `refunded` + `order.money_dispute_resolved`, без второго release/restore; поздний succeeded worker/webhook — no-op. Past service: история без изменений + owner alert. Package: grant `order:<pi>` → membership `canceled`; **все** лоты revoked membership с `remaining > 0` — grant и standalone restore — получают `expire(refund:<pi>:lot:<lotRowId>)`; pre-fulfillment refund is durable and blocks later grant; post-revoke restore is standalone restore+immediate expire, net zero; replay no-op + owner alert. Partial refund — acknowledged 200 and alert-only, without revocation marker or entitlement/order mutation.
- **ACK**: `200` — committed handling (including successfully recorded `paid_requires_resolution` after `23P01`), duplicate, harmless no-op, or valid partial-refund alert; `5xx` (throw) — failed savepoint recovery/resolution persistence, invalid/missing refund amounts, `40P01` (NFR-1707), or infrastructure failure. Stripe retry is expected only for retryable failures.

### `POST /api/staff/refunds/[id]` — staff resolution (FR-1708, F8)

type StaffRefundRequest =
  | { action: 'approve'; reason: string; changeRecordId?: string }
  | { action: 'reject'; reason: string }
  | { action: 'retry'; reason: string; changeRecordId: string }
// approve from paid_requires_resolution and retry require changeRecordId; server loads the durable audit record and provider state. Client-supplied proof objects are not accepted.
// Missing/stale/forged/wrong-scope/unverifiable record -> 409 REFUND_QUIESCENCE_REQUIRED, no state/job/provider mutation.
interface RefundAdmissionAccepted {
  status: 'refund_requested'
  attemptId: string
  retryGeneration: number
  previousAttemptId: string | null
  idempotencyKey: `refund-${number}:${string}`
}
// retry and refund-admitting approve -> 202 RefundAdmissionAccepted after durable commit; reject -> 200 {status:'refund_rejected'}; terminal no-op -> 200 {status:'ALREADY_RESOLVED'}.

- Auth/role — существующий staff guard; body action ∈ `{ approve, reject, retry }`.
- `approve`/`reject`/`retry` сериализованы `refund_resolve_<orderId>`. Initial approve from `refund_requested` сначала загружает свежий account-scoped provider write-quiescence grant (TTL ≤24 h, 15-min revalidation) и полностью пагинирует canonical PI/charge refunds; external/parallel refund, pending, incomplete/ambiguous lookup или отсутствующий grant → `REFUND_QUIESCENCE_REQUIRED`, 0 create. Только после no-effective-refund/no-pending oracle создаёт UUID `attemptId`, `retryGeneration=0`, `previousAttemptId=null` и key `refund-<orderId>:<attemptId>`, CAS `WHERE status='refund_requested' AND refund_attempt_id IS NULL`, пишет append-only `payment_events(provider='STRIPE',provider_ref=<attemptId>,event_type='refund.attempt.admitted',status='ADMITTED',payload_json={retryGeneration,previousAttemptId,idempotencyKey})` и enqueue registered `order-refund` `{attemptId,retryGeneration:0,previousAttemptId:null,origin:'staff',orderId,pi,idempotencyKey:'refund-<orderId>:<attemptId>'}` в одной trx до любого Stripe network I/O. From `paid_requires_resolution`, approve сначала реконсилирует PI/refund: completed full refund → идемпотентные FR-1704 effects без create; иначе только confirmed payment + fully paginated authoritative terminal no-refund/no-pending evidence + fresh authorized provider write-quiescence change-record разрешают CAS `paid_requires_resolution + refund_attempt_id IS NULL → refund_requested + refund_attempt_id=<attemptId>`, initial generation/key, immutable `order.refund_requested.entered`, admission event, один job и audit `order.refund_resolution_requested`. `changeRecordId` загружается сервером из durable `audit_events(action='refund.write_quiescence.granted')`; provider state/audit перепроверяется post-commit/pre-create. Pending/ambiguous/unavailable/cached-error/partial/Dashboard uncertainty сохраняет dispute без create; `reject` запрещён. Один order имеет один текущий attempt/job; worker timeout ≤10 s.
- Worker после commit берёт `refund_resolve_<orderId>` для admission/re-read, отпускает lock на network I/O; finalization открывает новую trx, приобретает все требуемые preceding locks в NFR-1707 порядке и refund lock последним, затем re-reads `status='refund_requested' AND refund_attempt_id=<attemptId>`. Перед initial create он проверяет активный account-scoped grant и fresh fully paginated no-effective-refund/no-pending oracle; missing/stale/external/ambiguous → barrier + alert/manual, 0 create. Он использует только persisted key этого attempt `refund-<orderId>:<attemptId>`. Final CAS использует тот же exact predicate; 0 строк — no-write/no-provider-call no-op. Full-refund webhook делит тот же lock, поэтому stale worker не перезаписывает `refunded`/`refund_failed` и не повторяет release/restore.
- Finality: accepted statuses exactly `succeeded | pending | requires_action | failed | canceled`; missing/unrecognized — unknown. Только identity-matched `succeeded` + safe-integer `refund.amount === charge.amount > 0` + equal normalized currency — terminal success. `pending`/`requires_action` — nonterminal barrier; `failed`/`canceled` — provider-terminal failure, leading to nonterminal order state `refund_failed`; timeout/unavailable/cached error without fresh evidence/transport-unknown — unknown barrier. HTTP success/create ACK alone не является settlement.
- `retry` допустим только из nonterminal `refund_failed` с current `refund_attempt_id=<oldAttemptId>`; body `changeRecordId` сервер загружает из durable audit record и валидирует provider state. После authoritative terminal `failed`/`canceled`, полностью пагинированного terminal no-refund/no-pending evidence и fresh authorized provider write-quiescence change-record (TTL ≤5 min, provider-enforced single-writer, revalidated post-commit/pre-create) одна CAS-транзакция сохраняет old attemptId в `previousAttemptId`, выделяет новый UUID `attemptId`, `retryGeneration=<old+1>`, key `refund-<orderId>:<newAttemptId>`, ставит `status='refund_requested'`, пишет immutable `order.refund_requested.entered` и новый `refund.attempt.admitted`, enqueue новый `order-refund` и audit `order.refund_retry_requested`; second `approve` не нужен. Old attempt/job/input/key immutable и не requeue-ятся. Unknown/transport-unknown, pending, `requires_action`, cached error, partial/Dashboard refund, unavailable/ambiguous outcomes—including aged-key uncertainty—реконсилируют только текущий attempt/job/key, сохраняют barrier и MUST NOT issue a new generation/provider create. Response is `202 RefundAdmissionAccepted` after durable admission commit.
- `reject` допустим только из `refund_requested` с `refund_attempt_id IS NULL`; из `refund_failed`, `paid_requires_resolution` или при любом committed attempt (queued/running/crashed) возвращается `ALREADY_RESOLVED`.
- `approve` из `refunded`, `refund_failed` или иного terminal / non-`refund_requested` / non-`paid_requires_resolution` состояния — idempotent no-op `ALREADY_RESOLVED`, без attempt/job (full-refund webhook выиграл гонку). A crash after Stripe success and unknown/pending/transport-unknown outcomes resume/reconcile only the retained exact attempt/job/key. Job/attempt/generation/key history needed by a nonterminal order must not be deleted or mutated.

### Refund write-quiescence control-plane (FR-1708, RV-01/RV-02/F1/H1)

- AuthN/authZ: valid Payload session with `OWNER` role **and** user ID in versioned `INSTANCE_DEVOPS_USER_IDS`, plus header `X-Instance-DevOps-Proof` signed as `base64url(HMAC-SHA256(INSTANCE_DEVOPS_PROOF_SECRET, userId|method|path|bodyHash|nonce|expiresAt|keyId))`; `expiresAt <= now+5min`, nonce claimed once in `inbox_events(provider='INSTANCE_DEVOPS')`, key-id in `INSTANCE_DEVOPS_PROOF_KEY_ID` allowlist. Missing/invalid proof or non-allowlisted user → `401 OPS_PROOF_INVALID`/`403 OPS_FORBIDDEN`.
- Separation of duty: requester and verifier MUST be different Payload user IDs; same actor → `403 OPS_SEPARATION_REQUIRED`, no grant. Both actor IDs, proof key-id, nonce and request ID are audited without secrets.
- `POST /api/ops/refund-quiescence` — Instance DevOps only; body `{scope:'account'|'order',orderId?,pi?,control,providerAuditEventId,evidenceRef}` creates `audit_events(action='refund.write_quiescence.requested')` with `changeRecordId`, `issuer`, `keyId`, scope and `PENDING` status.
- `POST /api/ops/refund-quiescence/[changeRecordId]/verify` — second authorized Instance DevOps; body `{providerAuditEventId,evidenceRef,otherRefundWritersExcluded:true}`. Server verifies versioned Stripe control evidence, signs canonical record with `HMAC-SHA256(REFUND_QUIESCENCE_ISSUER_SECRET, ...)`, and writes `refund.write_quiescence.granted` with `expiresAt=now+(scope==='account'?24h:5min)`; account grants are provider-revalidated every 15 minutes.
- `GET /api/ops/refund-quiescence?scope=account|order&orderId=<id>` — staff-readable current `changeRecordId`/status/expiry only; no secret/provider evidence body.
- Runbook control: disable Dashboard refund permissions for all human roles, revoke/rotate every other refund-write API key, inventory the application restricted key, and attach provider audit event/evidence. Issuer key-id is versioned in `REFUND_QUIESCENCE_ISSUER_KEY_ID`; grant signing uses dedicated secret-manager `REFUND_QUIESCENCE_ISSUER_SECRET`/`_NEXT` with dual-key allowlist, never global `PAYLOAD_SECRET`. If any control/evidence cannot be verified, no grant is issued and retry stays manual-only.

### Telegram — `/api/telegram/{staff,client}/webhook` (FR-1718, FR-1719, F10)

- Секрет заголовка (существующий, fail-closed `403`).
- Дедуп: `inbox_events(provider='TELEGRAM_STAFF'|'TELEGRAM_CLIENT', provider_ref=String(update_id))`, `ON CONFLICT DO NOTHING`; claim и handler выполняются в одной транзакции. Retained row deduplicates only while `created_at > captured server UTC now − 7 days`; equality is expired. Admission atomically deletes an expired same `(provider,provider_ref)` row before inserting the new claim; physical purge happens later.
- `200 { ok: true }` только после committed handler success или confirmed duplicate. Retryable handler/commit failure → rollback claim + `5xx`, чтобы Telegram повторил; at-most-once loss запрещён. Доменные действия идемпотентны.
- Client decline/cancel: server UTC `admittedAt` захватывается один раз на delivery до trx; `beforeCutoff iff admittedAt < start_time − cutoff`, equality ineligible, rollback retry получает новый instant, тот же instant управляет restore/job admission. Inbox claim + domain mutation + cutoff-eligible credit restore + configured staff outbox row with sealed `to_chat_id` ciphertext commit в одной caller `trx`; **никакой сети внутри trx**. Registered Payload Job `order-refund` создаётся только для paid pre-cutoff ветки с non-null PI; it is registered in `jobsConfig.tasks` and the handler is shared with staff approve. Transaction создаёт `attemptId`, `retryGeneration=0`, `previousAttemptId=null`, per-origin CAS `orders.status='completed' AND refund_attempt_id IS NULL` → `status='refund_requested'` + `orders.refund_attempt_id`, пишет immutable `order.refund_requested.entered` и `payment_events(refund.attempt.admitted)` и enqueue `{attemptId,retryGeneration:0,previousAttemptId:null,origin:'client-cancel',orderId,pi,idempotencyKey:'refund-<orderId>:<attemptId>'}` до любого Stripe call; retries/unknown/pending reconciliation reuse the current attempt/job/key, and any attempt blocks reject. Post-commit worker берёт `refund_resolve_<orderId>` для admission/re-read, отпускает lock на bounded network I/O; finalization приобретает preceding locks в NFR-1707 порядке и refund lock последним; final CAS + FR-1704 effects требует `status='refund_requested' AND refund_attempt_id=<attemptId>`. Exact identity-matched `succeeded` + full safe amount/equal normalized currency → `refunded`; `failed`/`canceled` → nonterminal `refund_failed`; `pending`/`requires_action`/timeout/unknown/transport-unknown сохраняют `refund_requested` barrier + alert/reconcile того же attempt/key. Paid post-cutoff → `refund_requested` + immutable `order.refund_requested.entered` audit event без client job; zero-PI/credit-covered → `cancelled` без job и restore только по cutoff policy. Staff outbox dispatch также post-commit.
- Staff callback: `s:<approve|reject|complete|blacklist>:<reservationId>:<fp8>` plus webhook `update_id` and caller transaction. Only destructive `reject`/`blacklist` use the confirm row; `approve`/`complete` execute on one valid press. Destructive confirm row is scoped by `staffChatRef + staffActorRef + action + reservationId`, stores `first_update_id`, `slot_fingerprint`, `schedule_version`, expires after 30 seconds; only a distinct `update_id` from the same actor with current tuple/version match confirms. Reschedule atomically invalidates/deletes affected rows in the slot/version transaction. `staffActorRef` is a domain-separated HMAC of validated `callback_query.from.id`; raw author ID is never persisted/logged; raw chat destination is never persisted/logged in plaintext—outbox stores only sealed ciphertext and decrypts in memory. Inbox claim, confirmation-row transition, and action are atomic; same-ID retry cannot confirm, and rollback restores pre-action confirmation state. Единственный barrier/advisory key — `telegram_confirm:<staffChatRef>:<staffActorRef>:<action>:<reservationId>`. SC-004 measures unchanged-slot card eligibility, not two-press completion; a version bump requires re-arming an existing intent.

### Telegram outbox lease (FR-1717)

- Nullable `telegram_outbox.lease_token uuid`; claim atomically assigns a fresh token and a 30-second lease. Heartbeat every 10 seconds; `finish`/`fail`/heartbeat CAS on `id + status='sending' + lease_token`, and a stale token performs no write. `to_chat_id` stores only `tg:v1` AES-256-GCM ciphertext keyed by `TELEGRAM_OUTBOX_KEY`; dispatch decrypts in memory, missing key/invalid tag fails closed, plaintext never logs; historical plaintext is encrypted/purged, rows are physically deleted at 30 days, and `rotate-telegram-outbox-key.ts` quiesces all producers/workers with shared `telegram_outbox_key_rotation` advisory locks while rotation holds the exclusive lock, performs a final locked sweep, re-encrypts all live rows with `TELEGRAM_OUTBOX_KEY_NEXT`, and blocks switch on any corrupt/undecryptable row with nonzero/resumable evidence. `meta_json.toChatRef` stores a keyed HMAC lookup token from stable `TELEGRAM_OUTBOX_LOOKUP_KEY`; staff card-bound auth compares that token, never ciphertext/plaintext. Redaction reads stored ciphertext+chatRef and uses `enqueueFromStored` without double-sealing.
- Timeout/unknown outcome never becomes `sent`; expiry permits at-least-once retry. Durable non-PII metadata counts dispatch/unknown attempts, alerts after 3 unknowns with per-row UTC-hour dedupe, and stops automatic dispatch at `MAX_ATTEMPTS=5`. Confirmed `sent` or permanent no-op resets the unknown counter and alert marker.

## 4. Внутренние контракты (TypeScript)

```ts
// bookingService.ts
interface GatewayEventInput {
  provider: 'STRIPE'
  eventId: string            // inbox dedup identity (evt_…)
  providerRef: string        // canonical PaymentIntent id — order/package lookup only
  eventType: 'payment_intent.succeeded' | 'payment_intent.payment_failed' | 'charge.refunded'
  amountMinor?: number; currency?: string
  chargeAmountMinor?: number; amountRefundedMinor?: number
  admittedAt: Date           // required: server UTC captured once at handler entry, before trx
}

interface PackageRefundMarker {
  provider: 'STRIPE'
  providerRef: string        // canonical PI, never session id
  eventType: 'purchase.fully_refunded'
  status: 'REVOKED'
}

interface PackageRefundMarkerRow extends PackageRefundMarker {
  id: number
  createdAt: string
  updatedAt: string
}

type RefundResolutionAction = 'approve' | 'reject' | 'retry'
type RefundProviderStatus = 'succeeded' | 'pending' | 'requires_action' | 'failed' | 'canceled'
type RefundFinality = 'terminal-success' | 'nonterminal' | 'definite-failure' | 'unknown'

interface RefundAttempt {
  attemptId: string
  retryGeneration: number      // 0 initial; increment only after terminal failed/canceled + no-refund/no-pending evidence
  previousAttemptId: string | null
  orderId: number
  pi: string
  idempotencyKey: `refund-${number}:${string}`
}

interface RefundObservation {
  status: string | null        // accepted values are RefundProviderStatus; anything else/missing is unknown
  identityMatched: boolean     // canonical PI/charge + durable key/refund metadata
  amountMinor: number | null
  chargeAmountMinor: number | null
  currency: string | null
  chargeCurrency: string | null
}
declare function classifyRefundObservation(observation: RefundObservation): RefundFinality // success only exact succeeded + safe full amount + equal normalized currency

// creditLedger.ts — SQL row keeps DB naming; domain result keeps factual FIFO attribution
interface LotBalanceRow {
  id: number
  membership_id: number
  remaining: number
  expires_at: string | null
}

interface LedgerLot {
  grantId: number            // JSON/snapshot key for the lot row id
  membershipId: number       // factual selected lot membership, never input candidate
  units: number
  expiresAt: string | null
}

interface ConsumeCreditsResult {
  consumed: number
  shortfall: number
  lots: LedgerLot[]
}

// registered durable post-commit refund shared by staff approval and client cancellation
interface OrderRefundJobInput {
  attemptId: string
  retryGeneration: number
  previousAttemptId: string | null
  origin: 'client-cancel' | 'web-cancel' | 'staff'
  orderId: number
  pi: string
  idempotencyKey: `refund-${number}:${string}` // exactly refund-<orderId>:<attemptId>
}
type OrderRefundTaskSlug = 'order-refund'
interface RefundWriteQuiescenceProof {
  changeRecordId: string
  provider: 'stripe'
  accountId: string
  scope: 'account' | 'order'
  orderId: number | null
  pi: string | null
  control: 'account-refund-writes-disabled' | 'verified-single-writer'
  issuer: string
  keyId: string
  actor: string
  providerAuditEventId: string
  providerVerifiedAt: string
  otherRefundWritersExcluded: boolean
  canonicalPayloadHash: string
  evidenceRef: string
  signature: string
  issuedAt: string
  expiresAt: string
  verifiedAt: string
}
verifyRefundWriteQuiescence(proof: RefundWriteQuiescenceProof, now: Date): Promise<boolean>
// Durable audit_events record; signature = base64url(HMAC-SHA256(REFUND_QUIESCENCE_ISSUER_SECRET, canonical record)) with issuer/key-id allowlist + provider audit evidence; exact account/order/PI/control scope; account-scoped grant TTL <= 24 h with 15-min provider revalidation, order-scoped retry grant TTL <= 5 min; revalidate provider state post-commit/pre-create.
// Verifier requires otherRefundWritersExcluded=true with provider evidence. A restricted API key alone is not proof because Dashboard/other keys remain writers.
// Stale, forged, wrong-scope or unverifiable proof returns false and keeps retry manual-only.
interface RefundReconciliationEvidence {
  pi: string
  attemptId: string
  retryGeneration: number
  idempotencyKey: `refund-${number}:${string}`
  reconciledAt: string
  pagesExhausted: true
  noRefund: true
  noPending: true
  quiescence: RefundWriteQuiescenceProof
}
createRefund(input: OrderRefundJobInput, charge: { amount: number; currency: string }): Promise<RefundObservation>
// createRefund persists metadata={orderId,attemptId,retryGeneration,idempotencyKey}; new-generation admission requires RefundReconciliationEvidence.

// settlement.ts
interface SettlementSnapshot {
  clientId: number
  restoreGeneration: number  // FR-1709/F17; 0 initially, +1 in late re-consume trx
  coveredByCredit: Array<{ productId: string; creditsCount: number; lots: Array<{ grantId: number; membershipId: number; units: number; expiresAt: string | null }> }> // membershipId = factual FIFO lot; grantId remains the JSON key
  chargeable: Array<{ productId: string; finalMinor: number }>
  discounted: unknown[]
}

// bookingIntegration.ts
type RestoreBranch = 'live-lot' | 'revoked-net-zero' | 'cutoff-ineligible'
interface RestoreOutcome {
  branch: RestoreBranch
  spendableDelta: number       // +1 live eligible; 0 revoked/cutoff-ineligible
  ledgerRowIds: number[]       // revoked branch retains both restore + immediate expire
}
restoreBookingCredits(payload, reservationId: number, opts?: { burn?: boolean; now?: Date }, trx?: TrxLike): Promise<RestoreOutcome>

// staffBot.ts (FR-1718/1719)
handleStaffCallback(payload: Payload, args: { chatId: string; callbackAuthorId: number; updateId: number; messageId?: number; data: string; trx: TrxLike }): Promise<StaffActionResult>

interface StaffConfirmationRow {
  staffChatRef: string
  staffActorRef: string
  action: 'reject' | 'blacklist'
  reservationId: number
  slotFingerprint: string
  scheduleVersion: number
  firstUpdateId: number
  expiresAt: string
}
type StaffConfirmationKey = `telegram_confirm:${string}:${string}:${string}:${number}`

// jobs
type ClockOptions = { now?: Date }
runExpirySweep(payload: Payload, options?: ClockOptions): Promise<ExpirySweepResult>
runGdprPurge(payload: Payload, options?: ClockOptions): Promise<GdprPurgeResult>

interface RetentionAnchorRepair {
  rowRef: string                 // non-PII table/row reference
  anchor: 'end_time' | 'updated_at' | 'created_at' | 'expires_at'
  detectedAt: string
  repairDueAt: string            // detectedAt + 24 h
  conservativePurgeAt: string   // detectedAt + 7 d if unresolved
  state: 'quarantined' | 'repaired' | 'conservatively-purged'
}

interface ExpirySweepResult {
  expiredLots: number
  expiredUnits: number
  backlogLots: number
  backlogUnits: number
  lagSeconds: number
  capturedNow: string
}

// telegram/outbox.ts
const OUTBOX_LEASE_MS = 30_000
const OUTBOX_HEARTBEAT_MS = 10_000
const OUTBOX_UNKNOWN_ALERT_AFTER = 3
const OUTBOX_MAX_ATTEMPTS = 5
interface OutboxFinish { status: 'sent' | 'queued' | 'dead'; sentMessageId?: number; lastError?: string; availableAt?: Date; attempts?: number }
interface OutboxFail { status: 'queued' | 'dead'; lastError: string; availableAt?: Date; attempts?: number }
claimBatch(payload, limit: number, now?: Date): Promise<Array<{ id: number; leaseToken: string }>>
heartbeat(payload, id: number, leaseToken: string, expiresAt: Date): Promise<boolean>
finish(payload, id: number, leaseToken: string, result: OutboxFinish): Promise<boolean> // CAS id + status='sending' + lease_token
fail(payload, id: number, leaseToken: string, result: OutboxFail): Promise<boolean> // same CAS; stale/unknown failure cannot overwrite

declare function isBeforeCutoff(admittedAt: Date, startTime: Date, cutoffMinutes: number): boolean // strict <; equality ineligible
declare function isTelegramDedupValid(createdAt: Date, now: Date): boolean // strict created_at > now−7d; equality expired
declare function utcHourBucket(now: Date): string // UTC-aligned [HH:00,HH+1:00), not rolling

// settlement.ts
resolveSettlement(payload, items, options: { clientId; reserve; sourceRefBase }, trx?: TrxLike): Promise<SettlementDecision>

// bookingFsm.ts
type BookingFsmEvent = ExistingBookingFsmEvent | 'CREDIT_COVERED'   // HELD → BOOKED | PENDING_APPROVAL (requiresApproval)

// security/clientIp.ts
type ClientIpSource = 'cloudflare' | 'proxy'
resolveClientIpSource(env: NodeJS.ProcessEnv): ClientIpSource   // throws in production when unset/invalid
clientIpFrom(req: Request, source?: ClientIpSource): string | null

// security/boundedMap.ts — expired-only eviction, never a live-window reset
interface BoundedMapEntry<V> { value: V; expiresAt: number }
interface HierarchicalExpiryWheel<K> {
  levels: readonly number[]        // fixed radix per level; bounded level count covers max TTL
  slots: readonly Map<number, Set<K>>[]
  nonEmptyMasks: bigint[]          // per-level bitmask; jump to next occupied slot, no empty-time walk
  cursor: number
  entryVersions: Map<K, number>    // lazy invalidation when a live key moves buckets
}
interface BoundedMapStore<K, V> {
  entries: Map<K, BoundedMapEntry<V>>
  expiryWheel: HierarchicalExpiryWheel<K>
}
type BoundedMapSetResult = 'inserted' | 'evicted-expired' | 'overflow'
setBounded<K, V>(store: BoundedMapStore<K, V>, key: K, entry: BoundedMapEntry<V>, max: number, now?: number): BoundedMapSetResult // O(1) amortized
// Existing live key: update its own entry/window per caller policy, return inserted, evict nothing.
// New key at cap: advance wheel by non-empty masks/cursor jump and drain expired slots only; no bucket scan or empty-time walk. If space was reclaimed return evicted-expired, else overflow with no mutation.
// rateLimiter overflow → 429 RATE_LIMITED for the new key; slotCache overflow → bypass/recompute; cooldown overflow → fail closed.

// ops/ownerAlerts.ts
type OwnerAlertType =
  | 'outbox-dead' | 'expiry-sweep-failed' | 'gdpr-purge-failed'
  | 'payment-dispute' | 'refund-failed' | 'amount-mismatch' | 'partial-refund'
  | 'package-pi-missing' | 'refund-past-service' | 'package-refund-revoked'
  | 'refund-released-booking' | 'refund-stuck' | 'refund-aging-anchor-invalid' | 'retention-anchor-invalid'
notifyOwners(payload, type: OwnerAlertType, facts: { orderId?: string; reservationId?: string; rowRef?: string; counts?: Record<string, number> }): Promise<'sent' | 'throttled' | 'failed'>
// check+insert hourly claim under pg_advisory_xact_lock('ops_alert:' || type), per type + order/system + UTC-aligned hour bucket; no PII
// refund-stuck recipients = all OWNER users + configured Instance DevOps; per order/UTC hour; no money/state/barrier mutation.

const REFUND_AGING_CRON = '*/15 * * * *'
const REFUND_AGING_THRESHOLD_MS = 24 * 60 * 60 * 1000
const REFUND_AGING_PAGE_SIZE = 500
type RefundAgingAnchor = 'attempt-admitted' | 'order-state-entry' | 'terminal-failure' | 'order-created-legacy-fallback'
interface RefundAgingCandidate {
  orderId: number
  status: 'refund_requested' | 'refund_failed' | 'paid_requires_resolution'
  attemptId: string | null
  retryGeneration: number | null
  agingAnchorAt: string
  anchor: RefundAgingAnchor
}
interface RefundAgingSweepResult {
  capturedNow: string
  pages: number
  candidates: number
  alerted: number
  throttled: number
  failed: number
}
runRefundAgingSweep(payload: Payload, options?: ClockOptions): Promise<RefundAgingSweepResult>
// Registered schedule every 15 min; one captured UTC now + immutable high-water mark; keyset (agingAnchorAt,orderId), bounded pages until exhausted.
// Scope refund_requested|refund_failed|paid_requires_resolution. Precedence: refund_failed = latest current-attempt terminal outcome > admission > state-entry > orders.created_at; refund_requested = admission > state-entry > orders.created_at; paid_requires_resolution = state-entry > orders.created_at.
// orders.updated_at is forbidden; missing legacy anchor emits refund-aging-anchor-invalid and is backfilled without resetting age.
// Age detects crashed/exhausted/lost jobs and pre-job disputes; alert only, never mutate money/order/refund_attempt_id/attempt/job/key or call Stripe.

// telegram destination privacy
sealTelegramDestination(outboxKey: string, chatId: string): string // tg:v1:<base64url(iv|ciphertext|tag)>, AES-256-GCM key=SHA-256(TELEGRAM_OUTBOX_KEY)
openTelegramDestination(outboxKey: string, sealed: string): string // decrypt in memory only; throw on missing key/invalid auth tag; never log plaintext
outboxChatRef(lookupKey: string, chatId: string): string // keyed HMAC lookup token from stable TELEGRAM_OUTBOX_LOOKUP_KEY, domain telegram-outbox
interface OutboxStoredInput {
  bot: 'staff' | 'client'
  actionType: 'sendMessage' | 'editMessageText' | 'editMessageReplyMarkup'
  text: string
  messageId?: number
  replyMarkupJson?: unknown
  priority: number
  aggregateType?: string
  aggregateId?: string
  metaJson?: Record<string, unknown>
  sealedToChatId: string
  toChatRef: string
}
interface OutboxEnqueueInput extends Omit<OutboxStoredInput, 'sealedToChatId' | 'toChatRef'> { toChatId: string }
enqueue(payload, input: OutboxEnqueueInput, trx?: TrxLike): Promise<void> // seals destination; with trx uses trx.execute and throws; best-effort only without trx
enqueueFromStored(payload, input: OutboxStoredInput, trx?: TrxLike): Promise<void> // validate tg:v1 + copy stored destination/chatRef; never double-seal; with trx throws

// audit privacy
auditChatRef(payloadSecret: string, provider: 'TELEGRAM_STAFF' | 'TELEGRAM_CLIENT', chatId: string): string // keyed pseudonym; throws when secret unset
auditStaffActorRef(payloadSecret: string, callbackAuthorId: number): string // separate HMAC domain; throws when secret unset
```

`restoreCredits`, `runExpirySweep` и `runGdprPurge` используют инжектируемый UTC `now` в SQL-сравнениях; если его не передали, каждая функция захватывает значение один раз при входе. Null/invalid retention anchors quarantine row from normal reads, emit a PII-free owner alert, set a 24-hour repair deadline and, if unresolved after 7 days, conservatively anonymize/delete PII while retaining non-PII financial references; bounded repeated sweeps converge.

Schema parity contract: `20261122_000002_memberships_schema` создаёт 8 таблиц, включая migration-only `package_refund_markers` и `telegram_staff_confirmations`, плюс nullable `telegram_outbox.lease_token`, `orders.refund_attempt_id` и пять `payload_locked_documents_rels` колонок/`NOT VALID` FK; миграционные ALTER ограничены lock/statement timeouts; отдельный `scripts/apply-nonlocking-ddl.ts` вне транзакции создаёт concurrent indexes и validates FK, а T070 deploy/parity readiness падает при invalid/missing/unvalidated объекте. Migration-only allowlist ограничен `package_refund_markers`, `telegram_staff_confirmations`, `telegram_outbox.lease_token` (и установленными platform entries); `orders.refund_attempt_id` обязан совпадать с Payload push. `order-refund` регистрируется в `jobsConfig.tasks`, а parity сравнивает полные `pg_enum` label sets обоих job enum columns — это не allowlist exception. `down()` guard проверяет все 8 таблиц и `refund_attempt_id` до первого DROP.

N-1 compatibility image обязан знать `package_refund_markers`, nullable `orders.refund_attempt_id`, retry generation, зарегистрированный `order-refund` с точным input `{attemptId,retryGeneration,previousAttemptId,origin,orderId,pi,idempotencyKey:'refund-<orderId>:<attemptId>'}`, durable actor-scoped Telegram confirmation/distinct-`update_id` barrier, sealed destination + `meta_json.toChatRef` lookup + `enqueueFromStored` redaction pass-through, key-rotation script и outbox lease-token CAS/heartbeat/unknown bookkeeping; paid web cancellation использует тот же durable `origin:'web-cancel'` attempt/job/key; retry generation требует fully paginated absence evidence и fresh authorized provider write-quiescence change-record. Replay N-created package/refund/restore/job/web-cancel fixtures, включая paid pre/post-cutoff web cancel и crash-after-Stripe recovery, оба webhook/worker commit orders, unknown/pending same-attempt recovery и retry generation `0→1`/new key, должен дать 0 duplicate grants/memberships/jobs/Stripe effects, 0 spendable revoked visits, 0 stale-worker `finish`/`fail` overwrites и correct per-attempt recovery; unresolved provider outcome сохраняет barrier и запрещает reject/другой create. Одна shared fixture matrix запускается независимо на `N` и compatibility image; normalized ledger/marker/attempt/job/Stripe-effect, Telegram barrier, sealed-destination/chatRef/redaction и outbox-lease outcomes сравниваются semantic links/counts после исключения только run-specific UUID/timestamp/id values, включая same-ID replay, cross-actor presses, reschedule invalidation и stale-token writes. Missing security parity blocks rollback.

## 5. Контракт окружения

| Переменная | Значения | Где проверяется | Поведение |
| :--- | :--- | :--- | :--- |
| `CLIENT_IP_SOURCE` | `cloudflare` \| `proxy` | `instrumentation.ts` `register()` + versioned mode-specific edge config/runbook + external deploy probe | prod: не задана/невалидна → старт падает; **оба** режима требуют passing external direct-origin probe (origin reachable only through selected trusted edge), иначе deploy blocked; `cloudflare` требует versioned origin lock; `proxy` требует versioned trusted-proxy config, который **перезаписывает** (не дописывает) `X-Forwarded-For`/`X-Real-IP`, plus pass-through/append negative; dev/test: `proxy` + loopback (FR-1721) |
| `E2E_GATEWAY` | `fake` \| не задана | `instrumentation.ts` + `stripeGateway.ts` | `fake` при `NODE_ENV=production` → старт падает (FR-1706) |
| `E2E_RUNTIME_SECRET` | test-only secret | `POST /api/e2e/memberships/fulfill` | обязателен вместе с точным Origin и signed capability/fixture allowlist; в production route запрещён (FR-1726) |
| `SITE_NAME` | строка | `src/plugins/index.ts` `generateTitle` | не задана → без суффикса, никогда не шаблонное имя (FR-1727 b) |
| `INSTANCE_DEVOPS_USER_IDS` | versioned comma-separated Payload OWNER IDs | ops control-plane auth | empty/mismatch → ops endpoints fail closed; no implicit OWNER access |
| `INSTANCE_DEVOPS_PROOF_KEY_ID` | versioned key-id | signed step-up proof | unknown/expired/replayed proof → 401/403; nonce one-time |
| `INSTANCE_DEVOPS_PROOF_SECRET` / `_NEXT` | dedicated signer secrets | `scripts/sign-instance-devops-proof.ts` + server verifier | secret-manager enrolled, never issued to Payload users; dual-key accept window during rotation |
| `REFUND_QUIESCENCE_ISSUER_KEY_ID` | versioned issuer key-id | quiescence grant signature | unknown issuer → no grant |
| `REFUND_QUIESCENCE_ISSUER_SECRET` / `_NEXT` | dedicated issuer secrets | grant signer/verifier | secret-manager enrolled; dual-key rotation after in-flight records expire |
| `TELEGRAM_OUTBOX_KEY` / `TELEGRAM_OUTBOX_KEY_NEXT` | dedicated encryption keys | outbox seal/open + rotation script | global `PAYLOAD_SECRET` not used; workers quiesced during bounded re-encrypt |
| `TELEGRAM_OUTBOX_LOOKUP_KEY` | stable dedicated HMAC key | `meta_json.toChatRef` | not rotated with encryption key; missing → staff/redaction fail closed |

## 6. Контракт разработки (FR-1726, FR-1727 a)

- `.githooks/pre-push` (POSIX sh): проверка доступности Postgres → `pnpm validate && pnpm lint && pnpm test:int`; при неуспехе exit ≠ 0.
- `package.json`: `"prepare": "git config core.hooksPath .githooks || true"`, `"packageManager": "pnpm@<version>"`.
- `pnpm-workspace.yaml`: `allowBuilds['@parcel/watcher'] = true`, `allowBuilds['@swc/core'] = true`.
- Обход (`--no-verify`) — только по hotfix carve-out Principle IX, причина указывается в описании PR.

## 7. Коды ошибок: дельта снапшота error-shapes

| Код | HTTP | Маршрут | Статус |
| :--- | :---: | :--- | :--- |
| `ORIGIN_FORBIDDEN` | 403 | `POST /api/memberships/purchase` | новый |
| `PLAN_VERSION_NOT_FOUND` | 404 | `POST /api/memberships/purchase` | новый |
| `BOOKING_LINK_INVALID` | 404 | `GET /api/booking/[id]/{cancel,reschedule}` | новый (заменяет `BOOKING_NOT_FOUND` / `INVALID_TOKEN` на GET) |
| `INVALID_DATE` | 400 | `GET /api/availability` | новый |
| `REFUND_QUIESCENCE_REQUIRED` | 409 | `POST /api/staff/refunds/[id]` (`retry`/paid-resolution `approve`) | новый; no state/job/provider mutation |
| `OPS_FORBIDDEN` | 403 | `/api/ops/refund-quiescence/**` | новый; Instance DevOps only |
| `OPS_PROOF_INVALID` | 401 | `/api/ops/refund-quiescence/**` | новый; invalid/expired/replayed step-up proof |
| `OPS_SEPARATION_REQUIRED` | 403 | `POST /api/ops/refund-quiescence/[changeRecordId]/verify` | новый; requester and verifier must differ |
| `RATE_LIMITED` | 429 | + `purchase`, `checkout-confirm`, GET booking-link | существующий код, новые маршруты |
| `E2E_FORBIDDEN` | 403 | `POST /api/e2e/memberships/fulfill` | новый |
| `E2E_FIXTURE_FORBIDDEN` | 403 | `POST /api/e2e/memberships/fulfill` | новый |
| `E2E_CAPABILITY_INVALID` | 403 | `POST /api/e2e/memberships/fulfill` | новый |
