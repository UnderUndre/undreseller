# SpecKit Analyze: 016-subscriptions

**Reviewer**: analyze (Claude self-consistency)
**Reviewed at**: 2026-11-22T07:24:34+04:00
**Commit**: 1f9a55f496bcd9fbaf1a3b86874dc4fad0de2a75
**Artifacts**: spec.md (v1.1), plan.md, research.md, data-model.md, contracts/memberships-api.md, quickstart.md, tasks.md, qa/{rtm-matrix,test-cases,uat-scenarios,regression-suite}.md, requirements-audit.md (PASS), checklists/requirements.md

## Findings

| ID | Category | Severity | Location(s) | Summary | Recommendation |
|----|----------|----------|-------------|---------|----------------|
| F1 | Inconsistency | **HIGH** | data-model.md §3 vs tasks.md T014 vs spec.md §3 | Partial UNIQUE index `memberships(client_id, plan_version_id) WHERE active` блокирует второй пакет того же плана, а spec-кейс «второй пакет = второй grant» и тест T014 этого требуют | Ограничить unique только subscription-членствами: `WHERE status IN (...) AND grantSource='subscription'`; пакеты = отдельные строки |
| E1 | Coverage gap | **HIGH** | spec.md §3 (edge «уход PERFORMER») | Edge-кейс деактивации планов при уходе PERFORMER (каскад + уведомления клиентов) не имеет ни задачи, ни TC | Расширить FR-1616 + T031 + TC-016-038 описанием каскада |
| G1 | Agent routing | MEDIUM | tasks.md (T012, T020) | Оба таска расширяют `webhookHandlers.ts` (grant на `payment_intent.succeeded` / 7 новых событий), но общая зависимость в графе не объявлена | Добавить ребро `T012 + T019 + T005 → T020` |
| G2 | Agent routing | MEDIUM | tasks.md (T002) | Fixture builder не имеет исходящих рёбер (orphan); все int-наборы неявно от него зависят | Добавить `T002 → T005, T006` + пометить Phase 2 как sync barrier для тестовых наборов |
| G3 | Agent routing | MEDIUM | tasks.md Agent Summary | BE-счётчик 19, фактически 22 задачи (T005–T008, T010–T012, T014–T018, T019–T020, T022–T028, T031) | Исправить счётчик |
| G4 | Agent routing | MEDIUM | tasks.md (T033) | `[PERF]` зависит только от T006; канон dispatch: `[PERF]` зависит от `[E2E]` (нельзя оптимизировать неработающее) | Ребро `T029 + T006 → T033` |
| C1 | Underspecification | MEDIUM | plan.md (Wave-контур), tasks.md (T032) | Go/no-go критерии Wave 2 не квантифицированы («пилот W1» без порога) | Зафиксировать порог: ≥1 живой мастер, ≥5 проданных пакетов, ≥2 повторных визитов по пакетам за 2 недели пилота |
| F2 | Inconsistency | LOW | plan.md Summary | «~15 FR» при фактических 16 (FR-1601..1616) | Исправить на 16 |
| B1 | Ambiguity | LOW | contracts §2 | Union-ответ purchase `{orderId,…} \| {checkoutUrl}` без дискриминатора | Добавить `type: 'package' \| 'subscription'` |
| A1 | Duplication | LOW | spec §1.2 / plan.md / tasks.md | Волновой разрез описан трижды (срез каждого артефакта) | Принято как осознанное дублирование (каждый артефакт самодостаточен); не фиксить |

## Coverage Summary

| Requirement Key | Has Task? | Task IDs | Notes |
|-----------------|-----------|----------|-------|
| FR-1601..1603 | ✅ | T003, T004, T007, T008, T010 | версии/RBAC/капы |
| FR-1604 | ✅ | T011, T012, T013, T014 | |
| FR-1605 | ✅ | T005 | Risk 20, полный набор (DT-1/EC-1) |
| FR-1606 | ✅ | T006, T023 | Risk 20 (DT-2/EC-2) |
| FR-1607 | ✅ | T015, T016, T018 | |
| FR-1608 | ✅ | T017, T018 | |
| FR-1609 | ✅ | T013 | |
| FR-1610 | ✅ | T026, T028 | |
| FR-1611 | ✅ | T019, T021, T022 | |
| FR-1612 | ✅ | T020, T022, T030 | Risk 20 (DT-3/EC-3) |
| FR-1613 | ✅ | T023, T025 | |
| FR-1614 | ✅ | T024, T025 | |
| FR-1615 | ✅ | T027, T028 | |
| FR-1616 | ⚠️ частично | T031 | **E1**: каскад ухода PERFORMER не описан в T031 |
| NFR-1601..1610 | ✅ | T001, T004, T006, T030, T033, T035 | perf/security/i18n/gdpr/legal приписаны |
| SC-1601..1606 | ✅ | UAT-1..4 + TC-016-039/043 | measurable |

## Constitution Alignment Issues

- Нарушений нет. X (Expand-only Phase 1, down()-проверка) ✅; XII (контур: audit PASS → test-design артефакты; qa-signoff впереди) ✅; VII-B (BP v2.8.0 до plan) ✅; IX (planning branch) ✅; XIV (W2-гейт T032, но см. C1 — порог не квантифицирован) ⚠️ MEDIUM; VI (гейт до implement — не нарушен, ревью впереди) ✅.

## Commercial / Business Plan Alignment

- Plan files loaded: `undreplans/docs/projects/undreseller/undreseller-business-plan.md` v2.8.0 (packaging delta закоммичен `90e6b9e`, тег `bizplan/016-subscriptions/v1`).
- Focus/hard laws checked: чеки лестницы Sprint B/Fork не меняются (упаковка, не прайсинг); Stripe Billing = PaymentAdapter seam extension, не новая интеграция; W2 гейт = Constitution XIV.
- Findings: **No commercial drift detected**.

## Unmapped Tasks

- Нет: все 35 тасок мапятся на FR/NFR/SC через RTM. T002 orphan по графу зависимостей (G2), но по содержанию мапится (fixtures для всех int-наборов).

## Metrics

- Total Requirements: 26 (16 FR + 10 NFR)
- Total Tasks: 35
- Coverage % (requirements with ≥1 task): 96% (25/26; FR-1616 частично — E1)
- Ambiguity count: 1 (B1) + 1 unquantified gate (C1)
- Duplication count: 1 (A1, accepted)
- CRITICAL count: 0
- HIGH count: 2 (F1, E1)
- MEDIUM count: 5 (G1, G2, G3, G4, C1)
- LOW count: 3 (F2, B1, A1)

## VERDICT

```yaml
verdict: HIGH
reviewer: analyze
reviewed_at: 2026-11-22T07:24:34+04:00
commit: 1f9a55f496bcd9fbaf1a3b86874dc4fad0de2a75
critical_count: 0
high_count: 2
medium_count: 5
low_count: 3
```

## Next Actions

- Verdict **HIGH**: rework перед implement. Ремедиация F1/E1/G1–G4/C1 (+LOW по возможности) → re-run `/speckit.analyze` → ожидаемый PASS → затем `/speckit.review` ×2 внешних (гейт VI).
- Владелец пред-одобрил фикс-проход («фиксов после анализа») → remediation применяется следующей транзакцией.
