# SpecKit Analyze: 016-subscriptions

**Reviewer**: analyze (Claude self-consistency)
**Reviewed at**: 2026-11-22T07:40:00+04:00 (run #2 — re-run после remediation analyze#1)
**Commit**: 7326ee4 (remediation) · предыдущий run#1: cd4cd0b (VERDICT HIGH), 1f9a55f (артефакты)
**Artifacts**: spec.md (v1.2), plan.md (v2), research.md, data-model.md (v2), contracts/memberships-api.md (v2), quickstart.md, tasks.md (v2), qa/{rtm-matrix,test-cases,uat-scenarios,regression-suite}.md (v2), requirements-audit.md (PASS), checklists/requirements.md

## Remediation Verification (run #1 → run #2)

| ID | Severity | Remediation | Status |
|----|----------|-------------|--------|
| F1 | HIGH | data-model §3: partial unique ограничен `grant_source='subscription'`; package-членства = отдельные строки → spec-кейс «второй пакет» и T014 легальны | ✅ RESOLVED |
| E1 | HIGH | FR-1616 расширен каскадом ухода PERFORMER (планы → inactive, outbox-уведомления, визиты по expiresAt); T031 scope + TC-016-038 обновлены | ✅ RESOLVED |
| G1 | MEDIUM | Ребро `T012 + T019 + T005 → T020` объявляет shared-file порядок `webhookHandlers.ts` | ✅ RESOLVED |
| G2 | MEDIUM | Ребро `T002 → T005, T006`; fixtures используются всеми int-наборами через Phase 2 barrier | ✅ RESOLVED |
| G3 | MEDIUM | Agent Summary: BE = 22 (2+2+22+4+1+1+1+1+1 = 35 ✅) | ✅ RESOLVED |
| G4 | MEDIUM | Ребро `T029 + T006 → T033` (`[PERF]` после `[E2E]` по dispatch-канону) | ✅ RESOLVED |
| C1 | MEDIUM | Go-порог W2 квантифицирован: ≥1 мастер, ≥5 пакетов, ≥2 повторных визита / 2 недели (plan.md Wave-контур + T032) | ✅ RESOLVED |
| F2 | LOW | plan.md Scale/Scope: 16 FR + 10 NFR | ✅ RESOLVED |
| B1 | LOW | Purchase-ответ с дискриминатором `type: 'package' \| 'subscription'` | ✅ RESOLVED |
| A1 | LOW | Волновой разрез в трёх артефактах — осознанное дублирование, принято | ⚪ ACCEPTED |

## Findings (run #2)

| ID | Category | Severity | Location(s) | Summary | Recommendation |
|----|----------|----------|-------------|---------|----------------|
| A1 | Duplication | LOW | spec §1.2 / plan.md / tasks.md | Волновой разрез описан трижды (осознанно: каждый артефакт самодостаточен) | Не фиксить |

## Coverage Summary

| Requirement Key | Has Task? | Task IDs | Notes |
|-----------------|-----------|----------|-------|
| FR-1601..1616 (16) | ✅ | RTM v2: полное покрытие, включая FR-1616 (T031 + TC-016-038) | 100% |
| NFR-1601..1610 (10) | ✅ | T001, T004, T006, T030, T031, T033, T035 | 100% |
| SC-1601..1606 (6) | ✅ | UAT-1..4 + TC-016-039/043 | measurable |

## Constitution Alignment Issues

- Нарушений нет. X ✅ (Expand-only, down()); XII ✅ (audit PASS → qa-контур полный, Risk≥20 → DT/ST/EC/UAT); VII ✅ (теги всех стадий); VII-B ✅ (BP v2.8.0 до plan hardening); IX ✅ (planning branch); XIV ✅ (W2-гейт квантифицирован); VI ⏳ (не нарушен: implement не стартовал, внешние ревью впереди).

## Commercial / Business Plan Alignment

- Plan files loaded: BP v2.8.0 (`90e6b9e`, `bizplan/016-subscriptions/v1`).
- Findings: **No commercial drift detected** (чеки лестницы не меняются; Stripe Billing = seam extension; W2 гейт = XIV).

## Unmapped Tasks

- Нет (35/35 тасок в RTM).

## Metrics

- Total Requirements: 26 (16 FR + 10 NFR)
- Total Tasks: 35
- Coverage %: 100% (26/26)
- Ambiguity count: 0
- Duplication count: 1 (accepted LOW)
- CRITICAL count: 0
- HIGH count: 0
- MEDIUM count: 0
- LOW count: 1 (accepted)

## VERDICT

```yaml
verdict: PASS
reviewer: analyze
reviewed_at: 2026-11-22T07:40:00+04:00
commit: 7326ee4
critical_count: 0
high_count: 0
medium_count: 0
low_count: 1
```

## Next Actions

- Verdict **PASS**: гейт analyze закрыт. Далее `/speckit.review` от ≥2 внешних AI (Codex Desktop / Antigravity / Gemini CLI / Copilot / Claude в независимой сессии) → при ≥2 PASS `/speckit.implement` (Principle VI). W2-фазы (T019–T028) не стартуют до T032-пилота (XIV).
