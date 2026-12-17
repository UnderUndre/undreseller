# Tracer Bullet and Verification — 020

**PENDING**: instructions for future execution; none has been run here.

1. Provision an explicitly isolated scratch PostgreSQL database and synthetic
   fixtures. Verify the configured target before any test, cleanup or
   migration; never point integration tests at a shared/production database.
   The normal Vitest setup loads local environment files and the integration
   glob includes `tests/int/schema-parity.int.spec.ts`, which creates and drops
   scratch databases. Do not start the suite until those effects and the target
   have been separately authorized; use an isolated runner and synthetic
   configuration, not actual customer secrets.
2. For booking, create one synthetic resource and two asymmetric-buffer
   requests; submit concurrently and assert only one protected interval
   commits. Repeat through booking and reschedule paths.
3. For email, use a fake transport: simulate provider acceptance followed by
   a lost response. Verify unknown hold and admin event; replay the job and
   verify no second send. Check public response remains unchanged.
4. For Wallet, on a fake/protocol test adapter issue and reissue a pass, then
   exercise registration/update using both credentials. Verify the revoked
   case and absence of plaintext storage. Device/protocol behavior remains
   a separate verification before release.
5. After implementation run `pnpm validate`, `pnpm lint` and the relevant
   `pnpm test:int` / E2E selectors using isolated resources, then applicable
   full gates and `pnpm build`. Record command, revision and raw evidence.
6. Measure NFR-020-04 with its 100 warm-ups and 1,000 successful samples,
   respecting the existing limiter; store raw synthetic results and calculate
   p95 from the 950th sorted sample. No result or duration is claimed yet.

No commands above authorize production access, package installation,
migrations, commits, pushes or deployment.
