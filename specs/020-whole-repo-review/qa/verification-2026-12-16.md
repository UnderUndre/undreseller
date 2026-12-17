# Synthetic Verification — 020

**Result: FAIL / INCOMPLETE.** This is baseline evidence, not implementation
QA, a provider integration certification, an Apple Wallet acceptance test or a
recovery sign-off. Source revision:
`2413244fe8d6f8ab9070ea1f05c0c3633253fda8`; the three inspected source files
below had no local modifications when tested. No project environment files,
real credentials, production service, shared database or migration were used.

## Wallet and email: synthetic checks

An isolated Node process loaded the actual TypeScript functions with `tsx`.
The process cleared inherited environment variables other than OS process
basics and set only synthetic configuration. Its Payload database was a fake
in-memory executor and all email requests used a fake `fetch`; no HTTP request
was sent. The reminder test invokes the real `runReminderSweep` and
`sendEmail` code with a fake DB that models the expected query sequence, not a
real PostgreSQL transaction or concurrent workers. The script exited 1:
**3 checks passed, 7 failed**.

| Result | Observation |
|---|---|
| PASS | A first pass built with a supplied synthetic token contains it and a web-service URL. |
| FAIL | Reissuing an existing pass returned no token; the new pass cannot retain the update credential in this scenario. |
| FAIL | A fake returned `REVOKED` row with a valid token was authenticated by the current verifier, which does not check status. This is not a real-device test. |
| FAIL | A pass signed with a newly generated synthetic RSA key verified as a direct raw signature of the manifest; this does not meet Apple's detached PKCS #7 requirement. |
| FAIL | The generated archive did not include `icon.png`. |
| PASS | An acknowledged fake-provider response with an ID preserved that ID. |
| PASS (observation) | The current adapter sent no idempotency header. A key is not itself mandatory if a safe hold/reconciliation mechanism is used. |
| FAIL | Calling the adapter again after a simulated accepted-but-lost response produced two fake-provider acceptances. This deliberately replays the adapter and does not by itself establish the behavior of every caller. |
| FAIL | A fake 200 response without a provider ID produced a locally generated ID rather than an explicitly uncertain outcome. |
| FAIL | Two reminder sweeps against the fake DB model sent twice after the fake provider accepted the first request but lost its response; the first sweep reported failure and the second reported success. |

These are reproducible focused experiments, not tests of actual Apple
certificates, PassKit registration/device fan-out, Resend behavior, real DB
transactions or all senders. Real Apple testing needs a correctly signed pass,
authorized certificate and device/simulator. Provider-specific reconciliation
and expiry behavior still require a separately authorized non-production setup.

## Synthetic backup and restore

A disposable `postgres:16-alpine` container used the locally cached image
`sha256:721873c34ceb9f8d8fc265984940dc982404c105f19ad51be9fdc5970a6080ea`.
It had no network or mounted host volumes. A new synthetic PostgreSQL cluster
was initialized inside the container; one toy table with two rows was dumped
using `pg_dump -Fc` and restored into another new database with `pg_restore`.
The restored rows and primary-key constraint matched. The container command
exited 0 and the container was automatically removed.

This establishes only that this container's basic PostgreSQL tools can restore
that toy fixture. **It does not establish that the application's schema,
customer data, backup policy, 018/019 migration guard, recovery time/point or
restore procedure works.** No project migration or backup was run; those
checks remain blocked on an approved isolated environment, actual recovery
plan and owner.

## Evidence identity

SHA-256 of tested sources:

- `src/lib/walletPasses/apple.ts`:
  `D64F314A603B900E1FC79EB577A1F4B2D7E414A8481F68039D32A7A0BD78C5C4`
- `src/lib/email/resendAdapter.ts`:
  `7041C6D69F67E2094F53086D95CECE52CC4806DEAEDBBDF0A1A7CB0D60B79B30`
- `src/jobs/bookingEmail.ts`:
  `D1D73FF733D312AF8945D45223D94CB48FF0F018DBFF789AA802CFAA13A443F3`

The temporary scripts are in this session's `files` directory:
`check-wallet-email.mjs` SHA-256
`8EBFD20F093097C9B18BF8920D28C8AD8BB79016FF43EFAAACA479D938FCCF0B`;
`synthetic-postgres-restore.sh` SHA-256
`685296FA7ACF5BB343441305054C3B83B915CE49AEDB75D760E90F39A5CAE3DD`.
They are session evidence, not committed test-suite files. No task, UAT or
release gate is marked complete.
