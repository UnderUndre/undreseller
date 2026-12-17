# Research and Decision Register — 020

**Status**: decisions are design candidates; unresolved items block relevant
implementation until verified. No spike or provider call has run.

| Topic | Decision / rationale | Alternatives and unresolved work |
|---|---|---|
| Database | Enforce configured external-only selection before embedded fallback. | Do not remove intentional local development PGlite. Validate actual mode matrix and connection failure. |
| Booking | Serialize by existing resource lock and compare each existing reservation's own protected interval. | GiST currently covers actual intervals only; verify concurrent and all writer paths before relying on any one check. |
| Date and 017 | Shop-local date throughout; 017 owns DST conversion. | Do not copy a second timezone algorithm. Confirm 017 status and one owner. |
| Rewards | Prefer one atomic state + reward transaction when practical; otherwise a durable idempotent recoverable state machine. | Verify existing transaction boundaries and unique constraints before deciding. Never claim replay is safe without tests. |
| Wallet | Preserve the existing salted hash; investigate issuing a separate pass with a new serial and token hash. [Apple's documented update protocol](https://developer.apple.com/documentation/walletpasses/adding-a-web-service-to-update-passes.md) says an updated pass keeps its authentication token and serial. | Existing hash cannot recover the old token. A new token for the same serial is not a documented update; do not assume multiple per-serial tokens work. Validate separate-pass coexistence, fan-out to registered devices, revocation, capacity and UX. Rotating the only hash is rejected. |
| Email | Default to `unknown` and hold on ambiguous response; provider acceptance is not inbox delivery. [Resend documents](https://resend.com/docs/dashboard/emails/idempotency-keys) an optional `Idempotency-Key` and a 24-hour retention window for its send endpoint. | Validate that the actual adapter, every caller, request payload and retry timing satisfy this contract before allowing any automated retry; after the window, hold unless safely reconciled. Other providers may differ. No end-to-end exactly-once guarantee. |
| Alerts | Admin-only delivery log within 60 seconds after classification while DB is available; configured staff Telegram adds an outbox message. | A log is pull-based, outbox enqueue is not proof of receipt, and DB failure must surface internally. |
| Availability | Existing p95 target uses synthetic HTTP profile in NFR-020-04. | It is not representative production capacity; preserve the real limiter and record cache behavior. |
| Rollback | Inventory all 018/019 affected objects, protect pre-DDL checks against concurrent writers, and refuse if populated. | If locking or transactional DDL cannot be verified, do not advertise a safe down migration. |

Additional Wallet evidence: `src/app/api/wallet/v1/passes/[passTypeId]/[serialNumber]/route.ts`
authenticates the request but builds the update without passing an authentication
token; `registerAppleDevice` in `src/lib/walletPasses/apple.ts` stores only one
device identifier per pass. Both paths require protocol-level validation for
FR-020-07, including repeated updates and registration from multiple devices.
The existing migration declares `wallet_passes.serial_number` unique but does
not declare a reservation/platform uniqueness constraint; confirm the complete
schema and all consumers before using a new serial per issuance. An update
response must preserve the verified request token for that serial as required
by Apple's protocol; it need not persist the plaintext token.

**Additional protocol blocker, statically verified**: `buildPkpassZipBuffer`
in `src/lib/walletPasses/apple.ts` creates a raw `crypto.sign` signature or an
HMAC fallback, and its archive contains only `pass.json`, `manifest.json` and
`signature`. [Apple's pass-building specification](https://developer.apple.com/documentation/walletpasses/building-a-pass.md)
requires a detached PKCS #7 signature using the pass-type signing certificate
and required pass images. The current output is therefore not evidence of a
valid distributable pass. An actual Apple-compatible signing pipeline, complete
manifest and required assets, certificate-chain verification, and simulator or
device acceptance are prerequisites for claiming FR-020-07. Never substitute
the HMAC fallback as a production signature. No certificate, device, simulator
or installed-pass behavior was examined in this investigation. A device may
overwrite a pass with the same pass-type identifier and serial; distinct serials
are therefore necessary for two passes to coexist on one device, but this
alone does not prove that the proposed integration is correct.

**Email caller inventory, static**: `sendEmail` is used by confirmation and
reminder in `src/jobs/bookingEmail.ts`, three paths in
`src/lib/waitlist/waitlistService.ts`, and intent in
`src/lib/booking/intentService.ts`; order access instead calls
`payload.sendEmail` in `src/components/forms/FindOrderForm/sendOrderAccessEmail.ts`.
The 018 rebook and review sweeps currently do not call the Resend adapter for
their email-only branches. Trace the upstream schedulers and all other
transports as well: the call-site list is not proof that all retries are known.
The adapter passes no idempotency key and creates a random ID if a successful
response has no ID; its logger is best-effort. Confirmation retries up to five
times, and reminder clears its timestamp on any thrown error. These facts do not
establish provider acceptance or safe replay. A transport-level global change
must preserve each caller's public contract and cover every affected caller, not
only booking jobs.

Test-environment evidence: `vitest.setup.ts` invokes `dotenv.config()` before
loading test settings and the normal Vitest configuration targets the
integration directory. Do not run that harness here without authorization to
read its environment files and independently verified isolated DB targeting.
Payload-push-managed test databases do not by themselves validate the actual
ordered migrations. `tests/int/schema-parity.int.spec.ts` separately creates,
migrates and drops scratch databases using CLI helpers; it is included by the
normal integration test glob. No suite was started here. Those create/drop
operations require independently verified isolation and explicit authorization
in a shared environment.

## Timeboxed validation

Before selecting the wallet and delivery implementations: timebox each research
spike to 4 hours, record protocol cases and pass/fail results, and stop for an
owner decision if unresolved. Minimum wallet checks: both old and newly issued
credentials succeed in their respective registration/update scenarios (2/2),
a revoked credential succeeds in none (0), and no plaintext token is stored
(0 occurrences in inspected test persistence/logs). Provider investigation
must document whether safe reconciliation/idempotency is actually supported;
otherwise unknown stays on hold. For the performance spike use the exact sample
and p95 threshold in NFR-020-04. Record memory and throughput observations
without inventing acceptance thresholds. Experimental code must remain outside
production, be discarded after the spike, and never be merged or copied into
production; production is written separately against reviewed contracts.
