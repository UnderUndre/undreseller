# Manual Cross-Artifact Analysis: 020-whole-repo-review

**Reviewer**: Copilot, manual self-consistency analysis  
**Reviewed at**: 2026-12-16T19:25:04+04:00  
**Git HEAD**: `2413244fe8d6f8ab9070ea1f05c0c3633253fda8` (`main`)

## Scope and limitations

The user previously selected a manual rerun after the required
`.specify/scripts/powershell/check-prerequisites.ps1 -Json -RequireTasks
-IncludeTasks` failed because the script is absent in `undreseller`. That
command was attempted again for this rerun and still failed. The feature
directory was supplied explicitly; this is **not** a successful automated
`/speckit.analyze` run or an independent external review.

Reviewed the spec, plan, tasks, research, data model, contracts, RTM, test
design, UAT and target constitution, using the earlier requirements audit,
readiness and synthetic verification as prior evidence. The target repository's
constitution governs its repository-specific provisions. Source code was not
re-reviewed and no application tests, provider calls, migrations or
backup/restore were run during this analysis.

The 020 directory is untracked and the living architecture file is modified.
The SHA above identifies the source baseline, **not** these uncommitted
artifacts. Input checksums appear below. The user previously declined a branch,
worktree, commit and tags; no such action is authorized by this report.

## Findings

| ID | Category | Severity | Evidence | Finding and recommended action |
|---|---|---|---|---|
| A-01 | Constitution VII, IX | CRITICAL | `plan.md` Constitution check; `tasks.md` status; Git branch and tags | The planning branch and stage snapshots are absent; 020 is untracked on `main`. A tag on HEAD would not capture the artifacts. The owner declined branch/commit/tag operations; resolve governance separately with explicit authorization or follow an applicable approved process, without representing snapshots as existing. |
| A-02 | Constitution X | CRITICAL | `data-model.md` Email operation and admin visibility, Dual-write / backfill; `plan.md` Migration and rollout; constitution X.2 | The revised plan now specifies concurrent indexes, rate-limited backfill, cutover, recovery and a Wallet dual-write protocol. However, the email phase keeps new code dormant during old reads and makes atomic writing of accepted outcomes to both representations conditional on feasibility; it does not define how every live legacy send is dual-written during phase 2 as constitution X.2 requires. Resolve the phase ordering and representation semantics without recording unknown as sent/failed, or explicitly address the incompatibility through governance. Physical DDL and runner safety also remain unverified. |
| A-04 | Gate ordering / research | HIGH | `plan.md` Constitution check and spike checklist; `research.md` timeboxed validation; `tasks.md` T009/T015 | The plan treats Wallet/provider research as a pre-implementation blocker, while T009/T015 are inside the task graph gated by analyze and independent reviews. Define and execute an authorized pre-gate research path, or explicitly separate decisions needed for planning from later implementation validation. The synthetic checks do not prove device behavior, real provider semantics or multi-worker database safety. |
| A-05 | Contract completeness | HIGH | `contracts/remediation.md` Booking-management HTTP baseline and Wallet protocol; `qa/test-cases.md` introduction | Some useful response shapes and proposed translations are recorded, but the reschedule success body is still described as a service result and Wallet protocol responses require verification; exact fixtures and oracles remain open. Inventory affected response/status/role contracts and confirm applicable protocol behavior before claiming deterministic compatibility coverage. |
| A-06 | Commercial alignment | HIGH | `spec.md` US1-US4 and commercial delta; absence of `docs/**/*business-plan*.md` and `business-plan-waiver.md` | The scope is technical hardening with no intended commercial delta, but affects user-facing booking and notifications and is not explicitly classified as chore-only. The prescribed commercial-drift pass cannot be completed without an applicable business plan or an explicit supported chore classification/waiver. Confirm applicability and check active gates; do not infer a pricing or offer change. |
| A-07 | Agent routing | HIGH | `tasks.md` T029 and Agent tag table | T029 uses `[QA]`, which is not in this analyze command's allowed agent-tag set. Reconcile the task tag and routing convention without losing real UAT/sign-off responsibility. |

### Previous A-03: addressed in design

The RTM now links each risk >=20 requirement to decision cases, state
transitions, an exploratory charter and UAT; the referenced IDs exist in the
test-design and UAT documents. This resolves the prior missing-technique
finding at the **design-traceability** level. The fixtures and runner adapters
are not implemented, test cases have not run, and independent review and UAT
remain pending; these are not represented as passed.

## Requirements coverage

This table reports **planned mapping only**. All tasks, test execution,
implementation evidence and QA sign-off remain pending.

| Requirement | Task IDs | Planned test |
|---|---|---|
| FR-020-01 | T013 | TC-020-001 |
| FR-020-02 | T004 | TC-020-002 |
| FR-020-03 | T005 | TC-020-003 |
| FR-020-04 | T006 | TC-020-004 |
| FR-020-05 | T007 | TC-020-005 |
| FR-020-06 | T008 | TC-020-006 |
| FR-020-07 | T009, T010, T011 | TC-020-007 |
| FR-020-08 | T012 | TC-020-008 |
| FR-020-09 | T014 | TC-020-009 |
| FR-020-10 | T016, T017, T020 | TC-020-010 |
| FR-020-11 | T016, T018 | TC-020-011 |
| FR-020-12 | T021 | TC-020-012 |
| FR-020-13 | T022 | TC-020-013 |
| FR-020-14 | T023 | TC-020-014 |
| FR-020-15 | T015, T016, T019 | TC-020-015 |
| NFR-020-01 | T004, T008, T025 | TC-020-016 |
| NFR-020-02 | T019, T020 | TC-020-017 |
| NFR-020-03 | T024 | TC-020-018 |
| NFR-020-04 | T003, T027 | TC-020-019 |

## Cross-checks and open release evidence

- 19/19 FR/NFR have at least one task and planned TC reference. The six
  risk >=20 rows also link decision, state, exploratory and UAT cases; this
  is design traceability, not successful execution or independent review.
- A graph check found 29 unique tasks, no unknown dependency IDs and no
  cycles. Same-file serialization is stated in the parallel-lanes section.
  Task routing is incomplete for `[QA]` (A-07).
- The prior [synthetic verification](../qa/verification-2026-12-16.md)
  reports 3 passing controls and 7 failed checks using fake DB/provider, plus
  successful toy PostgreSQL dump/restore. It is not proof of actual Apple
  Wallet acceptance, real Resend behavior, application backup/restore or
  actual PostgreSQL concurrency. Those findings remain unfixed.
- Named owners, approved recovery bounds, an application restore rehearsal,
  isolated integration/E2E, the performance run and actual UAT/sign-off remain
  release work. Their absence is not evidence of a failed implementation test.
- `reviews/` contains `code-copilot.md`, not two independent external
  SpecKit provider verdicts. Principle VI remains unsatisfied separately from
  the manual CRITICAL assessment below.

## Constitution and commercial alignment

- VII and IX: missing branch and snapshots (A-01).
- X: the email dual-write phase is still unresolved (A-02); the other newly
  documented migration controls are not yet rehearsal evidence.
- XII: previously missing risk-scaled technique links were added (A-03);
  executable fixtures, actual testing and sign-off are still pending.
- VI: two external provider reviews remain outstanding; manual analysis cannot
  substitute for the prescribed successful analyze run.
- VII-B: no matching local business plan was found under `docs`; no waiver was
  found. Scope applicability requires resolution (A-06); no commercial drift
  conclusion can be established from the available plan evidence.
- No task is marked complete; no unsupported `[x]` was identified. The
  checklists remain selected but incomplete.

## Unmapped tasks

No obviously orphaned task: T001-T003 and T024-T029 are foundations or
cross-cutting verification; T004-T023 map to the requirement groups above.
This does not certify task granularity or implementation readiness.

## Metrics

- Requirements: 19; mapped to a task and planned test: 19/19 (100%).
- Tasks: 29 unique; unknown graph IDs: 0; detected cycles: 0.
- Findings: 2 CRITICAL, 4 HIGH, 0 MEDIUM, 0 LOW.
- Ambiguity: 1 (A-06 applicability); duplication: none identified.

## Input identity

SHA-256 of uncommitted documents reviewed:

| Input | SHA-256 |
|---|---|
| `spec.md` | `8D1588C50AE3F6BEA7483B90814421D7C4B84EE24A489A05057803791246FCA1` |
| `plan.md` | `2A93052A83E676D8FF556A899260CA6DF3AD876468826E293A47E89A48F1D9D8` |
| `tasks.md` | `78A36F10E8C35A19A00AEAB7EFA847DC7FA8E0CA93F58BEED9B1C12EEAE388D6` |
| `data-model.md` | `4D6AD3329B43FFEA0463E8F562178EDDA42BCBCAF9C033847C052FD5A5105FC3` |
| `qa/rtm-matrix.md` | `481B35763794C3C997F0B887701B5DC6A6F2B506EA62529AEB2060050620650B` |
| `qa/test-cases.md` | `B7FF4B85953FB7735151CB507C9399476BAA7829CEF6A8846997CECEA65C48AF` |
| `qa/verification-2026-12-16.md` | `259C480A83D7287A362F1900B8A07A771B80AC842151468FE26AD92EE25E133A` |

## VERDICT

```yaml
verdict: CRITICAL
reviewer: copilot-manual
reviewed_at: 2026-12-16T19:25:04+04:00
commit: 2413244fe8d6f8ab9070ea1f05c0c3633253fda8
critical_count: 2
high_count: 4
medium_count: 0
low_count: 0
```

This is a manual assessment, not a successful formal prerequisite check.
Implementation remains blocked. Resolve A-01, A-02 and A-04–A-07, restore the required
prerequisite tooling and rerun formal analysis; then obtain two independent
provider reviews. Do not treat this report as permission to create a branch,
commit, tag, access production or override a gate.
