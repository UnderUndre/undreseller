# Requirements & Risk Traceability Matrix (RTM) — 017-code-review

**Дата**: 2026-11-28 · **Вход**: `spec.md` v1.11, `plan.md` v1.7, `tasks.md` T001–T098, [`test-cases.md`](./test-cases.md) TC-017-001…389, EDGE-01…34, EC-01…EC-13. QA inventory: **389 contiguous IDs, 0 parser errors**. **F/B** — TC обязан падать до фикса и проходить после (NFR-1704). Диапазоны указаны без `TC-017-`. Implementation PR / Defect IDs заполняются при реализации.  
> **v1.11 sync (2026-11-28, R1–R9 and N1–N6/A1–A7)**: non-locking Expand completion, per-attempt key + write quiescence, immutable money-resolution aging, expired-only overflow, both-mode probes and money+Telegram-security N/N-1 parity are mapped in existing FR/EDGE/tasks; inventory 389 TC / 50 AC / 34 Edge Cases. Run #13/analyze/qoder v1.11 PENDING; T098 re-binds SHA.

**Волны**: Setup = FR-1727(a) + pre-push; **Wave A** = US1–US5 / FR-1701..FR-1724 + FR-1726 + FR-1728 + NFR-1702 (rateLimiter/slotCache) + NFR-1703..NFR-1707; **Wave B** = FR-1725 + FR-1727(b–d) + NFR-1701 + NFR-1702 (cooldowns/combined burst). **T096** принимает UAT-001..006 + Wave A UAT-007; **T097** — только Wave B UAT-007. T098 governance отдельно блокирует implement/merge, не Gate 2.5.

## 1. Функциональные требования

| Req ID | Wave | Суть | Risk | Test Tier | Test Cases | F/B | Task / зависимости | PR | Defect IDs |
| :--- | :---: | :--- | :---: | :--- | :--- | :--- | :--- | :---: | :--- |
| FR-1701 | A | Миграция `000002` перед `000003`, 8 таблиц, `orders.refund_attempt_id`, non-transactional concurrent indexes/FK validation для existing rel table, guarded `down()`, no `payment_events` DDL | **25** | Smoke/Sanity/Regr + EDGE-01 + UAT-001 | 001–009, 012, 368 | 001, 005, 008, 368 | T006, T007, T013, T014 | [PENDING] | QODER-F8 |
| FR-1702 | A | `settlement_json` + read-only поле | **20** | Smoke/Sanity/Regr + EDGE-02 + UAT-002 | 001, 014–018, 368 | 014, 017, 368 | T005, T006, T013, T032 | [PENDING] | — |
| FR-1703 | A | Payload `grantRef`; DB/SQL `grant_ref_id`; JSON `grantId`; N-1 SQL/money/Telegram-security parity | **20** | Smoke/Sanity + EDGE-03/29 + UAT-001/002 | 001, 007, 012, 013, 347, 364 | 012, 013, 347, 364 | T004, T013, T046, T070 | [PENDING] | QODER-F1/F4/F10 |
| FR-1704 | A | `event.id` dedup, CAS, `package_refund_markers`, all-lot revoke, factual membership, amount BVA + partial ACK | **25** | Smoke/Sanity/Regr + EDGE-07/09/10/11/28/29/33/34 + UAT-004 | 019–040, 075, 077, 336, 356–357, 360–369, 372, 376–379 | 020, 021, 026, 029–031, 038, 039, 077, 336, 356–357, 360–369, 372, 376–379 | T015–T017, T024, T025, T033 | [PENDING] | RD-05/11, QODER-F2/F3/F7/F12/V16-R4 |
| FR-1705 | A | 1 grant + 1 membership per canonical PI; `package_refund_markers` blocks late fulfillment | 15 | Smoke/Sanity/Regr + EDGE-13 | 041–047, 356, 361, 364 | 043, 047, 356, 361, 364 | T016, T020, T025 | [PENDING] | QODER-F4 |
| FR-1706 | A | Fake gateway запрещён в prod; E2E seam только fake/non-prod | 10 | Smoke/Sanity/Regr + EDGE-24 | 048–052, 338–342, 364 | 048, 049, 338–342, 364 | T021, T023, T026, T045 | [PENDING] | QODER-F1 |
| FR-1707 | A | Late payment: `admittedAt < start_time`, lock, real `23P01`, единый SAVEPOINT, re-consume | **20** | Sanity/Regr + EDGE-07/14 + UAT-002/004 | 053–065, 096, 380, 382 | 053, 058, 059, 063, 064, 096, 380, 382 | T018, T019, T047 | [PENDING] | RD-12 |
| FR-1708 | A | Durable staff/Telegram/web-cancel attempt/job + state-entry audit; exact finality; protected ops quiescence control-plane + fully paginated reconciliation; preceding-lock finalization; retry/approve 202 shape; unknown same-attempt, definitive-failure new generation/key; paid-resolution path | **25** | Smoke/Sanity/Regr + EDGE-09/32/33/34 + UAT-004 | 066–073, 335, 365, 370, 374, 376–378, 387 | 066, 068–070, 335, 365, 370, 374, 376–378, 387 | T021, T022, T026, T051, T057, T059, T061 | [PENDING] | RD-14, QODER-F5/V16-R1/V19-F1/F2 |
| FR-1709 | A | Restore lots/trx, factual attribution, durable generation; live +1 / revoked 0 / cutoff no restore | **20** | Smoke/Sanity/Regr + EDGE-02/04/10/11/29 + UAT-002/004 | 018, 027, 031, 078–100, 122, 128, 129, 133, 351, 357, 362–363, 365 | 078, 083, 094–096, 351, 357, 362–363, 365 | T027, T028, T032, T033, T046, T047, T051 | [PENDING] | RD-06/12, QODER-F2/F3/F5 |
| FR-1710 | A | Settlement атомарен; `reserve=false` read-only | 15 | Smoke/Sanity | 101–104 | 102, 103 | T031, T047 | [PENDING] | RD-13 |
| FR-1711 | A | `CREDIT_COVERED`: IN_CALL → BOOKED, OUT_CALL → PENDING_APPROVAL | **20** | Smoke/Sanity/Regr + EDGE-06 + UAT-002/003 | 081, 100, 105–122 | 105, 106, 119, 121 | T011, T034–T036, T047 | [PENDING] | RD-08/09 |
| FR-1712 | A | Replay consume; 1 expire/lot; keyset pagination >500; cron | 16 | Smoke/Sanity/Regr + EDGE-25 | 093, 123–133, 344 | 126, 127, 130, 132, 344 | T027, T029, T030, T046 | [PENDING] | QODER-F20 |
| FR-1713 | A | purchase / me / checkout-confirm / buy | **20** | Smoke/Sanity/Regr + EDGE-06 + UAT-002 | 136–169 | 136, 140, 149, 153, 154, 159, 164, 169 | T039–T042, T048 | [PENDING] | RD-01/02/09 |
| FR-1714 | A | RBAC; публично только current version; валидация | 12 | Sanity/Regr + EDGE-17 | 170–180, 350 | 170, 171, 175, 350 | T006, T037, T038, T048 | [PENDING] | — |
| FR-1715 | A | Мёртвый запрос, `chargeTotalMinor` | 10 | Regr | 134, 135 | 134, 135 | T031, T032, T034 | [PENDING] | RD-04 |
| FR-1716 | A | i18n, локаль, возврат после логина | 15 | Smoke/Sanity/Regr | 153, 155–160, 181–192 | 183, 184 | T043, T044, T049, T067 | [PENDING] | RD-01 |
| FR-1717 | A | Outbox `actionType`; 30 s lease / 10 s heartbeat / `finish`+`fail` token CAS / sealed destination + chatRef lookup + rotation script + 30-day purge / 3 unknown / MAX 5 / reset / dedupe | **25** | Smoke/Sanity/Regr + EDGE-16/26 + UAT-003 | 193–206, 343, 375 | 193, 197, 200, 343, 375 | T050, T058, T072 | [PENDING] | QODER-F19 |
| FR-1718 | A | Transactional claim/handler; 7-day admission; client cutoff; registered shared durable refund job | **20** | Smoke/Sanity/Regr + EDGE-15/30 + UAT-003/004/005 | 207–213, 337, 358–359, 365, 370, 384, 386 | 207, 337, 358–359, 365, 370, 384, 386 | T051, T053, T059, T077 | [PENDING] | QODER-F5/V16-R1 |
| FR-1719 | A | Slot staleness; actor-scoped barrier `telegram_confirm:<staffChatRef>:<staffActorRef>:<action>:<reservationId>`; fp/version binding | 16 | Smoke/Sanity/Regr + EDGE-18 | 121, 214–226, 328, 358–359, 371, 381 | 214, 218, 222, 328, 358–359, 371, 381 | T052–T054, T059, T072 | [PENDING] | RD-08, QODER-F9/V16-R2 |
| FR-1720 | A | Отмена → waitlist; CAS-откат на явной ошибке | 15 | Smoke/Sanity/Regr | 227–233 | 227–229 | T055, T056, T060 | [PENDING] | — |
| FR-1721 | A | Both-mode `CLIENT_IP_SOURCE` deploy gate, proxy overwrite, expired-only map overflow/no live reset, e-mail normalization | 12 | Smoke/Sanity/Regr + EDGE-20 | 242–259, 346, 364 | 242, 247, 251, 257, 346, 364 | T010, T062–T066, T073, T096 | [PENDING] | QODER-F1/F15/V19-F3/F4 |
| FR-1722 | A | Composite, даты, честный replay | 12 | Sanity/Regr + EDGE-22 | 260–271, 329–331, 334 | 261, 264, 269, 329, 331 | T074–T076, T081 | [PENDING] | — |
| FR-1723 | A | GDPR всех статусов; invalid anchors; waitlist/tg_links; `chatRef`; bounded batches | **20** | Sanity/Regr + EDGE-31 + UAT-005 | 018, 272–287, 332, 333, 348, 349, 366, 383 | 272, 277, 279, 283, 332, 333, 348, 349, 366, 383 | T017, T022, T077, T082 | [PENDING] | RD-10, QODER-F6 |
| FR-1724 | A | ICS bare-CR, единый 404, атомарный OTP, секрет | 12 | Sanity/Regr + EDGE-23 | 288–299 | 288, 291, 293, 296, 299 | T078–T080, T083 | [PENDING] | RD-03 |
| FR-1725 | B | Окно дня TZ/DST, `MAX_BUFFER_MIN`, cooldowns | 9 | Sanity/Regr + EDGE-19 | 300–308 | 302, 305, 306 | T084–T086 | [PENDING] | — |
| FR-1726 | S/A/B | Тесты, scratch/parity/full enum labels, pre-push, E2E POST capability, signoff | 16 | Smoke/Sanity/Regr/Ext + EDGE-24 + UAT-007 | 003, 008–011, 310–315, 338–342, 353–355, 368 | 003, 008, 009, 311, 338–342, 353, 354, 368 | T001, T002, T008, T009, T013, T045, T071, T073, T094, T096, T097 | [PENDING] | QODER-F7/F8/F10/F11 |
| FR-1727 | S/B | (a) pnpm — Setup; (b) `SITE_NAME`; (c) TZ; (d) метаданные | 10 | Smoke/Sanity/Regr | 316–321 | 316, 318, 319 | T001, T088–T091 | [PENDING] | — |
| FR-1728 | A | Owner email alerts; UTC throttle; registered 15m money-resolution aging sweep for refund_requested/refund_failed/paid_requires_resolution with immutable anchors/high-water mark | 16 | Sanity/Regr + EDGE-26/32/34 + UAT-003/004 | 030, 047, 058, 069, 071, 199, 234–241, 336, 345, 362, 369, 374, 385, 387 | 234, 241, 345, 362, 369, 374, 385, 387 | T026, T057, T058, T061 | [PENDING] | QODER-F2/F5/F6/F12/V19-F2 |

## 2. NFR Traceability & Level 1 Evidence

| NFR ID | Wave | Категория | Требование | Метод / TC | Threshold | Evidence | Статус |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- | :---: |
| NFR-1701 | B | Latency | Availability ≥50k, cache off | 200 запросов + EXPLAIN (306, 309) | p95 <50 ms; p99 <120 ms; no Seq Scan | `evidence/nfr-1701-{latency.json,explain.txt}` [PENDING] | [ ] |
| NFR-1702 | A/B | Memory/DoS | Caps трёх map; hierarchical timing-wheel O(1) with non-empty mask/cursor jump; expired-only eviction; live windows never reset; rateLimiter fail-closed/slotCache bypass on full live map | BVA + 50k burst (255–259, 307) | 10k/1k/10k; RSS ≤500 MB; active key/window preserved under foreign flood | `evidence/nfr-1702-soak.json` [PENDING] | [ ] |
| NFR-1703 | A | Deploy/Recovery | Fresh deploy + non-locking Expand completion; N-1 SQL/security/money/Telegram parity; RPO/RTO; post-restore reconciliation + purge | 322, 323, 347, 352, 364, 373 | ≤60 s; no `down()`; RPO ≤24h; RTO ≤4h; 35d+prune; unknown same-attempt/key, definitive failure new generation/key only with fully paginated absence + write quiescence; N/N-1 money+Telegram-security normalized parity; ambiguity forbids reject/create | `evidence/{fresh-deploy.log,n-1-rollback.md,restore-drill.md}` [PENDING] | [ ] |
| NFR-1704 | A/B | Regression | Зелёные наборы; F/B на FR/AC; signoff | полный прогон + RTM (324, 325, 353, 354) | 0 падений; AC **50/50**; Edge **34/34**; governance separate | `evidence/wave-{a,b}-e2e.log`, `qa/signoff-report.md` [PENDING] | [ ] |
| NFR-1705 | A/B | Supply chain | 0 новых runtime-зависимостей | diff (326) | 0 | `evidence/setup.md` [PENDING] | [ ] |
| NFR-1706 | A/B | Review/QA | T096/T097 signoff → independent review; T098 governance | 327, 353–355 | 0 BLOCKER/CRITICAL; only signoff BLOCKED stops next gate | signoff/reviews/governance [PENDING] | [ ] |
| NFR-1707 | A | Concurrency | Lock order; PI/Telegram/refund serialization; finalization preceding locks then refund lock; `40P01` retry | 059, 061, 066, 074–076, 104, 127, 345, 358–359, 361, 363, 365, 367, 370–371, 378, 381–382 | 0 partial writes; actor key; expected-attempt CAS; real `23P01` rollback | `evidence/nfr-1707-stress.log` [PENDING] | [ ] |

## 3. Покрытие, counts и гейты

| Проверка | Результат |
| :--- | :--- |
| FR/NFR со ссылкой на ≥1 TC | **35/35** |
| TC inventory | **387**; Smoke 36 · Sanity 164 · Regression 171 · Extended 16 |
| Priority / Type | P0 148 · P1 158 · P2 71 · P3 10; Negative 131 · Boundary 104 · Functional 96 · Security 45 · UI-UX 7 · Performance 4 |
| Негатив + граница + security | **280/387 = 72.4%** |
| Acceptance mappings | **50/50 = 100%** (§4.1): US1 4/4, US2 15/15, US3 9/9, US4 9/9, US5 10/10, US6 3/3 |
| Edge mappings | **34/34 = 100%** (§4.2), including EDGE-33/34 |
| Qoder v1.5 F1–F12 | **12/12** (§6), resolved in design/QA; execution/governance evidence PENDING separately |
| Risk ≥20: DT + ST + EC + UAT | **13/13** mapped; execution PENDING |
| Gate 2.5 | Requirements-audit run #13 **PENDING** re-validation (v1.11); R1–R9/N1–N6/A1–A7/RV-01–RV-04/C1/M1–M2/F1–F5/gate-F1–F4/A1–A3/H1–H2/M1/INT-F1–F4/IA1–IA3 closed in design/QA; governance/execution PENDING |

### 3.1 Principle XII technique coverage — 13/13 Risk ≥20

| Req | Risk | Decision Table | State Transition | Exploratory Charter | UAT | Representative TC |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| FR-1701 | 25 | DT-01 | ST-01 / 007 | EC-01 | UAT-001 | 001, 003, 008, 368 |
| FR-1702 | 20 | DT-02 | ST-02 / 018 | EC-02 | UAT-002 | 014, 017, 018 |
| FR-1703 | 20 | DT-01 | ST-01 / 007 | EC-03 | UAT-001/002 | 012, 013, 347, 364 |
| FR-1704 | 25 | DT-03/BVA-01 | 336/356/361/379 | EC-04 | UAT-004 | 367, 369, 372, 376–379 |
| FR-1707 | 20 | DT-03 + 380 (BVA) | 380 (ST) | EC-09 | UAT-002/004 | 058, 380, 382 |
| FR-1708 | 25 | 335/374/376/387 | 370/378 | EC-10 | UAT-004 | 335, 370, 376–378, 387 |
| FR-1709 | 20 | DT-04 | ST-03 / 100 | EC-05 | UAT-002/004 | 357, 362, 363 |
| FR-1711 | 20 | DT-05 | ST-04 | EC-06 | UAT-002/003 | 105–122 |
| FR-1713 | 20 | DT-06 | ST-05 | EC-07 | UAT-002 | 136–169 |
| FR-1717 | 25 | DT-07 | ST-06 | EC-08 | UAT-003 | 343, 375 |
| FR-1718 | 20 | 365/384 | 337/386 | EC-11 | UAT-003/004/005 | 384, 386 |
| FR-1723 | 20 | BVA-10 (DT+BVA) | 348/383 | EC-12 | UAT-005 | 366, 383 |
| NFR-1703 | 20 | 364/373 | 352/373 | EC-13 | UAT-001/007 | 352, 364, 373 |

### 4.1 Acceptance Scenario → TC (50 фактических сценариев spec v1.11)

| AC | TC | F/B anchor |
| :--- | :--- | :---: |
| US1-AC1 | 001 | 001 |
| US1-AC2 | 012 | 012 |
| US1-AC3 | 002, 004–007, 368 | 002, 368 |
| US1-AC4 | 003, 008, 009 | 009 |
| US2-AC1 | 029–031, 039, 379 | 029, 379 |
| US2-AC2 | 020, 053–061, 380, 382 | 020, 380, 382 |
| US2-AC3 | 041–046, 364 | 046, 364 |
| US2-AC4 | 047 | 047 |
| US2-AC5 | 048–052, 364 | 048, 364 |
| US2-AC6 | 066, 067 | 066 |
| US2-AC7 | 021, 039, 364 | 021 |
| US2-AC8 | 066, 068–073, 335, 364–365, 370, 374–378, 387 | 066, 376–378, 387 |
| US2-AC9 | 336, 356–357, 362, 364, 367, 369 | 336, 362, 367, 369 |
| US2-AC10 | 362–363 | 363 |
| US2-AC11 | 360, 369, 372 | 369, 372 |
| US2-AC12 | 323, 352, 373 | 352, 373 |
| US2-AC13 | 374, 387 | 374, 387 |
| US2-AC14 | 378 | 378 |
| US2-AC15 | 377 | 377 |
| US3-AC1 | 136, 137, 144 | 137 |
| US3-AC2 | 101, 102 | 101 |
| US3-AC3 | 081, 105–107, 113–116, 119 | 119 |
| US3-AC4 | 027, 078–082, 092, 098–100, 357, 362–363 | 078, 092, 098, 362–363 |
| US3-AC5 | 123–127, 132, 344 | 127 |
| US3-AC6 | 182–185 | 184 |
| US3-AC7 | 170–180, 350 | 350 |
| US3-AC8 | 062–065, 096, 351, 363, 380, 382 | 063, 363, 380, 382 |
| US3-AC9 | 012, 083–091, 128, 129 | 089 |
| US4-AC1 | 193–197, 343, 375 | 197, 375 |
| US4-AC2 | 207–213, 337, 364–365, 386 | 337, 386 |
| US4-AC3 | 218, 328, 364, 381 | 328, 381 |
| US4-AC4 | 227, 228 | 227 |
| US4-AC5 | 214, 215 | 214 |
| US4-AC6 | 222, 223, 358, 364, 371 | 222, 358, 371 |
| US4-AC7 | 365, 370, 384 | 365, 384 |
| US4-AC8 | 198–206, 343, 364, 375 | 375 |
| US4-AC9 | 234–241, 345, 385, 387 | 345, 385, 387 |
| US5-AC1 | 242–249, 346 | 247 |
| US5-AC2 | 257–259 | 257 |
| US5-AC3 | 260–263, 329–331, 334 | 329 |
| US5-AC4 | 269–271 | 271 |
| US5-AC5 | 272–287, 332, 333, 349 | 283 |
| US5-AC6 | 288, 289 | 288 |
| US5-AC7 | 291–295 | 291 |
| US5-AC8 | 299, 348 | 348 |
| US5-AC9 | 366, 383 | 366, 383 |
| US5-AC10 | 364 | 364 |
| US6-AC1 | 300–306, 309 | 306 |
| US6-AC2 | 310–316 | 312 |
| US6-AC3 | 317–321 | 318 |

### 4.2 Edge Case → TC (34 фактических bullets spec v1.11)

| EDGE | Содержание | TC |
| :--- | :--- | :--- |
| 01 | Migration ordering & dev-DB policy | 001, 003, 008, 010, 013, 368 |
| 02 | Restore expired / expires within 7 days | 012, 083, 084, 086–091, 128, 129, 357, 362 |
| 03 | Concurrent consume / restore / expiry | 076, 092, 104, 127, 133 |
| 04 | Nested transactions | 094 |
| 05 | Partial coverage + cash remainder | 062–065, 108, 122 |
| 06 | Zero-amount / checkout-confirm | 105–107, 113, 115, 116, 119, 161–169 |
| 07 | Out-of-order Stripe / late admission clock | 021–025, 039, 053–061, 364, 380 |
| 08 | Dedup-key cutover | 026 |
| 09 | Refund timeout/retry / stale worker | 068–073, 335, 370, 376–378 |
| 10 | Future booking full refund / already RELEASED | 029, 030, 031, 039, 077, 379 |
| 11 | Package full refund / all lots / `package_refund_markers` | 336, 356–357, 361–364, 367, 369, 372 |
| 12 | Factual FIFO membership attribution | 363 |
| 13 | Paid package without PI | 047 |
| 14 | Late-reconfirm `23P01` / full savepoint rollback | 059, 061, 382 |
| 15 | Telegram update reuse/failure / 7-day admission | 207–213, 337, 386 |
| 16 | Outbox lease loss / 30-10-3-5 boundaries | 198–206, 343, 364, 375 |
| 17 | Public superseded versions | 170–172, 350 |
| 18 | Two staff, one press each / actor+slot/version | 222, 223, 358–359, 364, 371, 381 |
| 19 | DST / shop-local midnight | 300–303 |
| 20 | Client-IP misconfig / origin lock | 242–249, 346, 364 |
| 21 | Deadlock lock paths | 074–076 |
| 22 | Invalid calendar dates | 264–268 |
| 23 | Unconfigured `PAYLOAD_SECRET` | 299, 348, 371 |
| 24 | E2E fulfillment seam | 338–342 |
| 25 | Expiry backlog | 130–132, 344 |
| 26 | Concurrent owner alerts / UTC bucket | 234–241, 345, 375, 385 |
| 27 | Restore from backup with post-snapshot refund | 323, 352, 373 |
| 28 | Full-refund amount predicate | 360, 367, 369, 372 |
| 29 | N-1 compatibility image | 347, 362–364 |
| 30 | Client decline / post-commit effects | 365, 370, 384 |
| 31 | GDPR waitlist / Telegram-link / invalid anchors | 348, 366, 383 |
| 32 | Paid booking resolution after slot loss | 374, 387 |
| 33 | Refund finality and stale-worker CAS | 068–073, 376, 378 |
| 34 | Aged-key reconciliation | 072, 335, 370, 377, 387 |

## 5. Дефекты требований (RD) — история сохранена, все закрыты

| RD | Severity | Дефект при обнаружении | Решение / статус | TC |
| :--- | :---: | :--- | :--- | :---: |
| RD-01 | High | contracts `{versionId}` ≠ API `planVersionId` | Сохранено `planVersionId`. **Закрыт.** | 153 |
| RD-02 | Medium | DB error мог стать 404 | 404 только Payload NotFound; прочее 500. **Закрыт.** | 154 |
| RD-03 | Medium | GET раскрывал статус до токена | Токен перед статусом; единый 404. **Закрыт.** | 293 |
| RD-04 | Medium | `orders.amount` ≠ `chargeTotalMinor` | Persist decision amount. **Закрыт.** | 135 |
| RD-05 | Low | Replay succeeded/completed alert | Harmless replay без alert. **Закрыт.** | 026 |
| RD-06 | High | Restore error проглатывался | Ошибка откатывает cancel/refund. **Закрыт.** | 031, 095 |
| RD-07 | Low | Недетерминированные временные границы | Injected `now` + bind params. **Закрыт.** | FX-CLOCK |
| RD-08 | Low | Карточка ссылалась на schedule_version | Slot fingerprint `fp8`. **Закрыт.** | 121 |
| RD-09 | High | Booking подтверждался checkout-confirm | Любая slot_reservations строка → 422. **Закрыт.** | 169 |
| RD-10 | Medium | Dispute resolution от orders.updated_at | Атомарный resolution event; иначе 365d cap. **Закрыт.** | 283 |
| RD-11 | High | Безусловный cancelled затирал refunded | CAS только разрешённых source states. **Закрыт.** | 039, 077 |
| RD-12 | High | Late re-consume restore дедуплицировался | Durable generation 0→1→2. **Закрыт.** | 096, 351 |
| RD-13 | Low | SLOT_TAKEN не доказывал atomic rollback | Fault injection после consume. **Закрыт.** | 101, 102 |
| RD-14 | Low | Idempotency key/retry semantics | Initial key `refund-<orderId>:<attemptId>`; unknown same-attempt/key, definitive failure new generation/key. **Закрыт.** | 068, 070, 335, 370, 377 |

## 6. Qoder v1.5 Risk Register F1–F12

F1–F12 remain **resolved in design/QA**. Implementation, drill and runtime evidence remain PENDING; T098 governance is tracked separately.

| Risk | Severity | Решение в QA | Wave | TC / UAT | Task | Статус |
| :--- | :--- | :--- | :---: | :--- | :--- | :--- |
| F1 | Critical | N-1 security guards fail closed | A | 364 / UAT-001 | T021, T063, T070 | QA closed; drill pending |
| F2 | High | Revoke всех grant+standalone restore lots; post-revoke restore+expire | A | 357, 362, 363 / UAT-004 | T017, T028, T047 | QA closed; code pending |
| F3 | High | Фактический FIFO membership_id во всех слоях; A/B refund isolation | A | 363 / UAT-002/004 | T027–T029, T032 | QA closed; code pending |
| F4 | High | Compatibility image: SQL + security + money parity, replay N data | A | 364 / UAT-001/004 | T020, T070 | QA closed; drill pending |
| F5 | High | Atomic DB claim/domain/restore + durable job/outbox; network post-commit | A | 365 / UAT-003/004 | T051, T059 | QA closed; code pending |
| F6 | High | Retention waitlist/tg_links incl. notified/dispute/unlinked; invalid anchors; BVA+batches | A | 366, 383 / UAT-005 | T077, T082 | QA closed; code pending |
| F7 | Medium | Migration-only `package_refund_markers` UNIQUE + `ON CONFLICT` + full tuple; no `payment_events` index | A | 367 / UAT-004 | T006, T013, T017 | QA closed; code pending |
| F8 | Medium | Down guard: 8 таблиц, `orders.refund_attempt_id`, added/5 rel columns, durable effects | A | 368 / UAT-001 | T007, T014 | QA closed; code pending |
| F9 | Medium | Actor-scoped barrier + slot/version binding | A | 358–359, 371, 381 / UAT-003 | T053, T054, T059 | QA closed; code pending |
| F10 | Low | Migration-only allowlist: confirmation table, lease token, `package_refund_markers` table; full job enum labels | A | 003, 008, 009, 013 / UAT-001/007 | T006, T013 | QA closed; code pending |
| F11 | Low | Wave B gates/signoff сохранены | A/B | 353–354 / UAT-007 | T069, T093, T095–T098 | QA closed; governance pending |
| F12 | Low | Safe-integer amount BVA; equality-only full refund | A | 369 / UAT-004 | T017, T025 | QA closed; code pending |

## 6.1 Qoder v1.9 Risk Register F1–F5

| Risk | Severity | Решение в QA | Wave | TC / UAT | Task | Статус |
| :--- | :---: | :--- | :---: | :--- | :--- | :--- |
| F1 | High | Per-attempt `refund-<orderId>:<attemptId>`; unknown same attempt/key; definitive failure + fully paginated absence + authorized write-quiescence change-record creates new generation/attempt/job/key | A | 066, 068, 335, 370, 373, 377 / UAT-004 | T021, T022, T026, T051, T070 | QA closed; code/drill pending |
| F2 | High | Registered 15m money-resolution aging sweep for three states, immutable anchors/high-water mark, crash/exhausted/lost/pre-job detection, `refund-stuck` | A | 374, 387 / UAT-004 | T057, T061 | QA closed; code pending |
| F3 | High | Expired-only eviction; full live map rateLimiter 429 / slotCache bypass / cooldown fail-closed; no active-window reset | A/B | 257, 258, 307 / UAT-001/007 | T010, T064, T066, T086 | QA closed; code pending |
| F4 | Medium | Both-mode versioned config/probe; single overwritten XFF only; append/pass-through negative blocks deploy | A | 242–244, 346 / UAT-001 | T066, T073 | QA closed; drill pending |
| F5 | Medium | N vs N-1 shared money + Telegram-security fixture normalized parity incl retry generation/key, same-ID/cross-actor/reschedule/stale-token oracles | A | 364 / UAT-001/004 | T070 | QA closed; drill pending |

## 6.2 Analyze/Qoder v1.10 Risk Register R1–R9

| Risk | Severity | Решение в QA | Wave | TC / UAT | Task | Статус |
| :--- | :---: | :--- | :---: | :--- | :--- | :--- |
| R1 | Critical | Existing-table nullable columns + `NOT VALID` FK; non-transactional concurrent indexes/validation, bounded timeouts, invalid-index resume, readiness gate | A | 001, 003, 368 / UAT-001 | T006, T007, T009, T013 | QA closed; code pending |
| R2 | Critical | N-1 backport/parity includes durable actor-scoped barrier/distinct update ID and outbox lease-token CAS; missing parity blocks rollback | A | 364 / UAT-001/003/004 | T053, T070 | QA closed; drill pending |
| R3 | High | All primary refund oracles use per-attempt key + metadata, not order-only key | A | 066, 068, 335, 370, 377 / UAT-004 | T021, T022, T059 | QA closed; code pending |
| R4 | High | SlotCache/cooldown overflow preserves live windows; expired-only reclamation | A/B | 258, 307 / UAT-001/007 | T010, T064, T066, T086 | QA closed; code pending |
| R5 | High | Proxy accepts only single overwritten XFF; append/pass-through fails closed and blocks deploy | A | 242–244, 346 / UAT-001 | T062, T066, T073 | QA closed; drill pending |
| R6 | High | Fully paginated metadata-matched absence + fresh cutoff + authorized provider write-quiescence change-record; otherwise manual-only | A | 335, 370, 373, 377 / UAT-004 | T021, T022, T070 | QA closed; code/drill pending |
| R7 | High | Registered sweep covers pre-job `paid_requires_resolution` and 24h OWNER+DevOps escalation | A | 374, 387 / UAT-004 | T057, T061 | QA closed; code pending |
| R8 | Medium | Immutable audit anchors/high-water mark; `orders.updated_at` forbidden; conservative `created_at` legacy fallback | A | 387 / UAT-004 | T057, T061 | QA closed; code pending |
| R9 | Medium | Current v1.11/run #13 governance oracle and synchronized status/fingerprint metadata | A | 355 / UAT-007 | T098 | QA closed; governance pending |

## 6.3 Qoder/Analyze v1.11 Risk Register N1–N6 / A1–A7

| Risk | Severity | Решение в QA | Wave | TC / UAT | Task | Статус |
| :--- | :---: | :--- | :---: | :--- | :--- | :--- |
| N1 | High | Paid web cancel uses durable `origin:'web-cancel'` attempt/job/key, immutable post-cutoff entry audit, crash-after-Stripe recovery и N-1 parity | A | 364, 365 / UAT-001/004 | T033, T059, T070 | QA closed; code/drill pending |
| N2 | High | Authorized provider-enforced quiescence change-record: issuer/signature, provider audit evidence, scope, TTL ≤5 min, post-commit/pre-create verification; stale/forged/wrong-scope manual-only | A | 335, 370, 377 / UAT-004 | T021, T022, T070 | QA closed; code/drill pending |
| N3 | Medium | Migration ALTER lock/statement timeouts + safe rerun; T070 deploy/readiness executes Expand completion and fails closed | A | 001, 003, 322 / UAT-001 | T006, T009, T070 | QA closed; code pending |
| N4 | Medium | Explicit aging precedence: `refund_failed` terminal outcome > admission > state-entry > created-at fallback | A | 387 / UAT-004 | T057, T061 | QA closed; code pending |
| N5 | Medium | Current v1.11/run #13 metadata, T009 `[DB]` routing, RTM spec/line references | A | 355 / UAT-007 | T009, T098 | QA closed; governance pending |
| N6 | Medium | Hierarchical timing-wheel with non-empty bitmasks/cursor jump, lazy versions, sparse-TTL/long-idle oracle | A/B | 259 / UAT-001/007 | T010, T086 | QA closed; code pending |
| A1 | High | Finalization acquires preceding locks in NFR-1707 order and refund lock last; CAS+FR-1704 effects atomic | A | 378 / UAT-004 | T022, T059 | QA closed; code pending |
| A2 | Medium | Outbox `finish` and `fail` use id+status+lease-token CAS; N-1 stale-fail parity | A | 343, 364 / UAT-001/003 | T050, T058, T070 | QA closed; code/drill pending |
| A3–A7 | Medium/Low | Aging precedence, exact membershipId/job/deploy oracles, T009 DB routing, current metadata and TC-387 forward/reverse trace | A | 014, 078, 259, 322, 365, 387 / UAT-001/004/007 | T009, T010, T033, T070 | QA closed; code/governance pending |

## 6.4 Final Review Closure RV-01–RV-04 / Analyze C1/M1/M2

| Risk | Severity | Решение в QA | Wave | TC / UAT | Task | Статус |
| :--- | :---: | :--- | :---: | :--- | :--- | :--- |
| RV-01 | High | Typed staff route `changeRecordId` ingress, server-side durable record/provider lookup, `REFUND_QUIESCENCE_REQUIRED` negatives | A | 335, 374, 377 / UAT-004 | T022, T068 | QA closed; code pending |
| RV-02 | High | Provider-verified exclusion of all Dashboard/other-key writers; restricted key alone rejected; issuer/key-id/signature/scope/TTL/pre-create checks | A | 377 / UAT-004 | T021, T022, T070 | QA closed; code/drill pending |
| RV-03 | Medium | `order.refund_requested.entered` on paid-resolution and retry transitions | A | 335, 374 / UAT-004 | T022, T061 | QA closed; code pending |
| RV-04 | Low | Correct EDGE reverse annotations and forward entries | A | 030, 047, 074, 075, 360 | T059, T072 | QA closed |
| C1 | Critical | NFR-1703 explicit ST/DT/DT+ST via TC-352/364/373; 13/13 technique sets | A | 352, 364, 373 / UAT-001/007 | T070, T096 | QA closed; drill pending |
| M1 | Medium | EDGE-10/12/13/20/21/23/24/28 forward/reverse references synchronized | A | 030, 047, 074, 075, 360 | T059, T072 | QA closed |
| M2 | Medium | Canonical origin union includes `web-cancel` in data-model/contracts/spec | A | 364, 365 / UAT-001/004 | T022, T033, T070 | QA closed |

## 6.5 Qoder Gate Closure F1–F4

| Risk | Severity | Решение в QA | Wave | TC / UAT | Task | Статус |
| :--- | :---: | :--- | :---: | :--- | :--- | :--- |
| F1 | High | Protected ops request/verify/status control-plane, two-person Stripe evidence, issuer bootstrap/rotation, staff changeRecordId lookup; no evidence → manual-only | A | 377 / UAT-004 | T022, T073 | QA closed; code/runbook pending |
| F2 | Medium | AES-256-GCM sealed outbox destination, in-memory decrypt, historical plaintext cleanup, 30-day physical purge | A | 348, 365 / UAT-003/005 | T050, T077 | QA closed; code pending |
| F3 | Medium | Initial web/Telegram refund admission writes immutable state-entry audit | A | 365, 370 / UAT-003/004 | T033, T051, T059 | QA closed; code pending |
| F4 | Medium | `202 RefundAdmissionAccepted` for retry/refund-admitting approve; exact `200` reject/no-op shapes | A | 335, 374 / UAT-004 | T022, T068 | QA closed; code pending |

## 6.6 Analyze Gate Closure A1–A3

| Risk | Severity | Решение в QA | Wave | TC / UAT | Task | Статус |
| :--- | :---: | :--- | :---: | :--- | :--- | :--- |
| A1 | High | T076 is final `bookingService.ts` owner; T077 only `gdprPurge.ts`; no shared-file conflict and graph remains 78 edges | A | 076–077 | T076, T077 | QA closed |
| A2 | Medium | Forward AC links added for TC-059/382, 323/352, 364/365 and TC-364 US2/US4 traces | A | 059, 323, 352, 364–365, 382 | T059, T070, T096 | QA closed |
| A3 | Low | FR-1707 DT-03+BVA/ST 380; NFR-1703 DT 364/373, ST 352/373 anchors match actual technique labels | A | 380, 352, 364, 373 | T070, T096 | QA closed |

## 6.7 Integration Closure H1/H2/M1

| Risk | Severity | Решение в QA | Wave | TC / UAT | Task | Статус |
| :--- | :---: | :--- | :---: | :--- | :--- | :--- |
| H1 | High | OWNER+DevOps allowlist+trusted-ops signer with dedicated proof secret/`_NEXT`/nonce; distinct requester/verifier actors; auth/separation/rotation negatives | A | 377 / UAT-004 | T022, T068, T073 | QA closed; code pending |
| H2 | High | T052 owns redaction; stable lookup key + `meta_json.toChatRef` card-bound lookup; enqueue seals once; `enqueueFromStored` pass-through; sealed fixtures | A | 193, 348, 364, 371 / UAT-003 | T050, T052, T059 | QA closed; code pending |
| M1 | Medium | T050 owns rotation script; worker quiesce + resumable bounded dedicated-key old→next re-encrypt+verify; zero undecryptable rows; lookup/global Payload secrets unchanged | A | 348 / UAT-005 | T001, T050, T073 | QA closed; code/runbook pending |

## 6.8 Integration Closure INT-F1–F4

| Risk | Severity | Решение в QA | Wave | TC / UAT | Task | Статус |
| :--- | :---: | :--- | :---: | :--- | :--- | :--- |
| INT-F1 | High | `redaction.ts` owner T052 reads stored ciphertext+chatRef and calls `enqueueFromStored` before T059 | A | 364 / UAT-003 | T052, T059 | QA closed |
| INT-F2 | High | Dedicated `TELEGRAM_OUTBOX_KEY`/`_NEXT` и stable `TELEGRAM_OUTBOX_LOOKUP_KEY`; global `PAYLOAD_SECRET` not rotated | A | 348, 364 / UAT-003/005 | T050, T073 | QA closed |
| INT-F3 | Medium | Rotation script has T050 BE owner, package command, resumable batches, verify/evidence and nonzero failure contract | A | 348 / UAT-005 | T001, T050 | QA closed |
| INT-F4 | Medium | Dedicated proof/issuer secrets, trusted signer bootstrap and `_NEXT` dual-key rotation; global Payload secret never exposed | A | 377 / UAT-004 | T022, T073 | QA closed |

## 6.9 Integration Analyze Closure IA1–IA3

| Risk | Severity | Решение в QA | Wave | TC / UAT | Task | Статус |
| :--- | :---: | :--- | :---: | :--- | :--- | :--- |
| IA1 | High | Per-origin CAS: staff refund_requested; paid-resolution paid_requires_resolution; web/Telegram completed→refund_requested; state-entry audit atomic | A | 365 / UAT-003/004 | T033, T051 | QA closed |
| IA2 | Medium | UAT-003 card-bound/plaintext/redaction steps; UAT-005 rotation quiesce/resume/counts/zero-failure/key-switch steps | A | 348, 364 / UAT-003/005 | T050, T052, T073 | QA closed |
| IA3 | Low | Current plan/spec/TC line refs synchronized; historical reviews remain lineage | A | 280, 333 | T098 | QA closed |

## 7. Quickstart-related verification filters

| Фильтр | Область | Обязательные TC |
| :--- | :--- | :--- |
| `pnpm test:int -- schema-parity` | empty migrate / non-transactional Expand completion / push parity / aligned-ledger rerun, valid concurrent indexes/FKs, full enum labels, allowlist, down guard | 001–013, 367–368 |
| `pnpm test:int -- payments-webhooks prepaid-booking refunds-guards` | event dedup, `package_refund_markers`, finality, aged key, retry generation/key, stale CAS, amounts, aging, rollback replay | 019–073, 336, 356–357, 360–370, 372, 376–379, 387 |
| `pnpm test:int -- memberships-ledger memberships-settlement` | factual membership, three restore branches, generation, real `23P01` | 078–104, 351, 357, 362–363, 380, 382 |
| `pnpm test:int -- telegram-outbox staff-card gdpr-purge owner-alerts` | lease/barrier/client durable job/retention/UTC alerts/refund aging | 193–226, 234–241, 272–287, 337, 343–345, 358–359, 365–366, 371, 375, 381, 383–387 |
| `pnpm test:e2e -- memberships` | protected POST, no GET mutation | 183–185, 338–342 |
| `pnpm test:int -- availability-perf hygiene client-ip` | Wave B perf/hygiene; Wave A caps | 242–259, 300–321, 346 |
