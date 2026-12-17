# 020 Readiness Checklist

All items are pending, not assertions about the current system.

## API, security and privacy
- [ ] Same public order-access response for absent order and delivery error; no tokens/addresses in logs or alerts.
- [ ] Server-verified account binding; wallet credentials and revocation checked; protected evidence reads audited or denied.
- [ ] Existing rate limits retained; dependency and license findings assessed without unapproved installs.

## Migration and operational readiness
- [ ] Inventory 018/019 objects; test empty/populated and concurrent rollback on scratch DB.
- [ ] Verify expand, old/new compatibility, worker drain, backfill and separately approved contract.
- [ ] Name operators; verify data environment, backup/restore and forward-recovery plan before deployment.
- [ ] Admin-visible failure/unknown event and optional Telegram enqueue verified; classify behavior when DB or outbox fails.
- [ ] Review applicable regulatory obligations, retention and sanitized evidence; no unsupported compliance claim.
- [ ] Resolve operational checklist gaps: agreed recovery bounds, backup retention and restore evidence, escalation and rollback triggers.

## UI, performance and release
- [ ] Keyboard/screen-reader error feedback; `ru` and `en` cancellation/reschedule checks.
- [ ] Run NFR-020-04 synthetic benchmark, retain raw samples and record actual results.
- [ ] Complete and dispose of the timeboxed Wallet/provider spikes; record results and clean-room implementation decision.
- [ ] Complete QA design, actual execution, residual-risk acceptance and real UAT/sign-off.
- [ ] Commit planning artifacts on correct branch, snapshot stages and capture immutable SHA.
- [ ] Obtain analyze PASS and two independent external AI review PASS verdicts before implementation.
