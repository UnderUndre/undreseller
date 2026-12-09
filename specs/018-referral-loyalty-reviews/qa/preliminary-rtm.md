# Preliminary Requirements Traceability Matrix (Draft RTM)

| Req ID | Тип | Формулировка | Impact | Prob | Risk Score | Обязательные техники верификации | Planned Verification Level |
| :------ | :-- | :----------- | :----- | :--- | :--------- | :------------------------------ | :------------------------- |
| FR-018-01 | FR | Express Checkout Element | 5 | 4 | 20 | State Machine, UAT | Manual QA + Contract Test |
| FR-018-02 | FR | Consent snapshot | 4 | 3 | 12 | BVA, негативные | Automated CI |
| FR-018-03 | FR | Retention ≥370 days | 5 | 4 | 20 | State Machine, UAT | Manual QA + Contract Test |
| FR-018-04 | FR | EAA/WCAG 2.2 AA | 4 | 3 | 12 | BVA | Automated CI |
| FR-018-05 | FR | Rebooking loop | 3 | 3 | 9 | EP + негативные | Automated CI |
| FR-018-06 | FR | Cancel intercept | 3 | 3 | 9 | EP + негативные | Automated CI |
| FR-018-07 | FR | Gift cards | 4 | 3 | 12 | BVA, негативные | Automated CI |
| FR-018-08 | FR | Referral | 4 | 3 | 12 | BVA, негативные | Automated CI |
| FR-018-09 | FR | Wallet passes | 3 | 3 | 9 | EP + негативные | Automated CI |
| FR-018-10 | FR | Telegram Mini App | 5 | 4 | 20 | State Machine, UAT | Manual QA + Contract Test |
| FR-018-11 | FR | Embed widget | 2 | 2 | 4 | Smoke happy-path | Automated CI |
| FR-018-12 | FR | Intake forms | 3 | 2 | 6 | EP + негативные | Automated CI |
| FR-018-13 | FR | Operator dashboard | 2 | 2 | 4 | Smoke happy-path | Automated CI |
| FR-018-14 | FR | Stripe Tax (tax_regions, tax-inclusive totals; FR-018-16 merged here 2026-12-06) | 3 | 2 | 6 | EP + негативные | Automated CI |
| NFR-018-01 | NFR | Expand/Contract | 4 | 3 | 12 | Load Testing | Automated CI |
| NFR-018-02 | NFR | Idempotency | 5 | 4 | 20 | State Machine, UAT | Manual QA + Contract Test |
| NFR-018-03 | NFR | EAA compliance | 4 | 3 | 12 | BVA | Automated CI |
| NFR-018-04 | NFR | Telegram fiat policy | 4 | 3 | 12 | BVA, негативные | Automated CI |

> Appended 2026-12-06 after the zcode analyze run (F2). Formal `/speckit.requirements-audit` re-run is still pending; scores below are provisional.

| Req ID | Тип | Формулировка | Impact | Prob | Risk Score | Обязательные техники верификации | Planned Verification Level |
| :------ | :-- | :----------- | :----- | :--- | :--------- | :------------------------------ | :------------------------- |
| FR-018-15 | FR | PII hashing (SHA-256 + per-instance salt) + secrets layout + log hygiene | 4 | 3 | 12 | BVA, негативные | Automated CI |
| FR-018-16 | FR | RESERVED (duplicate of FR-018-14, merged) — no test | 0 | 0 | 0 | n/a | n/a |
| FR-018-17 | FR | Reviews: request after Completed Visit, verified-visit submission, OWNER moderation, plain-text display | 3 | 2 | 6 | EP + негативные, State Machine | Automated CI |
| NFR-018-05 | NFR | Express Checkout mount budget ≤300 ms p95 | 3 | 2 | 6 | Load Testing | Automated CI |
| NFR-018-06 | NFR | Retention query p95 ≤50 ms @1M rows; purge 10k rows ≤5 min; sweep 100k ≤5 min | 3 | 3 | 9 | Load Testing | Automated CI |
| NFR-018-07 | NFR | No raw IP/email/codes/secrets in logs and telemetry | 4 | 3 | 12 | Negative log scan | Automated CI |
