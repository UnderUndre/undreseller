# SpecKit Recheck: 017-code-review v1.6

**Reviewer**: copilot  
**Reviewed at**: 2026-11-27T19:38:52+04:00  
**Baseline commit**: `814a55bf06830dfd77c227bdb84da95db3392577`  
**Snapshot**: uncommitted working tree; spec v1.6 / plan v1.3 / T001–T098. Baseline commit does not contain the reviewed planning artifacts.  
**Artifacts reviewed**: spec, plan, tasks, data-model, research, contracts, quickstart, waiver, requirements-audit, requirements checklist, all five QA artifacts, current qoder and prior copilot review reports, analyze; targeted source/dependency files cited below.  
**Scope**: current normative documents, prior remediation, QA traceability/regression inventory, task graph, targeted existing source and installed Payload job registry. No application changes, migrations, deployment, integration tests or UAT were performed.

**Output convention**: saved as a versioned report, matching the existing `copilot-v1.4.md` precedent, rather than overwriting the historical `copilot.md`. Prior verdicts and current normative documents are unchanged.

## Verdict

**HIGH — 0 CRITICAL, 3 HIGH, 2 MEDIUM, 1 LOW.**

The previously reported R1–R4 mechanisms are represented in the design, but the current contracts still contain the issues below. The content-level PASS in requirements-audit run #7 and analyze is not confirmed by this recheck. Immutable SHA binding, stage tags, independent external PASS results and runtime evidence remain separate governance requirements, not additional findings.

## Findings

### V16-R1 — HIGH: Stripe success survives transaction rollback, but the prohibition on reject does not

**Locations**: [spec.md:228](../spec.md#L228), [research.md:98](../research.md#L98), [tasks.md:50](../tasks.md#L50).

The proposed approve flow holds `refund_resolve_<orderId>` during the Stripe request and writes its outcome in that same database transaction.

The explicit source rules are “`reject` succeeds only from `refund_requested`” (FR-1708) and “Lock на время вызова Stripe приемлем: операция редкая и ручная, таймаут ограничен” (research).

1. An order in `refund_requested` enters approve and acquires the lock.
2. Stripe successfully returns the money.
3. The subsequent database write or COMMIT fails, rolling back to `refund_requested`.
4. The lock is released; a waiting reject can now commit `refund_rejected`.

The stable Stripe idempotency key protects another refund request, not this contradictory reject. A later webhook may repair the status, but neither its prompt arrival nor a persisted `refund_failed` state can be assumed after rollback. Reconciliation before retry does not cover the lost attempt record.

**Required change**: commit a durable refund attempt/job before the external call and prohibit reject once that attempt has started, including after process/transaction failure. Reuse the durable refund mechanism rather than introducing a second independent protocol.

**Regression**: inject failure after Stripe success but before the result COMMIT; run a waiting reject, restart the worker and delay the webhook. Reject must not report success, and reconciliation must converge without a second economic refund.

### V16-R2 — HIGH: two actors in the same staff chat satisfy each other's confirmation

**Locations**: [spec.md:247](../spec.md#L247), [tasks.md:91](../tasks.md#L91), [remediation-contracts.md:168](../contracts/remediation-contracts.md#L168), [staff webhook:21](../../../src/app/api/telegram/staff/webhook/route.ts#L21), [UAT-003:57](../qa/uat-scenarios.md#L57).

The durable key uses `staffChatRef`, action and reservation, and accepts a second distinct `update_id`. The existing webhook derives chat identity from `callback_query.message.chat.id`, not `callback_query.from.id`.

In the shared staff-chat explicitly named by UAT-003, actor A's first Reject arms the barrier; actor B's first Reject has the same chat key and a distinct update ID, so it confirms the action. UAT-003 requires the booking to remain unchanged. TC-017-222 uses two different chats A/B and does not exercise this scenario.

**Required change**: include a pseudonymous actor identifier derived from the validated callback author in the handler contract, persisted barrier and lock identity. Alternatively, explicitly constrain the feature to private staff chats and revise the group-chat acceptance promise; that is a product decision, not a silent test rewrite.

**Regression**: in one group chat, A→B must not confirm; A→A with distinct updates must confirm exactly once; retries must remain idempotent.

### V16-R3 — HIGH: the migration-only job cannot run through the specified Payload worker

**Locations**: [data-model.md:24](../data-model.md#L24), [tasks.md:24](../tasks.md#L24), [tasks.md:36](../tasks.md#L36), [tasks.md:89](../tasks.md#L89), [payload.config.ts:149](../../../src/payload.config.ts#L149).

The design classifies the `client-cancel-refund` job enums as migration-only and says dev push does not declare its job config, while expecting the Payload job worker to execute it.

The data model explicitly says “это **migration-only** surface для durable Payload Job, а не изменение Payload collection config” and “raw migration extends scheduler enum; dev push не объявляет job config”.

Installed Payload obtains its task slug schema options from `jobsConfig.tasks` and resolves the handler through the same registry:

- `node_modules/payload/dist/queues/config/collection.js:19–28,43–46,192–199`;
- `node_modules/payload/dist/queues/operations/runJobs/runJob/getRunTaskFunction.js:13–15`.

Without registration, a queued task has no handler. With registration, the slug participates in the push-generated schema and cannot remain a migration-only exception. An isolated invocation of the installed schema builder, without a database, confirmed that registering the task adds its slug to the schema options.

**Required change**: explicitly implement and register the handler in `jobs.tasks`; compare the corresponding task enums in push/migrate parity instead of allowlisting their difference. Define dispatch of pending jobs after N→N-1 rollback and include it in the compatibility image/replay obligation ([T070](../tasks.md#L130)); the current mandatory backport does not enumerate this new job.

**Regression**: queue the task through the configured worker and run it, verify push/migrate parity, then roll back with a pending N-created job and prove it completes or is safely reconciled.

### V16-R4 — MEDIUM: valid partial refunds are both retryable and successful alert-only outcomes

**Locations**: [spec.md:224](../spec.md#L224), [data-model.md:242](../data-model.md#L242), [remediation-contracts.md:80](../contracts/remediation-contracts.md#L80), [data-model.md:183](../data-model.md#L183).

FR-1704 includes unequal values in retryable `amount-mismatch`, and the validation table has an equivalent catch-all. The webhook contract and state table separately preserve successful alert-only processing for valid partial refunds.

The contradictory phrase is “missing, non-finite, non-integer, unsafe/overflow, out-of-range **or unequal values** are retryable `amount-mismatch`, never an assumed full refund.”

For `charge=5000, refunded=1000`, one implementation can therefore return retryable 5xx while another acknowledges the valid partial refund. A partial refund is not malformed merely because it is not full.

**Required change**: separate validation from classification:

1. Missing/non-safe-integer values, `charge <= 0`, `refunded < 0` or `refunded > charge` → retryable mismatch.
2. Valid `0 <= refunded < charge` → non-full/partial acknowledgement, no revocation marker or release.
3. Valid `refunded == charge` → full-refund processing.

**Regression**: explicitly assert the ACK/status for valid zero, valid interior partial, equality and out-of-range amounts, not just the absence of a marker.

### V16-R5 — MEDIUM: Edge Case renumbering left contradictory QA traceability

**Locations**: [test-cases.md:12](../qa/test-cases.md#L12), [TC-017-358:1429](../qa/test-cases.md#L1429), [TC-017-352:1403](../qa/test-cases.md#L1403), [RTM:29](../qa/rtm-matrix.md#L29), [RTM:135](../qa/rtm-matrix.md#L135), [RTM:145](../qa/rtm-matrix.md#L145).

QA defines EDGE IDs by current specification order. RTM §4.2 uses the new 30-edge inventory, but several TC trace fields and RTM §1 still use the previous numbering:

- TC-017-358/359 and FR-1719 reference `EDGE-17`, now public superseded versions; the staff barrier is `EDGE-18`.
- TC-017-323/352 reference `EDGE-26`, now concurrent owner alerts; backup restore is `EDGE-27`.
- TC-017-366 assigns retention-matrix coverage to `EDGE-30`, which RTM defines as client decline/post-commit effects.

The forward RTM contains all 30 rows and valid TC targets, so this is **not an absence of backup tests**. However, parsing the actual TC trace fields finds no `EDGE-27`; selecting tests by those annotations would select the wrong cases or none.

**Required change**: reconcile all current EDGE references by meaning, not by a blanket numeric shift. Check forward RTM and TC trace annotations together; stable explicit identifiers would prevent another insertion from moving unrelated references.

### V16-R6 — LOW: TC-017-364 is omitted from the enumerated Extended suite

**Locations**: [regression-suite.md:40](../qa/regression-suite.md#L40), [test-cases.md:1445](../qa/test-cases.md#L1445).

The source TC is `Extended · P0 · Security · Drill`. The regression document instead lists it under Regression and enumerates only 14 IDs under its “Extended 15 TC” heading; 364 is missing.

The Wave A go/no-go row does explicitly include 364, reducing the impact, but a run assembled from the Extended list would miss the new N-1 SQL/security/money drill.

**Required change**: move 364 to the enumerated Extended list and validate that suite membership equals the TC Tier inventory.

## Previous remediation

- R1: explicit SQL/security/money compatibility backport and immutable image requirement are present; V16-R3 adds the pending-job compatibility issue.
- R2: durable PI marker, all-lot revoke and actual membership attribution cover the original pre/post-fulfillment and restored-credit defects in design.
- R3: inbox/barrier/domain atomicity and distinct-update retry semantics are present; V16-R2 is the remaining actor-versus-chat acceptance mismatch.
- R4: initial `g0`, successful late re-consume increment and subsequent `g1` restore are consistent.
- F1/F4, F2/F3/F7/F8, F5/F6, F9/F10 and F12 were rechecked against current contracts. Closure is partial where V16-R1–R4 apply; no runtime implementation correctness is claimed.

## Validation

- 369 unique contiguous TC IDs; tier, priority and type totals match current metadata.
- 35 requirements, 44 acceptance scenarios, 30 Edge Case rows.
- Forward RTM: 44 AC and 30 EDGE rows, no nonexistent TC targets.
- After extending the session parser to handle multi-digit AC IDs and slash-separated references, all FR/AC references are covered; the remaining TC trace gap is `EDGE-27`. Initial AC gaps were limitations of the old helper, not specification defects.
- Negative + Boundary + Security: 267/369 = 72.4%.
- 98 unique tasks; 146 unique dependency edges; no cycles or unknown task IDs. This checks the explicit graph, not the sufficiency of every semantic dependency.
- Smoke list: 36/36 exact; Extended list: 14/15, missing 364.
- Normative hashes matched before/after the delegated review; all 20 pre-existing Markdown artifacts matched the parent QA snapshot before this report was added.
- Application/integration/e2e tests, migrations, real refund requests and rollback drills were not run. The Payload schema-builder check was isolated and database-free.

### Isolated Payload schema-builder reproduction

Executed from the outer repository root. This evaluates the installed collection builder with stubbed endpoint dependencies, not the Payload server or a database.

```powershell
Set-Location '.\repos\undreseller'; @'
const fs = require('node:fs');
const vm = require('node:vm');
const text = fs.readFileSync('node_modules\\payload\\dist\\queues\\config\\collection.js','utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'');
const context = { handleSchedulesJobsEndpoint: {}, runJobsEndpoint: {}, getJobTaskStatus: () => ({}) };
vm.createContext(context);
vm.runInContext(text + '\nthis.build = getDefaultJobsCollection;',context);
for (const tasks of [[],[{slug:'client-cancel-refund',handler:()=>{}}]]) {
  const schema = context.build({tasks});
  console.log(JSON.stringify({registered:tasks.length,taskSlugOptions:schema.fields.find(f=>f.name==='taskSlug').options}));
}
'@ | node -
```

Exact stdout; exit code 0:

```text
{"registered":0,"taskSlugOptions":["inline"]}
{"registered":1,"taskSlugOptions":["inline","client-cancel-refund"]}
```

## Reviewed normative fingerprints

SHA-256; these identify the working-tree inputs, not a committed planning revision.

| Artifact | SHA-256 |
| :--- | :--- |
| `spec.md` | `0DD585016669681C8771C56A5A28420880B40EEC85478EAD3B2C63109D84E68A` |
| `plan.md` | `6450928C0465FAA5F95FD541B39754E4C1A2FFD29E79A2F9735C77C6202163C0` |
| `tasks.md` | `28A862C4E49740BA903A9A86687326378B04E5A899818E4A642C2A0A9E084884` |
| `data-model.md` | `C884F438277E2FB5B418DAB12A35627C1B9C652FF56AAA73C85491C64A62B1BF` |
| `research.md` | `16EB83E6ABB5819BC6748EF8E46BDEC2FFC7552347DF84A4B4DB85C0561494CF` |
| `contracts/remediation-contracts.md` | `19670CBEE0263484538E730A58EC5F9AC7D1FDA5B02A89FACB0C23CB266F6D7C` |
| `quickstart.md` | `EF0D1015FE40DC51AE9B516723F46D9748B227A1AC5CB94962FA23CF6C10574E` |
| `business-plan-waiver.md` | `BE24B3587688B337A349B5C9337AD720A462DABB3A76BFAA58D29B8F31FCD42D` |

## Machine-readable verdict

```yaml
verdict: HIGH
reviewer: copilot
reviewed_at: 2026-11-27T19:38:52+04:00
commit: 814a55bf06830dfd77c227bdb84da95db3392577
artifact_scope: uncommitted-working-tree-v1.6
critical_count: 0
high_count: 3
medium_count: 2
low_count: 1
```
