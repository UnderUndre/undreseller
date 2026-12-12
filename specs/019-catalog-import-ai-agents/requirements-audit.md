# Requirements Audit Report: 019-catalog-import-ai-agents

- **Standard**: ISO/IEC/IEEE 29148:2018 (Clauses 5.2.5 & 5.2.6)
- **Status**: PASS
- **Audit Date**: 2026-12-12
- **Specification Audited**: `specs/019-catalog-import-ai-agents/spec.md` (post-Clarify Session `2026-12-12`, 5/5 clarifications encoded)
- **Business Plan Hook**: `Business plan: unchanged` (governed by `specs/019-catalog-import-ai-agents/business-plan-waiver.md`)

---

### 1. Стоп-слова и неквантованные метрики (Гейт 1: Verifiability & Quantization)

- **Обнаружено нарушений в FR/NFR**: **0**
- Все 18 функциональных требований (`FR-019-01` .. `FR-019-18`) имеют детерминированные pass/fail критерии (коды HTTP `200`/`202`/`400`/`401`/`403`/`409`/`413`/`429`/`503`, CLI exit-коды `0`/`2`/`3`/`4`/`5`, точные граничные условия полей и перечень из ровно 6 MCP-инструментов).
- Все 10 нефункциональных требований (`NFR-019-01` .. `NFR-019-10`) квантованы числовыми метриками (`<= 500 MB` RSS, `<= 10 MB` / target `<= 0.2 MB` transient heap, p95/p99 задержки в мс, `>= 25 rows / 30s`, `<= 7,200` MCP токенов, `<= 900` `SKILL.md` токенов, `0 High / 0 Critical` `pnpm audit`, `<= 30 s` DDL, WCAG 2.1 AA `>= 4.5:1`).
- *Примечание (non-blocking)*: слово `secure` встречается в описательных сводках раздела 3.1 (строка 75) и цели `US5` (строка 142), но оба места полностью формализованы и квантованы в соответствующих `FR-019-05`, `FR-019-13` и `NFR-019-04`.

---

### 2. Матрица конфликтов (Гейт 2: Consistency Cross-Check)

| ID 1 | ID 2 | Суть потенциального конфликта | Статус / Разрешение |
| :--- | :--- | :---------------------------- | :------------------ |
| `FR-019-04` (step 4) | `FR-019-04` (step 8) | Каталожные мутации требуют `overrideAccess: false` + `user: actorUser`, тогда как запись в `AuditEvents` требует `overrideAccess: true` (`AuditEvents.access.create = () => false`). | **Разрешён** — в `FR-019-04` явно разделены каталог/расписание (`overrideAccess: false`) и append-only `AuditEvents` (`overrideAccess: true` внутри доменного сервиса). |
| `FR-019-04` (`apply`) | `FR-019-04` / `FR-019-05` (`publishBatch`) | `apply()` запрещает прямую публикацию (`_status: 'draft'`, `Resources.active: false`), тогда как `publishBatch()` переводит батч в live. | **Разрешён** — `publishBatch` закрыт fail-closed (`403 SESSION_REQUIRED_FOR_PUBLISH`) для API-ключей, CLI, MCP и Telegram; вызывается только человеком в браузерной `OWNER` session-cookie. |
| `FR-019-04` (`rollback`) | `FR-019-18` (No hard delete) | Откат батча удаляет новые строки, тогда как `FR-019-18` запрещает hard delete. | **Разрешён** — `rollback` удаляет только созданные этим батчем строки без ссылок из `SlotReservations`/`Orders`; связанные строки переводятся обратно в `_status: 'draft'` / `active: false` с `partialRollbackWarning`. |
| `FR-019-02` / `FR-019-09` | `FR-019-18` | `plan()` читает `SlotReservations` для предупреждений `EXISTING_RESERVATIONS_CONFLICT`, тогда как `FR-019-18` изолирует операционные таблицы. | **Разрешён** — `FR-019-18` явно допускает строго read-only агрегатные проверки `SlotReservations`/`Orders` без мутаций и без возврата PII. |
| `FR-019-06` (Web UI) | `FR-019-15` (Telegram Wave 2) | Запрет серверного DOM-парсинга `.xlsx` в Web UI vs приём `.xlsx` в Telegram Staff Bot. | **Разрешён** — разные Trust Zone 2 границы: браузерный визард парсит `.xlsx` на клиенте и шлёт 25-строчный JSONL; серверный `.xlsx` из Telegram (Wave 2) защищён жёстким ZIP-bomb/macro гардом (`<= 5 MB` / `25 MB` / `20:1` / `<= 2,000` строк / `PK\x03\x04` / no `.xlsm`). |
| `FR-019-01` / `8.1` | `FR-019-04` | 90-дневная очистка `stagedPlanJson` vs бессрочный аудит. | **Разрешён** — обнуляется только `stagedPlanJson` терминальных батчей; `planSummaryJson` и append-only `AuditEvents` сохраняются. |
| `FR-019-05` (`Users.useAPIKey`) | `FR-019-18` (`Users` isolation) | Включение API-ключей на `Users` vs изоляция `Users` от импорта. | **Разрешён** — управление API-ключами ограничено `adminOnlyFieldAccess` (`OWNER`-only); импорт читает `Users` только для проверки `actorUser`. |

- **Неразрешённых логических конфликтов**: **0**

---

### 3. Анализ полноты и однозначности (Гейты 3 & 4: Completeness & Unambiguity)

- **Boundary Conditions (`N=0 / N=1 / N=MAX`)**: **ДА** (`N=0` → `400 EMPTY_IMPORT_PLAN`; `N=1..2,000` / `<= 5 MB` JSONL → `N>2,000` или `>5 MB` → `413 BATCH_LIMIT_EXCEEDED`; MCP inline `<= 50`, body `<= 256 KB`; Telegram photo `<= 10 MB`, `.xlsx <= 5 MB`; `imageUrl <= 5 MB`).
- **Concurrency, Races, Idempotency & Rate Limits**: **ДА** (`UNIQUE(idempotencyKey)`, `pg_advisory_xact_lock`, single-flight `409 IMPORT_IN_PROGRESS`, 10-состояний FSM в `FR-019-01` и `8.1`, rate limits `10/60s` и `30/60s` → `429 + Retry-After`).
- **Fallback-стратегии**: **ДА** (отсутствие `LOCAL_LLM_BASE_URL`, сбой схемы `gemma-4-e2b` с 1 retry + изоляция чанка, выключенный MCP, обход `#16091` через выделенный Bulk Editor).
- **UI состояния (Empty / Loading / Error) & A11y**: **ДА** (`NFR-019-09` — WCAG 2.1 AA, клавиатурная навигация, `ru`/`en`, явные состояния пустого списка, прогресса `processedRows / totalRows` и построчных ошибок).
- **Бизнес-KPI (`Before → After`), Ownership и External Completion Signal**: **ДА** (раздел `9.2`: владелец `OWNER`, завершение онбординга по зелёному Readiness Widget + живым слотам `GET /api/availability`, KPI `120–240 мин → <= 15 мин`; внешние вендорские бенчмарки честно маркированы `[HEURISTIC]` `[UNRELIABLE: LEVEL 3]`).
- **Единый словарь терминов (Гейт 4)**: **ДА** (раздел 1 Definitions; все слаги коллекций и полей сверены с `src/`).
- **Рекомендации для `/speckit.plan` (non-blocking)**:
  1. При проектировании Wave 2 зафиксировать, что `/api/admin/catalog/stage` (для `stagedFileId` в `catalog_plan_import`) наследует те же границы `<= 2,000` строк / `<= 5 MB` и rate-limit `10/60s`.
  2. Закрыть pre-implementation Gate 1 (`payloadcms/payload#16091` на `3.93.0`) на этапе `research.md` в `/speckit.plan`.

---

### 4. Итоговый статус гейта

- **Нарушений по Гейту 1 (Verifiability)**: `0`
- **Нарушений по Гейту 2 (Consistency)**: `0`
- **Нарушений по Гейту 3 (Completeness)**: `0`
- **Нарушений по Гейту 4 (Unambiguity)**: `0`
- **GATE VERDICT**: **PASS** (переход к `/speckit.plan` для Wave 1 MVP разрешён)
