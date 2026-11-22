# Preliminary Requirements Traceability Matrix (Draft RTM) — 016-subscriptions

| Req ID | Тип | Формулировка | Impact | Prob | Risk Score | Обязательные техники верификации | Planned Verification Level |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- | :--- |
| FR-1601 | FR | Схема планов/версий/членств/леджера, Expand-only, дефолты правил | 4 | 3 | 12 (Medium) | EP (дефолты/границы), Migration up/down smoke | Int test + DB migration check |
| FR-1602 | FR | Veto-клетка discount+package, валидация discount-конфига | 3 | 1 | 3 (Low) | Negative test (422) | Int test |
| FR-1603 | FR | RBAC: OWNER все планы, PERFORMER ⊆ свои услуги, 403 PLAN_SCOPE_FORBIDDEN | 4 | 3 | 12 (Medium) | EP + RBAC matrix test (roles×operations) | Int test |
| FR-1604 | FR | Витрина планов, покупка пакета на рельсах 001, auth-клиент, i18n | 3 | 2 | 6 (Medium) | EP + UI check | Int + Component |
| FR-1605 | FR | CreditLedger: append-only, транзакционность, advisory lock, идемпотентность (sourceRef,type), отсутствие отрицательного баланса | 5 | 4 | **20 (High)** | Decision Table (типы записей), State Transition (баланс), Concurrency race (два settlement), Negative | Int test (real PG, adversarial) |
| FR-1606 | FR | Settlement engine: единая точка, снапшот settlement_json, best-of, сервер-онли | 5 | 4 | **20 (High)** | **Decision Table (покрытие/скидка/остаток), State Transition (basket→intent→settle), Exploratory Charter (комбинаторика eligibility), UAT** | Int test + UAT |
| FR-1607 | FR | Booking-интеграция: chargeable-подмножество, amount=0 при полном покрытии, consume/restore/no-show политика | 5 | 3 | **15 (High)** | Decision Table (режимы × покрытие), State Transition (FSM × ledger), BVA cutoff | Int test (money + STM) |
| FR-1608 | FR | Shop-интеграция: checkout товаров с визитами, инвентарь, refund→restore | 4 | 3 | 12 (Medium) | Decision Table (полное/частичное покрытие), State Transition (refund) | Int test |
| FR-1609 | FR | Баланс клиента: кабинеты, история леджера, TG-бот (P1) | 3 | 2 | 6 (Medium) | EP + UI check | Int + Component |
| FR-1610 | FR | Expiry cron: UTC-вычисление, батчи, pre-expiry уведомления | 3 | 3 | 9 (Medium) | BVA (граница expiryDays), Time-based test | Int test (job) |
| FR-1611 | FR | Покупка подписки: Checkout subscription, 23h окно, Price-синк версий, disclosure+consent | 4 | 3 | 12 (Medium) | State Transition (incomplete→expired), Mock Stripe, Negative | Int test (mock keys) |
| FR-1612 | FR | Webhooks: 7 событий, подпись rawBody, идемпотентность, грант строго на invoice.paid, статус-зеркало | 5 | 4 | **20 (High)** | **Decision Table (event×state), State Transition (subscription lifecycle), Replay/idempotency test, Exploratory Charter, UAT** | Int test (webhook harness) |
| FR-1613 | FR | Discount-членство: best-of на booking+order, minTerm=обязательство (не блокирует отмену), discountAppliesFromPeriod | 4 | 3 | 12 (Medium) | Decision Table (периоды×скидка), Negative (отмена всегда доступна) | Int test |
| FR-1614 | FR | Пауза/отмена: pause маппинг, self-serve cancel, notice ≤60d | 4 | 3 | 12 (Medium) | State Transition (pause/resume/cancel), BVA (notice 0/30/60/61) | Int test |
| FR-1615 | FR | Напоминания (≥7 дней) и dunning-уведомления через outbox | 3 | 2 | 6 (Medium) | Time-based test + outbox assertion | Int test |
| FR-1616 | FR | Совместимость 007/013/004: trust gate, aiTriage, GDPR-каскад, outbox | 4 | 2 | 8 (Medium) | Regression run (существующие suites без правок) | Int test |
| NFR-1601 | NFR | Zero Regression (`validate/lint/build`, ≥232 int, e2e 015) | 5 | 2 | 10 (Medium) | Regression suite | CI / Local verification |
| NFR-1602 | NFR | Zero New Dependencies | 4 | 1 | 4 (Low) | Diff `package.json` | Static check |
| NFR-1603 | NFR | Settlement p95 накладных ≤ 20 ms, ≤2 доп. SQL | 4 | 2 | 8 (Medium) | Perf smoke + query-count assert | Int test |
| NFR-1604 | NFR | Expand-only миграции (twin-column канон), идемпотентный down | 4 | 2 | 8 (Medium) | Migration smoke | Int/DB check |
| NFR-1605 | NFR | Fail-closed деньги: settlement-отказы ДО PaymentIntent; транзакционность ledger↔домен | 5 | 3 | **15 (High)** | Negative route tests + snapshot | Int test |
| NFR-1606 | NFR | Webhook-безопасность: подпись rawBody, идемпотентность, replay, лог без PII | 5 | 3 | **15 (High)** | Security negative tests (tampered/replayed signatures) | Int test |
| NFR-1607 | NFR | i18n ru/en на всех новых поверхностях | 2 | 2 | 4 (Low) | Locale snapshot | Component |
| NFR-1608 | NFR | GDPR: ledger без PII, purge каскад | 4 | 2 | 8 (Medium) | Purge regression test | Int test |
| NFR-1609 | NFR | Money-канон без правок семантики (`assertProviderAmountMatch`, refunds, NONE) | 5 | 2 | 10 (Medium) | Golden-path regression (003/012/014 suites) | Int test |
| NFR-1610 | NFR | Legal-конверт Wave 2: disclosure, consent log, cancel parity, reminder ≥7d, notice ≤60d | 4 | 3 | 12 (Medium) | Compliance checklist + tests | Int test + UAT |

**Правило Constitution XII.4**: требования с Risk ≥ 20 (`FR-1605`, `FR-1606`, `FR-1612`) на `/speckit.test-design` получают полный набор: Decision Table + State Transition + Exploratory Charter + UAT-покрытие. RTM финализируется на test-design; здесь — draft.
