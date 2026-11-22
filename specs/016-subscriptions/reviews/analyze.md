# SpecKit Analyze: 016-subscriptions

**Reviewer**: analyze (Claude self-consistency)
**Reviewed at**: 2026-11-22T08:10:00+04:00 (run #3 — re-run после antigravity remediation 13/13)
**Commit**: a21e61b · trail: run#1 HIGH (`cd4cd0b`) → remediated → run#2 PASS (`38bf304`) → antigravity review CRITICAL (`antigravity.md` @ `38bf304`) → remediation `a21e61b`
**Artifacts**: spec.md (v1.3), plan.md (v3), data-model.md (v3), contracts/memberships-api.md (v3), tasks.md (v3), quickstart.md, qa/* (v3), reviews/antigravity.md

## Remediation Verification (antigravity 13/13)

| ID | Sev | Remediation | Status |
|----|-----|-------------|--------|
| AG-F1 | CRITICAL | FR-1604 + contracts §3: пакетная ветка диспетчера в существующем `payment_intent.succeeded` handler (заказ без slot_reservation + plan_version_id → membership + grant ДО записи UNMATCHED); T012 включает webhookHandlers в Wave 1 | ✅ |
| AG-F2 | CRITICAL | data-model: `UNIQUE(client_id, source_ref, type)` + гранулярный sourceRef (`booking:<intentId>:<posIndex>`, `cron:expiry:<runId>:<clientId>:<grantId>`); T004/T005 | ✅ |
| AG-F3 | CRITICAL | Партионный учёт: self-FK `grantId` в леджере; expire = остаток лота; restore пол `GREATEST(original, now+7d)`; FR-1605/1607/1610 + T005/T026 | ✅ |
| AG-F4 | HIGH | Dedup по `event.id` (`evt_xxx`), НЕ object id; `customer.subscription.created/updated` раздельные обработчики (AG-F11); T020 | ✅ |
| AG-F5 | HIGH | consume-резервирование на HELD + restore на ВСЕХ точках освобождения (holdSweep, payment_failed, releaseAfterPaymentInitFailure, STAFF_REJECT, cancelBookingByClientChat, cancel до cutoff); FR-1607 + T015/T016 + ST-2 | ✅ |
| AG-F6 | HIGH | Zero-amount checkout FE: `CheckoutPage` кнопка «за счёт пакета», `ConfirmOrder` подтверждение по orderId+accessToken; FR-1608 + T013 | ✅ |
| AG-F7 | HIGH | Enum DDL jobs (`ALTER TYPE ... ADD VALUE IF NOT EXISTS` ×3) в T004 + регистрация slugs в payload.config (T026) | ✅ |
| AG-F8 | MEDIUM | FK `client_id REFERENCES "users"(id)` везде (data-model + T004); customers-коллекции нет | ✅ |
| AG-F9 | MEDIUM | Резолв clientId по верифицированному `customerEmail` из users; гость → чистый chargeable; FR-1606 + T015 + contracts §4 | ✅ |
| AG-F10 | MEDIUM | `creditsCount` вместо `amountMinor` в settlement-контракте; `ledgerId` убран из PURE-резолвера (grantId назначает леджер) | ✅ |
| AG-F11 | MEDIUM | Webhook-таблица: раздельные строки created/updated | ✅ |
| AG-F12 | LOW | Принято решение: default `discountAppliesFromPeriod=2` сохранён (анти-абьюз решён владельцем в Q-раунде), обязательный disclosure «первый период без скидки» в FR-1611 disclosure-блоке (Checkout, T021) | ✅ (документировано) |
| AG-F13 | LOW | quickstart env → `STRIPE_WEBHOOKS_SIGNING_SECRET` | ✅ |

## Findings (run #3)

| ID | Category | Severity | Location(s) | Summary | Recommendation |
|----|----------|----------|-------------|---------|----------------|
| A1 | Duplication | LOW | spec/plan/tasks | Волновой разрез трижды (осознанно) | Не фиксить |

## Coverage Summary

- FR-1601..1616 (16) ✅ 100% · NFR-1601..1610 (10) ✅ 100% · SC-1601..1606 ✅ (UAT + TC).
- Wave 1 теперь полностью реализуема: пакет-грант имеет coded path (AG-F1 закрыл «мёртвый контур»).

## Constitution Alignment Issues

- Нарушений нет. X ✅; XI ✅; XII ✅; XIV ✅ (W2-гейт квантифицирован); IX ✅; VII ✅.

## Commercial / Business Plan Alignment

- BP v2.8.0; чеки лестницы не меняются; **No commercial drift detected** (подтверждено antigravity независимо).

## Metrics

- Total Requirements: 26 · Total Tasks: 35 · Coverage: 100%
- CRITICAL: 0 · HIGH: 0 · MEDIUM: 0 · LOW: 1 (accepted)

## VERDICT

```yaml
verdict: PASS
reviewer: analyze
reviewed_at: 2026-11-22T08:10:00+04:00
commit: a21e61b
critical_count: 0
high_count: 0
medium_count: 0
low_count: 1
```

## Next Actions

- Verdict **PASS**. Principle VI: 1 внешний ревьюер (antigravity) дал CRITICAL @ `38bf304`, все 13 находок remediated @ `a21e61b` и верифицированы этим analyze. Для implement без 2-го внешнего PASS требуется owner override (`--override-gate`, лог `reviews/_gate-override.md`) — запрошен у владельца в этой же сессии.
