# SpecKit Review: 017-code-review

**Reviewer**: kilo
**Reviewed at**: 2026-11-28T06:15:00Z
**Commit**: `814a55bf06830dfd77c227bdb84da95db3392577` (artifacts `specs/017-code-review/` are untracked on this commit; no stage tag created — see Gate notes)
**Artifacts reviewed**: `spec.md` v1.8, `plan.md` v1.5, `tasks.md` T001–T098, `data-model.md` v1.8, `contracts/remediation-contracts.md` v1.8, `research.md` D1–D38, `business-plan-waiver.md`, `reviews/{code-copilot,copilot,copilot-v1.4,copilot-v1.6,qoder,analyze}.md`, `.specify/memory/constitution.md` v1.10.1. `quickstart.md` / `requirements-audit.md` taken as referenced inputs (run #10 PASS, working tree).

## Summary

This is an unusually mature, internally consistent hardening spec: the money/credit/refund state machine, the Expand-only schema posture, the Telegram at-least-once outbox, and the GDPR retention matrix are all specified to a level that closes the historical audit/analyze lineage. The headline weakness is not correctness of the happy path but **operational detection of the unhappy path**: an admitted refund whose durable job never finalizes has no aging alert, and two of the DoS/spoofing controls (bounded-map eviction, `proxy`-mode IP trust) are weaker than the spec's own framing implies. No CRITICAL content findings; the gaps are HIGH/MEDIUM and addressable before implement.

## Findings

| ID  | Severity | Area | Finding | Recommendation |
| --- | -------- | ---- | ------- | -------------- |
| K1 | HIGH | Failure modes / Ops (Lens D, N) | Money-path finality is exhaustive for `paid_requires_resolution` (FR-1728 / EDGE-32: 24 h escalation to OWNER + Instance DevOps) but has **no equivalent aging detection for `refund_requested` / `refund_failed` whose durable `order-refund` job never finalizes**. If the job is dequeued and the worker crashes repeatedly, exhausts Payload retries, or the queue loses it, the order stays in `refund_requested` with the attempt barrier retained indefinitely. `refund-failed` owner alert (T057) fires only on a *definite* Stripe `failed/canceled`, not on job non-completion; R4 is a manual runbook, not a trigger. The barrier keeps money safe (no double/lost refund), but a stuck refund is silently delayed with no signal. | Add an aging sweep/alert for orders in `refund_requested`/`refund_failed` past a threshold (mirror EDGE-32), plus a runbook row; add a TC asserting a crashed/exhausted `order-refund` job surfaces an owner alert. |
| K2 | MEDIUM | Security / DoS (Lens E, F) | `setBounded` (research D12, FR-1721/NFR-1702) evicts the **oldest** entry when the map is full. Under the exact flood the cap is meant to survive, an attacker rotating keys evicts both their own and victims' active rate-limit/slot-cache entries, resetting counters/windows — i.e. the cap prevents OOM but defeats rate limiting under load. The spec frames the cap as the DoS protection and only notes "single-instance" as residual risk; the eviction-resets-window bypass is not called out. | Either use per-key TTL buckets (no eviction of live windows) or explicitly document eviction-resets-window as accepted residual risk with a test asserting an active window is not silently reset by unrelated flooding. |
| K3 | MEDIUM | Security / Trust boundary (Lens E, M) | The versioned origin-lock config + external go/no-go probe is mandated **only** for `CLIENT_IP_SOURCE=cloudflare` (FR-1721, EDGE-20, T073). `proxy` mode trusts the right-most `X-Forwarded-For` hop "appended by the instance proxy," but a Traefik/ingress that *passes through* client-supplied XFF (append vs overwrite) makes `clientIpFrom` spoofable with **no verification gate**. The two modes carry the same spoofing risk but only one is gated. | Extend the versioned proxy-config + probe requirement to `proxy` mode, or record the "proxy overwrites XFF/X-Real-IP" invariant as a verified deploy precondition with a negative test. |
| K4 | MEDIUM | DR / N-1 (Lens K, N) | The N-1 compatibility image (EDGE-29, D28, T070) is a **hand-maintained duplicate** of the money/security logic (grant_ref_id, marker, attempt, job, PI normalization, all-lot revoke) built from baseline + a reviewed backport. Correctness on rollback rests entirely on replay fixtures; there is no automated parity/behavioral check that the backport and N produce identical marker/attempt/job outcomes for a shared fixture set. Divergence (a missed branch in the backport) would surface only as a production double-grant/no-op on the first real rollback. | Add a behavioral parity test that runs the same fixture matrix against both N and the compatibility image and asserts identical ledger/marker/job/Stripe-effect outcomes, not only N-created replay. |
| K5 | LOW | Consistency (Lens A) | FR-1725's lower-bound formula references `MAX_COMPOSITE_MIN` (`dayStart − (MAX_COMPOSITE_MIN + MAX_BUFFER_MIN)`), but the constants table (data-model §8) defines `MAX_BUFFER_MIN = 240` and `MAX_ITEMS = 6` only — `MAX_COMPOSITE_MIN` is never defined in the reviewed artifacts. | Define `MAX_COMPOSITE_MIN` in the constants table (or reference the existing source constant) so the index lower bound is reproducible. |
| K6 | LOW | Edge case (Lens C) | Race: full-refund webhook wins under `refund_resolve_<orderId>` and CASes `orders.status='refunded'` (no `refund_attempt_id`). A subsequent staff `approve` CAS `WHERE status='refund_requested' AND refund_attempt_id IS NULL` returns 0 rows. `reject` from a non-`refund_requested` state is specified (`ALREADY_RESOLVED`), but **`approve` from an already-`refunded`/terminal state is undefined**. | Specify `approve` from `refunded`/terminal states as an idempotent no-op or `ALREADY_RESOLVED` with a test. |
| K7 | LOW | Schema / down() (Lens K) | `down()` (data-model §1.5) says additive `order-refund` enum labels may be removed only via "safe scratch-only reconstruction." PostgreSQL has no `DROP VALUE`; reconstruction (drop column → drop type → recreate → re-add) is fragile and underspecified as a test, and the label is harmless/additive. | Either document the exact scratch-only reconstruction procedure with a passing test, or accept the `order-refund` label as permanent (additive, non-blocking) and simplify the guard. |

## Commercial / business plan notes

- Plans loaded: `business-plan-waiver.md` (Constitution VII-B.5; BP v2.8.0).
- Focus laws / SKU floors checked: no new SKU, price, packaging, payment provider, brand surface or runtime dependency (NFR-1705). Scope is technical hardening; Via Negativa blocks Wave 2 subscription billing and new features.
- Drift: none. Waiver is justified.

## Alternative approaches considered

- K2: per-key TTL bucket limiter (no live-window eviction) vs the current oldest-eviction bounded map — worth weighing for the rate limiter specifically (slot cache is less exposed).
- K4: generate the N-1 image from the same source as N with a feature-flag/compat shim instead of a separate backport commit, to eliminate hand-maintained divergence.

## Gate & snapshot notes

- **Snapshot stage NOT created.** `specs/017-code-review/` is untracked at HEAD `814a55b` and no `spec/…` tag points at HEAD; running `snapshot-stage.ps1 -Stage review` now would tag the wrong commit (same condition copilot F1 flagged). The first reviewer in a wave should snapshot only after T098 commits the artifacts to the planning branch.
- **Constitution VI independence**: the currently recorded PASS artifacts do not satisfy the gate — `qoder` is self-consistency and explicitly not a recognized external provider; `copilot` authored the spec/audit (not independent); `analyze` is Qoder self-consistency. This `kilo` review is an independent content pass, but whether `kilo` counts as a *recognized* provider under Principle VI is the repository owner's call (the recognized table is claude/codex/antigravity/gemini/copilot). T098 still needs ≥2 recognized external PASS bound to the immutable SHA.
- Read-only: only this file was written. No source, test, artifact, git ref, or tag was modified.

## VERDICT

```yaml
verdict: MEDIUM
reviewer: kilo
reviewed_at: 2026-11-28T06:15:00Z
commit: 814a55bf06830dfd77c227bdb84da95db3392577
critical_count: 0
high_count: 1
medium_count: 3
low_count: 3
```