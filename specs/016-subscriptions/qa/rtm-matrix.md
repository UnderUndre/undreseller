# Requirements & Risk Traceability Matrix (RTM) — 016-subscriptions

**ISO/IEC/IEEE 29119-3 · Constitution XII.2** · **Date**: 2026-11-22 · **Depth scaling**: Risk ≥20 → DT + ST + Exploratory Charter + UAT (полный набор)

| Req ID | Суть | Impact | Prob | Risk Score | Test Tier | Test Cases | Task | Implementation PR | Defect IDs |
| :--- | :--- | :---: | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| FR-1601 | Схема 5 коллекций + 2 nullable-колонки, Expand-only | 4 | 3 | 12 (Med) | Sanity + Migration | TC-016-001..002 | T003, T004 | [PENDING] | — |
| FR-1602 | Veto-клетка discount+package | 3 | 1 | 3 (Low) | Sanity | TC-016-003 | T007, T010 | [PENDING] | — |
| FR-1603 | RBAC планов (OWNER/PERFORMER/OPERATOR) | 4 | 3 | 12 (Med) | Smoke + Regression | TC-016-004..006 | T008, T010 | [PENDING] | — |
| FR-1604 | Витрина + покупка пакета, auth-client | 3 | 2 | 6 (Med) | Smoke | TC-016-007..008 | T011, T012, T014 | [PENDING] | — |
| FR-1605 | CreditLedger транзакционность/идемпотентность/lock | 5 | 4 | **20 (High)** | Smoke + Regression + Exploratory | TC-016-009..012 | T005 | [PENDING] | — |
| FR-1606 | Settlement engine (единый, best-of, снапшот) | 5 | 4 | **20 (High)** | Smoke + Regression + Exploratory | TC-016-013..016 | T006, T023 | [PENDING] | — |
| FR-1607 | Booking-интеграция (chargeable subset, consume/restore/no-show) | 5 | 3 | **15 (High)** | Smoke + Regression | TC-016-017..020 | T015, T016, T018 | [PENDING] | — |
| FR-1608 | Shop-интеграция (покрытие заказов, refund→restore) | 4 | 3 | 12 (Med) | Smoke | TC-016-021..022 | T017, T018 | [PENDING] | — |
| FR-1609 | Баланс клиента (кабинет, ledger history) | 3 | 2 | 6 (Med) | Sanity | TC-016-023 | T013 | [PENDING] | — |
| FR-1610 | Expiry cron (UTC, батчи, pre-expiry notify) | 3 | 3 | 9 (Med) | Smoke (BVA) | TC-016-024..025 | T026, T028 | [PENDING] | — |
| FR-1611 | Покупка подписки (Checkout, 23h, Price-синк, consent) | 4 | 3 | 12 (Med) | Smoke (ST) | TC-016-026..027 | T019, T022 | [PENDING] | — |
| FR-1612 | Webhooks (7 событий, грант на invoice.paid, зеркало) | 5 | 4 | **20 (High)** | Smoke + Regression + Exploratory | TC-016-028..032 | T020, T022 | [PENDING] | — |
| FR-1613 | Discount-членство (best-of, minTerm, discountAppliesFromPeriod) | 4 | 3 | 12 (Med) | Smoke (DT) | TC-016-033..034 | T023, T025 | [PENDING] | — |
| FR-1614 | Пауза/отмена (pause_collection, cancel parity, notice) | 4 | 3 | 12 (Med) | Smoke (ST) | TC-016-035..036 | T024, T025 | [PENDING] | — |
| FR-1615 | Напоминания (7d) + dunning | 3 | 2 | 6 (Med) | Sanity | TC-016-037 | T027, T028 | [PENDING] | — |
| FR-1616 | Компат 007/013/004 + GDPR каскад | 4 | 2 | 8 (Med) | Regression | TC-016-038 | T031 | [PENDING] | — |
| NFR-1601 | Zero Regression (≥232 int, e2e 015) | 5 | 2 | 10 (Med) | Regression | RS-1 | все | [PENDING] | — |
| NFR-1602 | Zero New Dependencies | 4 | 1 | 4 (Low) | Static | RS-2 | T001 | [PENDING] | — |
| NFR-1603 | Settlement ≤2 SQL, p95 ≤20 ms | 4 | 2 | 8 (Med) | Perf | TC-016-039 | T033 | [PENDING] | — |
| NFR-1604 | Expand-only идемпотентный up/down | 4 | 2 | 8 (Med) | Migration smoke | TC-016-002 | T004 | [PENDING] | — |
| NFR-1605 | Fail-closed (settlement-отказы ДО PaymentIntent) | 5 | 3 | **15 (High)** | Negative | TC-016-040 | T018, T006 | [PENDING] | — |
| NFR-1606 | Webhook security (подпись/replay/без PII в логах) | 5 | 3 | **15 (High)** | Negative/Security | TC-016-041..042 | T020, T030 | [PENDING] | — |
| NFR-1607 | i18n ru/en | 2 | 2 | 4 (Low) | Static | RS-3 | T035 | [PENDING] | — |
| NFR-1608 | GDPR: ledger без PII, purge каскад | 4 | 2 | 8 (Med) | Regression | TC-016-038 | T031 | [PENDING] | — |
| NFR-1609 | Money-канон без правок (assertProviderAmountMatch и др.) | 5 | 2 | 10 (Med) | Golden-path regression | TC-016-043 | T015, T018 | [PENDING] | — |
| NFR-1610 | Legal-конверт W2 (consent/parity/reminder/notice) | 4 | 3 | 12 (Med) | Compliance + UAT | TC-016-044, UAT-3 | T019, T024, T027 | [PENDING] | — |

## Coverage check (Constitution XII.4)

- Risk ≥ 20: **FR-1605** (TC-016-009..012: DT-1 + ST-1 + Exploratory Charter EC-1 + UAT-2), **FR-1606** (TC-016-013..016: DT-2 + ST-2 + EC-2 + UAT-2), **FR-1612** (TC-016-028..032: DT-3 + ST-3 + EC-3 + UAT-2) — полный набор техник ✅
- Все 26 требований (16 FR + 10 NFR) имеют ≥1 test case ✅
- Implementation PR / Defect IDs — заполняются на implement (PENDING канон 014)
