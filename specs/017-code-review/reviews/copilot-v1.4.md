# SpecKit Recheck: 017-code-review v1.4

**Reviewer**: copilot (AI assistant using Copilot SDK in VS Code)  
**Reviewed at**: 2026-11-27T13:03:56+04:00  
**Baseline commit**: `814a55bf06830dfd77c227bdb84da95db3392577`  
**Snapshot**: рабочее дерево, spec v1.4 / plan v1.1 / T001–T098; артефакты не входят в baseline commit.  
**Independence**: повторная проверка Copilot, участвовавшего в подготовке v1.3; не считать дополнительным независимым внешним PASS для T098.

## Summary

**HIGH: 0 CRITICAL, 3 HIGH, 1 MEDIUM.** Формальные счётчики QA и ссылки подтверждены, но они не доказывают корректность жизненного цикла денег, отката и подтверждения действий в Telegram. Заявленные PASS requirements-audit run #5 и analyze не закрывают перечисленные ниже содержательные замечания.

Основные артефакты: [spec.md](../spec.md), [plan.md](../plan.md), [tasks.md](../tasks.md), [data-model.md](../data-model.md), [contracts](../contracts/remediation-contracts.md), [research.md](../research.md), [quickstart.md](../quickstart.md), [QA](../qa/test-cases.md), [RTM](../qa/rtm-matrix.md), [constitution](../../../.specify/memory/constitution.md), [business-plan-waiver.md](../business-plan-waiver.md). Исторический [Qoder review](./qoder.md) использован как перечень ранее обсуждавшихся решений, а не как доказательство текущего состояния.

Старый [copilot.md](./copilot.md) сохранён: на его исторические findings ссылаются предыдущие этапы. Поэтому текущий результат записан отдельно, без перезаписи истории и без правки спецификации.

## Findings

### R1 — HIGH — выбранный rollback image не удовлетворяет собственному ledger smoke

**Основания:** [tasks.md](../tasks.md):129 (T070) требует «проверенный pre-017 image tag»; [test-cases.md](../qa/test-cases.md):1396 (TC-017-347) требует после отката «restore/consume/expiry без `42703`». При этом SQL baseline [creditLedger.ts](../../../src/lib/memberships/creditLedger.ts):74–83,102 использует `grant_id`, а новая схема стандартизирована на `grant_ref_id`.

**Контрпример:** развернуть N на новой схеме, затем вернуть приложение из неизменённого pre-017 commit. Старый raw SQL обращается к отсутствующей колонке `grant_id`. Сохранение Payload `grantRef` обеспечивает ORM-совместимость, но не исправляет SQL старого image.

**Последствие:** заявленный источник rollback несовместим с обязательным денежным smoke. Это противоречие схемы и выбранного образа, а не замечание об отсутствии ещё не выполненного deployment drill.

**Исправление:** определить compatibility baseline с необходимым backport, его состав, неизменяемый image digest и отдельную задачу подготовки. Затем проверять N → compatibility baseline. Не считать сборку исходного pre-017 commit достаточным rollback.

### R2 — HIGH — полный refund не определяет терминальность покупки пакета

**Основания:** [data-model.md](../data-model.md):128 отзывает существующий grant по `source_ref = order:<pi>`, отменяет membership и сжигает текущий неиспользованный остаток. [tasks.md](../tasks.md):60 сохраняет обязательный restore в живой исходный лот либо standalone restore-лот. Модель доступного баланса [data-model.md](../data-model.md):83–84 опирается на остаток и срок лота, а не на терминальный признак отозванной покупки.

**Основной контрпример:** пакет дал 5 визитов; две будущие брони потребили 2; полный refund сжёг оставшиеся 3 и отменил membership. Позднее отмена этих броней до cutoff возвращает ещё 2 визита:

```text
grant 5 - consume 2 - refund-expire 3 + restore 2 = available 2
```

Повтор refund объявлен no-op. Отмена membership сама по себе не исключает эти лоты из баланса: при другом активном visits-членстве B, покрывающем ту же услугу, [settlement.ts](../../../src/lib/memberships/settlement.ts):135–150 использует доступный баланс клиента. [creditLedger.ts](../../../src/lib/memberships/creditLedger.ts):142–154 выбирает лоты по `lotBalanceSql(input.clientId)`, без фильтра по membership B. Поэтому возвращённые визиты A могут расходоваться через B, даже если собственный остаток B уже исчерпан.

**Связанный порядок событий — пробел контракта, не доказанная неизбежная выдача:** refund приходит до обоих fulfillment-событий; grant/membership ещё нет. Общее требование order-tolerance уже есть в FR-1704 ([spec.md](../spec.md):215), а missing/invalid PI правильно отклоняется в FR-1705/T016/T020 ([spec.md](../spec.md):216, [tasks.md](../tasks.md):43–44). Однако T017 ([tasks.md](../tasks.md):45) требует найти пакет по ещё отсутствующему grant и не определяет исход такого поиска: retry без ACK, durable revocation marker или reconciliation. Поздняя выдача станет возможной, **если** unmatched refund будет ACK-нут без сохраняемого запрета. Эту ветку следует определить явно; основной HIGH основан на restore-контрпримере выше.

**Последствие:** после полного возврата денег визиты отозванного пакета могут снова стать расходуемыми; ранний refund также требует отдельного терминального оракула.

**Исправление:** сохранять durable refund/revocation-факт по canonical PI независимо от наличия grant; проверять его при fulfillment и restore всех потомков покупки. Явно определить судьбу credits из отменённых броней, оплаченных отозванным пакетом. Добавить обе последовательности и идемпотентные повторы в QA. Не ограничиваться `membership.status = canceled`.

### R3 — HIGH — rollback Telegram inbox не откатывает двухшаговый барьер

**Основания:** [tasks.md](../tasks.md):88 требует rollback inbox claim + `5xx` при сбое; строка 90 меняет ключ барьера, добавляя `chatId`. Сам барьер в [staffAuth.ts](../../../src/lib/telegram/staffAuth.ts):48–60 остаётся изменяемым `Map`, не включённым в транзакцию, и не получает идентификатор update.

**Контрпример:**

1. Одно физическое нажатие Reject с `update_id=9001` вооружает Map.
2. COMMIT inbox-транзакции завершается ошибкой; claim откатывается, ответ — `5xx`.
3. Telegram повторяет тот же `9001` в пределах 30 секунд.
4. Map считает повтор вторым нажатием и разрешает действие.

**Последствие:** claim+handler transaction не гарантирует два независимых нажатия для деструктивного действия. Тест failure-after-claim недостаточен, если он не моделирует сбой после изменения барьера или во время COMMIT.

**Исправление:** связать подтверждение с двумя разными update и согласовать его состояние с фиксацией транзакции. Добавить тест «barrier armed → COMMIT failure → retry same update» и проверить, что retry не подтверждает действие.

**Изолированная проверка текущей функции:** выполнена ревьюером, exit 0. Из файла извлечена функция и запущена с отдельным Map; БД и webhook не запускались. Средняя строка stdout описывает моделируемый rollback, а не результат реального SQL COMMIT.

```powershell
Set-Location 'C:\Users\Admin\Documents\Repos\UnderUndre\repos\undreseller'; @'
const fs = require('fs');
const vm = require('vm');
const text = fs.readFileSync('src/lib/telegram/staffAuth.ts', 'utf8');
const fn = text.match(/export function awaitConfirmBarrier[\s\S]*?\n\}/)[0].replace('export ', '').replace('(key: string, now = Date.now()): BarrierVerdict', '(key, now = Date.now())');
const scenario = `const barriers = new Map(); const BARRIER_WINDOW_MS = 30000; ${fn}
const key = 's:reject:123:staffA';
console.log('First delivery of update 9001:', awaitConfirmBarrier(key, 1000));
console.log('DB COMMIT fails; inbox claim rolls back; in-memory barrier unchanged');
console.log('Retry of same update 9001:', awaitConfirmBarrier(key, 1001));`;
vm.runInNewContext(scenario, {console});
'@ | node -
```

```text
First delivery of update 9001: REQUIRES_CONFIRMATION
DB COMMIT fails; inbox claim rolls back; in-memory barrier unchanged
Retry of same update 9001: CONFIRMED
```

Условие подтверждения в [staffAuth.ts](../../../src/lib/telegram/staffAuth.ts):53–60 — `armedUntil && now <= armedUntil`; оно не различает update. Контрпример требует сохранения процесса/Map после rollback и повторной доставки того же update в пределах окна.

### R4 — MEDIUM — TC-017-096 требует increment generation не в той операции

**Основания:** [test-cases.md](../qa/test-cases.md):498 задаёт snapshot `restoreGeneration = 0` после уже выполненного late-consume; строки 499–501 выполняют отмену и требуют поколение 1 / ключ `g1`. Но [spec.md](../spec.md):222 (FR-1709) увеличивает поколение при late re-consume; restore только читает сохранённое значение.

**Контрпример:** реализация по FR-1709 получает generation 0 и использует `g0`. При наличии первичного restore запись дедуплицируется вместо требуемого TC возврата двух визитов.

**Последствие:** oracle либо отклоняет правильную реализацию, либо провоцирует перенос increment в отмену.

**Исправление:** построить предусловие настоящим late-consume; ещё до отмены проверить сохранённое поколение 1 и актуальные lots. Отмена должна использовать `g1`, не увеличивая generation.

## Что из прошлого ревью действительно закрыто

На уровне проектирования, не выполнения будущих acceptance-тестов:

- F4: composite/privacy в Wave A; production pilot запрещён до полного gate.
- F6/F7/F8: missing PI не выдаёт пакет; SAVEPOINT + настоящий `23P01`; audited refund retry с прежним Stripe idempotency key.
- F11/F12: только current plan version в публичных reads; `chatRef` и его retention.
- F14/F15/F16/F21: защищённый E2E POST, origin-lock probe, денежные owner alerts и атомарный throttle.
- F19/F20/F22: lease-token CAS, keyset expiry, backup retention/prune и post-restore purge.

Не считать окончательно закрытыми F5/F13 (R1), F9 (R2), F10 (R3). Durable generation определён, но oracle требует R4. Governance F1–F3 описан; execution evidence остаётся pending отдельно от содержательных findings.

## Verification and limitations

- Документный парсер: **355** уникальных непрерывных TC, **0** ошибок формата; новая запись Technique в строках QR поддержана в session-only парсере.
- Счётчики непосредственно из актуальной спеки: **35** FR/NFR, **39** AC, **26** Edge Cases; у всех есть ссылки на TC.
- Тиры: Smoke 36 / Sanity 154 / Regression 151 / Extended 14.
- Negative + Boundary + Security: **254/355 = 71.5%**.
- Задачи: **98** уникальных ID, T001–T098. Явный граф зависимостей: 146 рёбер, циклов нет.
- Ссылки RTM на TC существуют; проверенные 17 локальных Markdown-ссылок разрешаются.
- Найдены 22 вторичные связи RTM → TC без обратной метки в Traceability самого TC. Это редакционное расхождение метаданных, не дополнительный содержательный finding и не доказательство отсутствия сценария.
- Денежные контрпримеры и rollback сопоставлены со спецификацией и текущим кодом. Полный PostgreSQL/Stripe/Telegram integration suite, миграции и deployment drills **не запускались**; это review проектных контрактов, не подтверждение готовности реализации.

### Working-tree fingerprints (SHA-256)

Проверенные файлы не изменились во время ревью. Эти хеши фиксируют объект проверки, но не заменяют immutable commit / stage tags / внешние reviews по T098.

| File | SHA-256 |
| --- | --- |
| spec.md | `C55E80B92EA9AB1370055E5890B623C6A0CC60CF5C2393AFEE8EC3FB95CF109F` |
| plan.md | `F23CE0E43CBB6B077EBE0FF9E9622FF3DA375EC480515CF9051415AB7DF43399` |
| tasks.md | `F92A75DC994B46BAF4B78DBB77B793459C9CE6575279C07598994029A61ADEE4` |
| qa/test-cases.md | `1160B4B046B15DC4E747CC5DE7EF36D97E6611D9F940084615DECCA026E62842` |

## Commercial / business plan notes

Коммерческий scope по [waiver](../business-plan-waiver.md) не расширен. Замечания касаются существующих денежных инвариантов, безопасности подтверждения и возможности отката, а не добавления продуктовых функций.

## VERDICT

```yaml
verdict: HIGH
reviewer: copilot
reviewed_at: 2026-11-27T13:03:56+04:00
commit: 814a55bf06830dfd77c227bdb84da95db3392577
artifact_scope: uncommitted-working-tree-v1.4
independent_gate_evidence: false
critical_count: 0
high_count: 3
medium_count: 1
low_count: 0
```

До реализации следует закрыть R1–R4 и повторить содержательное ревью. Даже после их закрытия остаются самостоятельные governance-требования T098; этот отчёт не является вторым внешним PASS.

## v1.5 remediation follow-up (2026-11-27)

The planning artifacts now contain proposed design changes for all four findings:

- **R1**: T070/TC-017-347 require a compatibility backport image (not the unchanged pre-017 image), with immutable digest and rollback smoke.
- **R2**: FR-1704/1705 define a PI-scoped durable full-refund marker, late-fulfillment no-op, and restore+expire treatment for revoked package visits; TC-017-356/357/360/361 cover ordering, restore and serialization.
- **R3**: FR-1719/T053 define a DB-backed confirmation row requiring distinct update IDs in the inbox transaction; TC-017-358/359 exercise commit failures.
- **R4**: TC-017-064/096 now model the actual `g0` initial restore → late re-consume generation `0→1` → `g1` subsequent restore, with no increment on cancellation.

This is a documentation remediation status only. The QA parser has since verified v1.5 coverage (361 contiguous test IDs, 0 parser errors); the v1.5 requirements audit/analyze, implementation tests, rollback rehearsal and independent re-review remain pending. The original v1.4 verdict and fingerprints above remain historical and unchanged.
