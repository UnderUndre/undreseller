# SpecKit Review: 017-code-review

**Reviewer**: zcode (unknown-tool harness; workspace precedent — external reviews provider tag `zcode`, см. `008` review/008/v1; не copilot, не килo-self-review)
**Reviewed at**: 2026-11-29T09:20:00+04:00
**Commit**: baseline `814a55bf06830dfd77c227bdb84da95db3392577` (`main`); feature artifacts `specs/017-code-review/` — working copy, ещё не SHA-bound (T098 governance)
**Artifacts reviewed**: spec.md v1.11, plan.md v1.7, tasks.md T001–T098 (98/78 edges), data-model.md v1.11, contracts/remediation-contracts.md v1.11, research.md D1–D40, requirements-audit.md (runs #9 REJECTED → #11 PASS, run #13 PENDING), business-plan-waiver.md v1.11, qa/{rtm-matrix,test-cases 387 TC,uat-scenarios,regression-suite}, reviews/{code-copilot, qoder v1.9, kilo, analyze v1.9}, `.specify/memory/constitution.md` v1.10.1, BP v2.8.0 (undreplans)
**Reviewer context**: автор кода 016 Wave 1 (ветка реализована в этой же сессии ранее); все утверждения аудита против этого кода проверены по живым файлам, а не по тексту аудита.

## Summary

Спека зрелая и необычно честная: 6-й цикл ревью (copilot → qoder v1.5 → v1.9 → analyze v1.10 R1–R9 → v1.11 N/A-remediation), governance честно помечен PENDING, implement заблокирован самим артефактом. Source-audit дефекты я верифицировал как автор 016-кода — они реальные, и remediation-дизайн (event.id dedupe, партионный леджер с restore generation, marker-таблица вне payment_events, non-locking Expand completion, N-1 compatibility image) закрывает их по существу. Заголовочная слабость: три unresolved decision-level резидуала (refund quiescence на initial create меняет customer-visible поведение без признания в waiver; Wave B T090 — schema-affecting change под лозунгом «Wave B без DDL»; money-алерты в одном канале доставки), которые не блокируют дизайн, но требуют решения владельца до T098 SHA-binding.

## Findings

| ID  | Severity | Area           | Finding                                          | Recommendation    |
| --- | -------- | -------------- | ------------------------------------------------ | ----------------- |
| Z1  | MEDIUM   | Stakeholder clarity / Commercial (Lens H, J, G) | **Customer-visible refund latency скрыта в hardening-спеке и противоречит waiver.** FR-1708 admission + T033/T051: каждый initial provider create (staff approve, web-cancel pre-cutoff, TG-cancel pre-cutoff) требует `account-scoped provider write-quiescence grant` (OWNER + Instance DevOps, two-person, TTL ≤24h) + fully paginated absence oracle ДО Stripe create. Это превращает канон 003 «pre-cutoff cancel → авто-рефанд» в «auto-admit + owner-gated execution»: деньги клиенту возвращаются только после ручного issuance grant'а владельцем. Сам механизм денег безопасен (TOCTOU против Dashboard-writers закрыт честно), но: (a) customer-facing последствие (latency refund'а) не stated ни в spec, ни в plan R-runabooks; (b) waiver v1.11 утверждает «не меняет продуктовую поверхность» — refund latency это продуктовая поверхность пилота; (c) альтернатива не взвешена в research: initial create под reconciliation-oracle alone (paginated absence + metadata-matched key + expected-attempt CAS + identity-match finality, который уже есть) с grant'ом только на retry/terminal-failure — двойной refund при initial create остаётся окном в секунды между reconcile и create, и для суммы pre-cutoff отмен (обычно ≤ цены одной услуги) этот риск может быть принят осознанно per-instance конфигом. | До T098: (1) добавить в spec/waiver явное признание «refunds are owner-gated, expected latency до issuance» ИЛИ принять fast-path альтернативу конфигом (`REFUND_INITIAL_CREATE_MODE=quiesced|reconciled`, default quiesced); (2) одно предложение в waiver Commercial Delta вместо «0». |
| Z2  | MEDIUM   | Zero-Downtime / Sequencing (Lens K, A) | **T090 — schema-affecting change, замаскированная под hygiene в «Wave B без DDL».** `MembershipPlans.title/description` сегодня `localized: true` (моя реализация 016; push создал locale-хранилище). T090 снимает `localized:true` — это ALTER с потерей localized-вариантов, выполнимый через push-recreate только пока БД пустая. Wave B идёт ПОСЛЕ Wave A gate, а Wave A gate открывает пилот: если к Wave B существует pilot-инстанс с данными, T090 без миграции нарушает Principle X и молча теряет ru/en заголовки планов. Plan line 51 «Wave B без DDL» и data-model Phase 2/4 N/A опираются на «dev/QA БД пересоздаются», что перестаёт быть верным после пилота. | Один из трёх: (a) перенести T090 в Wave A до go/no-go (localized не нужен для пилота); (b) оставить `localized:true` навсегда (дешевле, чем миграция); (c) явно прописать в T090 precondition «только при пустой pilot-БД + миграция в противном случае». Сейчас ни один вариант не выбран. |
| Z3  | MEDIUM   | Failure modes / Ops (Lens D, G) | **Money-алерты зависят от одного канона доставки (Resend).** R8 aging sweep, `refund-stuck`, `outbox-dead`, `payment-dispute` — всё email через Resend post-commit. Resend outage на несколько дней = все money-stuck сигналы невидимы при том, что именно эти сигналы — последняя линия защиты денег (barrier сохраняет деньги, но шум не доходит). При этом инфраструктура второго канала уже есть в дизайне: sealed Telegram outbox с OWNER chat. Research D-list не взвешивал fallback-канал. | В T057 `notifyOwners` добавить best-effort дублирование через существующий Telegram outbox (`enqueue(..., {trx})` post-commit) для типов `refund-stuck`/`payment-dispute`/`outbox-dead`, либо задокументировать в R8 «Resend outage = читать structured logs вручную» как принятый residual risk с SLI-компенсацией. |
| Z4  | LOW      | Governance / Lineage (Lens A) | В `reviews/` одновременно лежат superseded PASS-артефакты (analyze v1.9 PASS kilo-method, run #11 PASS) и заголовки spec/plan/tasks «run #13 / analyze v1.11 PENDING». Формально противоречия нет (файлы versioned), но смешение создаёт риск, что будущий читатель процитирует kilo-v1.9 PASS как текущее evidence v1.11 (аналитический файл прямо говорит «supersedes for v1.9 only», но глаз цепляется за `verdict: PASS`). | При T098 planning commit: перенести superseded ревью в `reviews/historical/` (или переименовать `analyze-v1.9.md`/`kilo-run11.md`) и оставить в `reviews/` только текущие gate-артефакты. |
| Z5  | LOW      | Contracts (Lens E) | CSRF-контракт «Origin должен совпадать, иначе 403 ORIGIN_FORBIDDEN» (contracts:13) не определяет поведение при ОТСУТСТВИИ заголовка Origin (server-to-server клиенты, monitoring probes, e2e-harness без browser context). Строгая трактовка (absent ≠ site → 403) ломает любые не-браузерные интеграции без предупреждения. | Одной строкой в contracts §1 зафиксировать: absent Origin → 403 (только браузерный трафик) либо allowlist-исключение для server-to-server с отдельным секретом. |

## Verifications (ground truth, не из текста аудита)

Автор 016-кода подтвердил по живым файлам главные утверждения `code-copilot.md` — это усиливает доверие к audit basis:

1. **Credits commit вне booking-транзакции**: `src/lib/memberships/settlement.ts:143` — `consumeCredits(payload, {...})` без `trx` (T031 закрывает).
2. **42703 на self-FK**: `src/lib/memberships/creditLedger.ts:74,78,79` — raw SQL на `grant_id`, тогда как Payload relationship `grantRef` пушит колонку `grant_ref_id` (T004 закрывает).
3. **Covered-booking умирает на holdSweep** (F-17 аудита): FULL_PREPAYMENT full coverage → `amountMinor=0` → PI skipped, но reservation остаётся HELD с hold TTL → release через 15 мин (T011 `CREDIT_COVERED` с `holdExpiresAt: null` закрывает).
4. **`me` planTitle сломан**: depth-1 не поднимает plan (T041 закрывает); мёртвый `payload.find plan-versions` запрос в loader (T031 «удалить мёртвый запрос» закрывает).

Ни один из закрытых ранее контуров (008 hardening, 016 antigravity 13/13) не регрессирует в дизайне 017; конфликтов с 014/003 канонами в FR-текстах не найдено (OUT_CALL cash-prepaid отклонение вынесено в BL-1701 честно).

## Commercial / business plan notes

- Plans loaded: `undreplans/docs/projects/undreseller/undreseller-business-plan.md` v2.8.0; waiver `business-plan-waiver.md` (VII-B.5) присутствует и обоснован.
- Focus laws / SKU floors checked: чеки лестницы не меняются; 0 новых зависимостей; Wave 2 подписок честно вне скоупа.
- Drift: **one nuance** — см. Z1: waiver «0 commercial delta» неточен в части customer-visible refund latency (сам механизм денег не меняет SKU/цены; меняет поведение пилота для клиентов).

## Alternative approaches considered

- Z1 fast-path (reconciliation-only initial create) — описано в finding; единственная G-находка, достойная взвешивания.
- Z3 Telegram-outbox fallback для alerts — инфраструктура существует, дублирование дёшево.
- Иных «других путей» уровня дизайна не найдено: выбор N-1 compatibility image vs feature-flag kill-switch уже взвешен в Complexity Tracking корректно (старый image ломается на `grant_ref_id` — backport неизбежен).

## VERDICT

```yaml
verdict: PASS
reviewer: zcode
reviewed_at: 2026-11-29T09:20:00+04:00
commit: 814a55bf06830dfd77c227bdb84da95db3392577
critical_count: 0
high_count: 0
medium_count: 3
low_count: 2
```

**Snapshot tag**: не создан намеренно — артефакты 017 uncommitted, тег на HEAD `814a55b` сместил бы привязку; planning commit/stage tags принадлежат T098 (Phase 0, внешний владелец). Настоящее ревью идёт в зачёт recognized external PASS **после** его SHA-binding в T098 (провайдер `zcode` ≠ copilot; вместе с qoder v1.11 при её PASS даёт требуемые ≥2). Для закрытия: Z1 требует решения владельца до T098 (документ-фикс или конфиг-фикс), Z2/Z3 — design-note fix, Z4/Z5 — polish при T098/T073.
