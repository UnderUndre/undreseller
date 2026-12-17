# Data Model and Migration Strategy — 020

Design inventory only; this is not executable SQL and no schema or migration
has been changed. Exact schema and DDL depend on research and existing migration
inventory; do not generate or run production migrations from this draft.

| Entity | Data classification | Required invariants |
|---|---|---|
| Reservation / protected interval | personal, operational | Resource-scoped transaction serializes overlapping buffered intervals; moving reservation excludes itself only. |
| Order / customer relation | personal, financial | Bind only server-verified identity; preserve guests and existing relationships. |
| Referral / rewards | personal, financial | Each eligible party receives at most one reward; failed partial work is recoverable. |
| Wallet pass / credential hash | secret-derived, operational | Preserve old and new authorized pass updates; no plaintext token persisted; revoked pass is denied. Investigate separate serials; exact model and device fan-out are unresolved. |
| Evidence audit | sensitive metadata | Every authorized evidence read is audited or denied; metadata has no raw personal data or secrets. |
| Email attempt / operator event | sensitive metadata | `accepted`, `failed`, `unknown` are distinct; unknown is held; logs omit address and token. Existing collection currently has `sent`/`failed`; additive status and kind compatibility is required before dual-write. |

## Schema evolution manifest

1. **Expand**: add the candidate tables and required indexes without changing
   old structures. On existing populated tables, add only nullable fields.
   Verify physical DDL and runner transaction boundaries before approval.
2. **Dual-write and backfill**: keep old reads while compatible new writers
   update both representations. Drain legacy writers before a backfill they
   can invalidate; extend and verify the legacy email representation before
   activating states that it cannot otherwise express. Use the bounded,
   resumable backfill contract below.
3. **Cutover**: switch reads and enable the new behavior only after the
   per-entity compatibility, reconciliation and monitoring gates below pass.
   Never infer provider non-delivery from old `failed` records or reconstruct
   an old pass token.
4. **Contract**: any removal or tightening requires a separate approval,
   evidence that old versions and clients are gone, backup and recovery plan.
   Not part of initial rollout.

Every transaction uses the repository's parameterized SQL/ORM patterns.
Existing data may be real; migration inspection, inventory, owner-approved
backup and repair plan precede any rollout. For rollback, inventory 018/019
objects; test empty and populated cases with concurrent writer exclusion and
refusal before first destructive operation. No production down is authorized.

## Initial 018/019 down-migration inventory

This list was derived statically from the two migration `down` functions and
must be checked against the actual schema and dependencies before a migration.
Do not print stored values, especially API keys.

- **018 tables**: `reviews`, `payment_links`, `wallet_passes`,
  `referral_redemptions`, `referral_codes`, `gift_card_transactions`,
  `gift_cards`, `consent_retention_exemptions`, legacy
  `consent_retention_exemption`, `booking_consent_snapshots`,
  `feature_settings`; include `feature_settings_embed_allowed_origins` and
  `feature_settings_tax_regions`, affected via `CASCADE`.
- **018 populated columns**: `slot_reservations` fields
  `consent_snapshot_id`, `intake_responses`, `rebook_prompt_sent_at`,
  `visit_closed_at`, `review_request_sent_at`; `users.messaging_consent`;
  `credit_ledger.grant_type`; `products` and `_products_v` equivalents of
  `rebook_interval_days`, `intake_form_schema`, `reviews_enabled`; and the
  nine corresponding `payload_locked_documents_rels` relationship columns.
  Defaults can populate existing rows; distinguish safe default-only data
  from meaningful values only after an owner-approved rule and tests.
- **019**: `catalog_import_batches`, its relation column
  `payload_locked_documents_rels.catalog_import_batches_id`, and
  `users.enable_a_p_i_key`, `users.api_key`, `users.api_key_index`.
  Presence checks for key fields must never emit key values.
- Also inspect dependent objects affected by `CASCADE`, enum types, indexes,
  other migrations and pre-existing objects. Refuse on unknown dependencies;
  the list above alone does not establish a safe rollback.

## Draft delivery-state model

Before any network send, create a durable uniquely keyed operation record and
claim it atomically; if persistence fails, do not send. Dispatch then transitions
to `accepted`, `failed` only on provable non-acceptance, or `unknown`.
A process crash or expired in-flight claim is `unknown`, not permission to
resend. On database failure after dispatch, the pre-existing in-flight record
must prevent old and new workers from blindly replaying; do not activate until
that guarantee is tested. Logs and alerts must not persist addresses, token
values, rendered email bodies or provider responses containing those values.

Resend's documented key retention is 24 hours, not indefinite. Any future
idempotent retry must preserve the same operation key and request payload,
use a conservatively bounded window and validate behavior under concurrent
claims, changed payload, expiry and crash. Otherwise hold for reconciliation.
The exact additive DDL and claim implementation remain a design gate.

### Candidate atomic protocol (not approved DDL)

Use an additive operation table with a unique, stable business-operation key,
opaque ID, kind, status, claim generation, claimed-at timestamp, and sanitized
outcome metadata. Store neither recipient, rendered message nor raw token in
this table. Uniqueness must identify the logical notification, including the
appropriate reservation/schedule or campaign generation; the exact key for
each sender needs review so a legitimate later notification is not suppressed.
If a message cannot be reconstructed safely without retaining its secret input,
stop and design its encrypted/retention-controlled source separately.

1. In a committed transaction insert-or-find the operation and atomically
   claim only an eligible operation. On uniqueness conflict inspect its state;
   never treat an existing `dispatching`, `unknown` or `accepted` row as
   permission to send. DB failure or an uncommitted claim means no dispatch.
2. Commit `dispatching` before the network call. The single claimant sends;
   concurrent workers do not hold a DB transaction open across the network.
   A crash at any point after the commit is conservatively ambiguous, including
   a crash immediately before the actual request.
3. Use a compare-and-set on operation ID, claim generation and `dispatching`
   to record accepted, definitive non-acceptance, or unknown, and update
   the linked legacy log in the **same database transaction**. Record
   `failed` only with evidence of non-acceptance, whether before dispatch or
   from a definitive provider response. A timeout,
   missing valid provider acknowledgement, stale `dispatching` claim, or failure
   to persist the result cannot be silently reclassified as unsent.
4. Recovery marks stale `dispatching` as `unknown` and surfaces it; the lease
   expiry is never itself a retry grant. A deliberately authorized manual
   reconciliation must produce durable audit evidence without message content
   or credentials. Any later retry is forbidden unless reconciliation or a
   separately verified provider idempotency contract makes it safe.

The claim protocol cannot protect against legacy workers that bypass it:
gate activation on draining them and prove every active dispatch path respects
the claim. Preserve existing claim markers until a reviewed compatibility plan
has converted them; existing `failed` records do not establish non-acceptance.
If the DB remains unavailable after dispatch, the previous `dispatching`
record is the durable hold; classify and alert once persistence recovers.
The 60-second operator-log requirement begins at classification with DB
available, not at an unrecorded crash.

### Per-phase recovery constraints

| Phase | Recovery action | Stop condition |
|---|---|---|
| Before expansion | Keep old release; no schema change. | No verified backup or isolated target. |
| Additive expand | Retain added objects; restore old code only if old schema behavior is unchanged. | DDL or old-reader compatibility unverified. |
| Mixed versions, gate off | Keep new dispatch behavior disabled; old semantics still apply. | Cannot identify and drain all old workers. |
| Activation | Pause all senders on fault; keep operation records and uncertain claims. | Old worker may bypass hold, or durable claim unavailable. |
| Backfill / read switch | Pause backfill, preserve checkpoint and forward-fix only; do not infer acceptance from legacy failures. | Mismatch or unknown provenance. |
| Later contract | Separate reviewed change, owner approval, restore rehearsal and rollback/forward plan. | Any old reader, unresolved hold or restore gap. |

This table is a decision framework, not evidence that reverse migrations,
locking, backup, restore or any concrete DDL are safe. Those remain release
blockers until tested against the actual schema in an authorized isolated DB.

## Per-entity expand/contract runbook

This is a reviewed-change target, not executable SQL or authorization. The
baseline `018` creates `wallet_passes` with an integer primary key, unique
`serial_number`, token hash and one nullable device/push pair. The existing
`EmailDeliveryLog` collection accepts only `sent`/`failed` and requires
`recipientHash`. Confirm the actual deployed schema, migration history,
connections and every reader/writer before approving physical names or types.

### Phase 0: eligibility and index execution

1. Record the approved target's non-secret identity, schema and migration
   versions, owner, application/worker inventory, feature-gate state and a
   verified backup plus application restore rehearsal and agreed recovery
   bounds. Unknown target, missing backup, untracked writers or an untested
   runner are stop conditions. Never inspect real data or run migrations
   merely because this document exists.
2. Create new tables separately with their primary keys and new-table
   constraints; do not modify or reinterpret existing rows. Build each required
   secondary or unique index using `CREATE INDEX CONCURRENTLY`, including the
   operation-key uniqueness and registration lookup/uniqueness indexes.
   Execute each concurrent index as an individually reviewed operation
   **outside any transaction block**; it cannot be placed in a transactional
   Payload migration. The concrete migration runner and migration-ledger
   integration must be verified in an isolated rehearsal first. If it cannot
   safely run and record that operation, stop; do not fall back to blocking
   DDL or mark the migration applied.
3. A failed/interrupted concurrent index may be invalid. Check catalog
   validity and uniqueness before proceeding; an index name alone or
   `IF NOT EXISTS` is not success. Stop and use a separately reviewed recovery
   procedure; never drop or rebuild an index without its required approval.
   Capture only index names and aggregate validation results, not customer data.

### Registration and pass issuance

| Phase | Procedure and verification | Failure disposition |
|---|---|---|
| Expand | Add a registration table keyed by pass ID and device identifier, with push token, timestamps and unique `(pass_id, device_library_identifier)`; index device lookup. Preserve `wallet_passes` columns, rows, serials and hashes. Verify FK types, permissions and concurrent indexes; no plaintext authentication token. | Gate remains off; old readers/writers stay on old columns. Retain additive objects and investigate. |
| Dual-write / backfill | Disable new multi-device issuance/registration. Drain **all** old binaries that can register, unregister, revoke, issue or send pushes; prove none can restart during this phase. Compatible N writers atomically update the old single-device projection and new table for the legacy-supported single-device case, including unregister and revocation. Keep reads on old columns. Snapshot a high-water pass ID after drain; backfill complete legacy device/token pairs idempotently by stable pass ID. Partial pairs are quarantined and counted, never silently dropped or made into valid registrations. Compare counts and key sets under restricted access without exporting device IDs/tokens. | On any concurrent legacy writer, mismatched projection, partial pair without reviewed disposition, failed checkpoint or write error, pause both writes and backfill; retain both copies and forward-repair. Do not cut over. |
| Cutover | Verify backfill complete, zero unexplained mismatches, old reader/writer drain and new push fan-out/revocation tests. Switch reads to the table, then enable multiple devices and distinct-serial reissue. Preserve each existing serial/hash; new pass rows receive fresh serial/hash. Verify Apple protocol/device acceptance before release. | Disable new issuance and pause registration/push workers. Never restart a single-device legacy writer or push reader against activated multi-device state. Preserve new rows and use reviewed forward recovery. |
| Contract | Only a later approved change may remove old device columns, after all readers/writers are retired, retention and restore are verified and no compatibility consumer remains. | No drop if any consumer, unexplained mismatch, recovery gap or pending registration exists. |

During dual-write, the old projection is authoritative only for the legacy
single-device behavior. Multiple registrations cannot be faithfully projected
to one pair; therefore they stay disabled until cutover and an N-1 binary is
not permitted to mutate or send pushes after activation. If the required drain
or atomic dual-write cannot be proven, stop rather than claim N/N-1
compatibility. Never backfill an authentication token from its hash.

For each pass, N registration/unregister writers and the backfill must acquire
the same row lock on `wallet_passes` before inspecting or changing the old
pair and registration table. Backfill reads the current pair only after taking
that lock and inserts its corresponding row in the same transaction; an
unregister under the same lock clears the old pair and removes its table row
atomically. A null pair is not inserted; a partial pair blocks that record.
Commit the batch checkpoint with the row changes. In the approved isolated
rehearsal, test both lock orders and an interrupted batch; if any writer
bypasses this locking discipline or the runner cannot hold the required locks,
pause writes and stop the rollout. This locking design is not evidence that
the existing code already provides it.

### Email operation and admin visibility

| Phase | Procedure and verification | Failure disposition |
|---|---|---|
| Expand | Add an operation table with opaque ID, stable `(kind, operation_key)` uniqueness, `dispatching`/`accepted`/`failed`/`unknown`, claim generation and timestamps; no recipient, message or secret. Add `dispatching` and `unknown` to the existing log's allowed statuses, any missing sender kinds, and a nullable unique operation link; preserve existing `sent`/`failed` rows and required salted `recipientHash`. Ship compatible OWNER-only legacy-log readers before using new values. Test actual N-1 readers, database enum changes and runner behavior: incompatibility blocks progression, not a claim of N/N-1 safety. Keep the new dispatch gate off. | Legacy operation continues unchanged; failed DDL, invalid index, permission or reader compatibility check stops rollout. If required additive DDL cannot be executed safely, stop. |
| Dual-write / backfill | Keep reads on the expanded legacy log. First route every sender and retry worker through the N bridge, drain N-1 senders and their in-flight calls, prevent their restart, and verify that no path bypasses the bridge. Preserve queued work; do not activate a sender if its existing attempts or stable business-operation key cannot be reconciled. The bridge commits the operation claim and linked legacy `dispatching` log **together before dispatch**. For an acknowledged acceptance, atomically commit operation `accepted` and legacy `sent`; for definite non-acceptance, commit `failed` in both; for ambiguity, commit `unknown` in both. Senders stay active in this phase while reads remain old. Backfill independently provable historical acceptance using immutable legacy row IDs and checkpoints; never infer non-delivery from `failed`, invent business keys, or let historical/live records suppress or duplicate one another. Quarantine unresolved provenance and reconcile before enabling affected work. | No dispatch if either pre-send write fails. A bypassing writer, unresolved key or prior attempt, unrepresentable status, failed parity check or unavailable transaction blocks that sender and cutover. If the post-send transaction fails or its commit result is uncertain, surface the error, retain the committed claim, re-read both records when DB recovers, and never resend on that uncertainty. |
| Cutover | After the live dual-write period and backfill have passed parity, concurrency, legacy-read, visibility and recovery tests, switch the OWNER-only interface to operation-based reads. Continue dual-write until a separately approved contract phase. Show `unknown` within 60 seconds of classification while DB is available. Configured Telegram gets a supplemental outbox enqueue. Preserve ambiguous operations as hold through restarts and beyond provider key expiry. | Pause affected senders; keep durable claims and unknown events. Resume only compatible workers after reconciliation/repair. An old sender must not run against active claims; an old UI that hides unknown is not an acceptable operator signal. |
| Contract | A later approved change may retire the old representation only after old consumers, retention obligations, held operations and recovery requirements are resolved. | Never delete held claims or log history merely to enable rollback; preserve them for audited forward recovery. |

The expanded legacy log represents `dispatching` and `unknown` truthfully;
neither is mapped to `sent` or `failed`. The operation row and linked log row
must use the same transactional PostgreSQL connection. If either write or the
common transaction cannot be guaranteed, do not enable that sender. Recovery
conditionally changes a stale `dispatching` claim and its legacy row to
`unknown` in one transaction; lease expiry never grants a retry. If commit
acknowledgement was lost, inspect the durable pair before recovery: an already
committed `accepted`/`sent` pair remains accepted. Never repeat the provider
call merely because the database result was uncertain.

Until all legacy senders and incompatible log readers are drained, new outcome
handling remains gated off. Historical `failed` records are not evidence of
non-delivery, and an operation key and prior-attempt reconciliation rule must
be reviewed per sender before that sender is enabled. Queue handoff must be
tested for no lost or duplicate work; if an uninterrupted safe handoff cannot
be demonstrated, stop rather than claim zero-downtime compatibility.

### Backfill, rollback and rehearsal contract

- One owner-approved worker uses ascending immutable primary keys, a recorded
  high-water mark and a durable checkpoint committed with each successful
  batch. Initial rehearsal profile: at most 100 rows per transaction and at
  least one second between committed batches; this is a conservative test
  profile, not a production throughput or lock guarantee. The operator may
  lower the rate after measurement, not exceed an approved limit. Pause on
  lock waits, errors, lag above the owner's approved threshold, mismatch or
  uncertain provenance. Do not invent a production lag threshold.
- Retry the same batch idempotently after a crash. A crash before commit changes
  neither checkpoint nor committed rows; a crash after commit resumes from the
  persisted checkpoint. Reconcile source and target per key, including updates
  and unregisters at the batch boundary; use only aggregate counts in evidence.
- Before cutover rehearse N-1/N combinations with feature gates off and after
  drain; inject interruption before/after batch commit, index build and
  activation, plus unregister and accepted-but-response-lost races. Rehearse
  application backup/restore and verify constraints, counts and opaque-ID
  relationships on the restored isolated database. Record revision,
  configuration, timings and pass/fail without secrets or raw personal data.
- Before activation, reverting compatible code retains additive objects.
  After activation, stop senders/push workers and forward-recover; no old
  sender or single-device writer may restart. A destructive down for 018/019
  remains prohibited on populated data and must refuse under writer exclusion
  before its first destructive statement. All execution requires separate
  authorization and the agreed backup/recovery plan.

### Additive schema design candidates

These are field/constraint contracts, **not executable DDL**. Resolve physical
names, Payload migration conventions and compatibility against the actual
schema before preparing a separately reviewed migration.

| Candidate | Fields and constraints | Compatibility and recovery |
|---|---|---|
| Delivery operation | Opaque primary key; `(kind, operation_key)` unique; non-null `state` in `dispatching`, `accepted`, `failed`, `unknown`; non-null positive claim generation; claim/created/updated timestamps; sanitized outcome class only. Enforce state transitions with conditional writes and add an index for finding stale dispatching rows. | New table is additive. Do not copy raw address, token, body or provider response. Derive a stable operation key from a reviewed business event, not email; if no stable event exists, block that sender's cutover. No automatic retry of unknown. |
| Apple registration | Foreign key to `wallet_passes.id`, device library identifier, push token, timestamps; unique `(pass_id, device_library_identifier)`; indexed lookup by device identifier; remove only the specified registration. | Current 018 schema stores only one device/token pair on each pass. Backfill that pair once into the new table if both exist, preserving the old columns for old readers; explicitly handle partial pairs and registration changes racing backfill. Device identifiers and push tokens are sensitive: restrict access and never log them. |
| Apple pass issuance | Retain existing `wallet_passes` hash and serial. Issue a new row with a new unique serial and fresh hash for a new downloadable Apple pass; preserve old row and status. | Existing 018 migration has a unique serial but no `(reservation_id, platform)` uniqueness constraint. Confirm the full effective schema, all callers, resource limits and real Apple behavior before implementing. Never reconstruct old plaintext. |

The registration table must maintain correct device/pass many-to-many semantics,
including multiple passes on a device and multiple devices for a pass.
Registration backfill, unregister during backfill, revocation and mixed-version
push fan-out must be tested before read switch. A simple backfill followed by
uncoordinated dual-write can resurrect an unregistered device; if an ordering
or tombstone strategy cannot prevent that race, keep the rollout blocked.
Rollback after activation cannot drop either new table while it contains
registrations or delivery operations. An old single-device worker cannot be
assumed to notify every registration; disable activation until it is drained.

For 018/019 guarded down, preflight must account for transaction boundaries,
all dependent tables/columns and the writers that can modify them. Acquire
and hold appropriate exclusion for the entire check-to-DDL interval, in a
transaction if the actual migration runner supports it; otherwise refuse
down. `CASCADE` plus a prior data check is not sufficient. Exact lock levels,
default-value classification and complete dependency inventory are still
unverified; do not generate or run the guard as if this table were a proof.
