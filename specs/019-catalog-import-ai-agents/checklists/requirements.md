# Specification Quality Checklist: 019 — Catalog Bulk Import, AI Agent Interfaces & Onboarding UX

**Purpose**: Validate specification completeness, codebase grounding, security rigor, and clarity before proceeding to `/speckit.requirements-audit` and `/speckit.full-plan`.
**Created**: 2026-12-12
**Feature**: `specs/019-catalog-import-ai-agents/spec.md`

## Content Quality

- [x] Focused on user value, business workflows, security boundaries, and deterministic contracts
- [x] Codebase-grounded: all referenced collections, globals, and fields verified directly against `src/` (`Products`, `Categories`, `Media`, `Resources`, `WeeklyHours`, `AvailabilityExceptions`, `MembershipPlans`, `AuditEvents`, `Users`, `ShopSettings`, `FeatureSettings`, `localLlmClient.ts`)
- [x] All mandatory sections completed (Definitions, Baseline, Wave 1/2/Out-of-Scope, User Scenarios US1–US7, FR-019-01..18, NFR-019-01..10, Security/STRIDE/7-Axis Governance, Data Contracts, Success Criteria, Fallbacks/Edge Cases/Verification Gates)
- [x] Business Plan Gate satisfied (`specs/019-catalog-import-ai-agents/business-plan-waiver.md` created; no `docs/**/*business-plan*.md` present)

## Requirement Completeness

- [x] Zero `[NEEDS CLARIFICATION]` placeholders left unresolved inside `spec.md`
- [x] Every Functional Requirement (`FR-019-01` .. `FR-019-18`) is unambiguous, testable, and verifiable
- [x] Non-Functional Requirements (`NFR-019-01` .. `NFR-019-10`) are explicitly quantified (500 MB RSS, p95/p99 latencies, token budgets `<= 7,200` / `<= 900`, `0` High/Critical CVEs, chunk size 25, `<= 30s` migrations)
- [x] All acceptance scenarios define clear Given/When/Then outcomes and independent test procedures
- [x] All edge cases identified (slug collisions, free add-on `depositAmount === 0` parity with `014`, Cyrillic transliteration, partial batch failure, interrupted browser staging, referential safety on rollback, `Resources.feedTokenVersion` stripping)
- [x] Scope clearly bounded with explicit Wave 1 / Wave 2 separation and Via Negativa Out-of-Scope table
- [x] Pre-implementation verification gates explicitly logged (`#16091` BulkEdit check, `@modelcontextprotocol/sdk >= 1.32.0` lockfile check, DB `localization` prerequisite for US7)

## Security, Privacy & Calibration

- [x] OWASP Agentic ASI01 / MCP03 / MCP06 data-vs-instruction boundary enforced deterministically (draft-only, no delete, `overrideAccess: false` + `user: actorUser`)
- [x] Memory-fencing & ZIP-bomb / SSRF / CSV formula-injection / Origin-check / dual kill-switch controls specified with exact limits
- [x] External vendor-blog benchmarks explicitly tagged `[HEURISTIC]` `[UNRELIABLE: LEVEL 3]` and separated from deterministic engineering acceptance criteria
- [x] Dependencies and assumptions clearly documented without leaking unverified claims

## Notes

- **Audit Pass Result**: All checklist items passed on initial validation.
- **Notable Codebase Ground-Truth Catches Applied**:
  1. Verified `src/payload.config.ts` currently has **no Payload DB `localization`** block — explicitly gated US7 (`FR-019-17`) behind a DB localization prerequisite so Wave 1 has zero hidden migration blockers.
  2. Verified `src/collections/Users/index.ts` currently does **not** enable `useAPIKey: true` — explicitly specified scoped `OWNER`-only API key enablement in `FR-019-05`.
  3. Verified `src/collections/Products/index.ts` includes `014` free add-on deposit exception (`addOn === true && priceInUSD === 0 && depositAmount === 0`), `018` fields (`rebookIntervalDays`, `intakeFormSchema`, `reviewsEnabled`), and named `meta` tab (`#16091` relevance).
  4. Verified `src/collections/Resources.ts` contains credential field `feedTokenVersion` (`adminOnlyFieldAccess`, `readOnly`) — explicitly stripped/rejected in `FR-019-02`.
  5. Verified `src/collections/Media.ts` requires `alt` — explicitly added deterministic `alt` fallback in `FR-019-02` and `FR-019-16`.
