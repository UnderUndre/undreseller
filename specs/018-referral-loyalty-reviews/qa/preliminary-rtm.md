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
| FR-018-14 | FR | Stripe Tax | 3 | 2 | 6 | EP + негативные | Automated CI |
| NFR-018-01 | NFR | Expand/Contract | 4 | 3 | 12 | Load Testing | Automated CI |
| NFR-018-02 | NFR | Idempotency | 5 | 4 | 20 | State Machine, UAT | Manual QA + Contract Test |
| NFR-018-03 | NFR | EAA compliance | 4 | 3 | 12 | BVA | Automated CI |
| NFR-018-04 | NFR | Telegram fiat policy | 4 | 3 | 12 | BVA, негативные | Automated CI |