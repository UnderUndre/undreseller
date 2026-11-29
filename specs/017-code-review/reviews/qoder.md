# SpecKit Review: 017-code-review v1.9

**Reviewer**: qoder  
**Reviewed at**: 2026-11-28T15:36:29+04:00  
**Commit**: `814a55bf06830dfd77c227bdb84da95db3392577`  
**Artifacts reviewed**: `spec.md` v1.9, `plan.md` v1.5, `tasks.md` T001–T098, `data-model.md` v1.9, `contracts/remediation-contracts.md` v1.9, `research.md` D1–D38, `quickstart.md` v1.9, `requirements-audit.md` run #11 PASS, `reviews/analyze.md` v1.9 PASS, `reviews/kilo.md` K1–K7, `qa/{preliminary-rtm,rtm-matrix,test-cases,uat-scenarios,regression-suite}.md`, `checklists/requirements.md`, `business-plan-waiver.md`, `.specify/memory/constitution.md` v1.10.1.

## Summary

Денежная/кредитная модель, Expand-only схема и retention-контур остаются зрелыми и внутренне согласованными; K5–K7 закрыты. Однако K1 и K2 закрыты лишь декларативно, K3/K4 не доведены до AC/QA, а retry рефанда содержит новый HIGH: повтор с тем же Stripe idempotency key возвращает сохранённый ответ и не может создать новый refund после definitive failure. Найдено 3 HIGH и 2 MEDIUM content findings; implementation следует заблокировать до ревизии.

## Findings

| ID | Severity | Area | Finding | Recommendation |
| --- | --- | --- | --- | --- |
| F1 | HIGH | Refund retry / provider semantics | `spec.md:258`, `tasks.md:52`, `research.md:234` и `qa/test-cases.md:1387` требуют после definitive `failed/canceled` повторно вызвать Stripe с тем же `refund-<orderId>`. Stripe API v1 сохраняет status/body первого запроса и повтор с тем же ключом возвращает сохранённый ответ, включая `500`; поэтому retry не создаст новый refund, а вернёт прежний failed/pending result. TC-017-335 закрепляет недостижимый happy path. См. [Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests). | Сохранить durable attempt/job barrier, но ввести retry generation и новый idempotency key только после authoritative terminal absence/no-pending evidence; либо явно доказать prune старого ключа перед повтором. Обновить FR-1708, NFR-1703/N-1 handler и TC-017-335. |
| F2 | HIGH | K1 / refund aging operations | `spec.md:295` нормирует bounded idempotent aging sweep, `plan.md:228` даёт R8, но `tasks.md:97` (T057) реализует только `notifyOwners`, а `tasks.md:101` (T061) — только тест. Нет задачи реализации, регистрации и расписания самого sweep. Порог не имеет временного якоря, а `refund_failed` одновременно описывается как terminal outcome и как состояние «без terminal outcome». В `qa/rtm-matrix.md:39` и `qa/test-cases.md` нет TC для crash/exhaustion/threshold sweep. `requirements-audit.md:118` ошибочно считает K1 закрытым в design/QA. | В существующие T057/T061 добавить реализацию/регистрацию/schedule sweep; определить anchor (admission/job/state-entry timestamp) и точный terminal predicate; добавить TC BVA порога, crash/exhausted job, повторный sweep и неизменность order/barrier. |
| F3 | HIGH | K2 / bounded-map live windows | `spec.md:281` запрещает сброс живых окон, но `qa/test-cases.md:1096` (TC-017-257) при 10 001 ключе в том же фиксированном окне требует вытеснить живой ключ №1. `contracts/remediation-contracts.md:271` всё ещё определяет `setBounded` как oldest eviction, `research.md:100` содержит логически невозможный fallback «live eviction + тест, что flood не сбрасывает активный ключ». При заполнении карты живыми окнами hard cap и no-reset несовместимы без явного overflow behavior. `qa/rtm-matrix.md:127` делает TC-257 F/B якорем US5-AC2. | Выбрать per-key TTL buckets с заданным overflow либо expired-only eviction + fail-closed для нового ключа при полной живой карте. Синхронизировать FR/contracts/research/TC-257 и добавить обязательный negative «чужой flood не сбрасывает активное окно». |
| F4 | MEDIUM | K3 / proxy trust boundary | Normative FR (`spec.md:281`) и T073 (`tasks.md:135`) требуют proxy overwrite + negative test, но `spec.md:159` (US5-AC1) всё ещё говорит о right-most hop, **appended** proxy; `spec.md:210`, `spec.md:319`, `spec.md:376` оставляют deploy/kill gate только для Cloudflare. `qa/test-cases.md:1059` проверяет append semantics, а `qa/test-cases.md:1428` — только Cloudflare probe; proxy pass-through negative отсутствует. `requirements-audit.md:120` объявляет K3 закрытым. | Синхронизировать US5-AC1, EDGE-20, Kill Criteria, SC-005, RTM и QA: versioned overwrite config, proxy pass-through negative и блокирующий deploy precondition. |
| F5 | MEDIUM | K4 / N-1 behavioral parity | `spec.md:220` (EDGE-29), `research.md:199` и `tasks.md:132` (T070) требуют общий fixture matrix против N и N-1 с идентичными ledger/marker/attempt/job/Stripe-effect outcomes. Однако `qa/test-cases.md:1476` (TC-017-364) остаётся односторонним N-created replay; `qa/uat-scenarios.md:28` и `qa/rtm-matrix.md:172` также не содержат parity oracle. `requirements-audit.md:121` ошибочно считает K4 закрытым в design/QA. | Расширить TC-017-364/UAT-001/RTM общим fixture matrix и точным сравнением результатов N vs compatibility image, включая оба webhook/worker commit orders и retry-generation semantics. |

## K1–K7 closure recheck

| Finding | Result | Evidence / boundary |
| --- | --- | --- |
| K1 | **OPEN — F2** | Alert type, R8 и test task есть; реализация/schedule/anchor/TC sweep отсутствуют. |
| K2 | **OPEN — F3** | Normative no-reset есть, но contracts/QA/RTM сохраняют live eviction. |
| K3 | **PARTIAL — F4** | FR/T073 исправлены; AC/Edge/Kill/SC/QA не синхронизированы. |
| K4 | **PARTIAL — F5** | EDGE/T070 исправлены; QA/UAT/RTM parity oracle отсутствует. |
| K5 | **CLOSED** | `MAX_COMPOSITE_MIN = 480`: `spec.md:287`, `data-model.md:296`, `research.md:159`. |
| K6 | **CLOSED** | Terminal `approve → ALREADY_RESOLVED`: `spec.md:244`, `data-model.md:212`, contracts §3, T026. |
| K7 | **CLOSED** | Permanent-additive `order-refund`, `down()` не удаляет label: `data-model.md:134`, `research.md:159`, T007/TC-017-368. |

## Commercial / business plan notes

- Plans loaded: `business-plan-waiver.md` (Constitution VII-B.5; BP v2.8.0).
- Focus laws / SKU floors checked: no new SKU, price, packaging, payment provider, brand surface or runtime dependency.
- Drift: none. Waiver remains justified.

## Alternative approaches considered

- K2: fail-closed overflow при полной живой карте против per-key TTL buckets; оба требуют явного overflow contract.
- F1: новый retry-generation/key против ожидания доказанного Stripe key prune; первый вариант даёт управляемый recovery без ослабления attempt barrier.
- K1: scheduled sweep против event-driven alarm на job exhaustion; scheduled sweep нужен как страховка для потерянного/crashed job.

## Verification and governance notes

- Независимо пересчитаны: **35 requirements (28 FR + 7 NFR), 50 AC (4/15/9/9/10/3), 34 Edge Cases, 386 уникальных непрерывных TC, 98 tasks**.
- Dependency Graph: **157 уникальных рёбер, 0 cycles, 0 undefined refs, 0 orphans**.
- SHA-256 spec/plan/tasks/data-model/contracts/research/quickstart/waiver/checklist совпадают с fingerprints requirements-audit run #11 и analyze v1.9.
- QA metadata подтверждены; structural mappings не являются execution evidence.
- Governance **PENDING отдельно**: T098 immutable planning SHA/stage tags/≥2 recognized external PASS; T096/T097 UAT/signoff; T070/T073 rollback/restore/origin evidence. `qoder` не является recognized external provider по Constitution VI.
- Source/tests/git не изменялись и не запускались. Snapshot/tag не создавался: пользователь запретил git-операции. Изменён только этот review-файл.

## VERDICT

```yaml
verdict: HIGH
reviewer: qoder
reviewed_at: 2026-11-28T15:36:29+04:00
commit: 814a55bf06830dfd77c227bdb84da95db3392577
critical_count: 0
high_count: 3
medium_count: 2
low_count: 0
```

**Итог**: content verdict — **HIGH**. K5–K7 закрыты; K1/K2 открыты, K3/K4 частичны, плюс новый HIGH в Stripe retry semantics. `/speckit.implement` остаётся заблокирован независимо от отдельного governance gate T098.
