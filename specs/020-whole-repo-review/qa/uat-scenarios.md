# UAT Scenarios — 020

**All sign-offs PENDING**. Use synthetic data and a real authorized participant;
these scenarios do not replace integration or security tests.

| ID | Persona / goal | Steps and measurable acceptance |
|---|---|---|
| UAT-020-01 | Deployment operator: select correct DB | In a non-production isolated deployment require external DB and make it unreachable; startup fails visibly and never serves embedded data. Related FR-01. |
| UAT-020-02 | Customer: protected appointment | Race two bookings with a protected buffer; at most one confirms; move one booking over its own old interval while keeping other bookings protected. FR-02/04, NFR-01. |
| UAT-020-03 | Verified customer: benefits | Book as verified customer and close visit; eligible review and both applicable referral rewards appear once after simulated retry. FR-05/06, NFR-01. |
| UAT-020-04 | Operator: safe rollback | On populated scratch DB attempt 018/019 rollback; it is refused and synthetic records remain intact. FR-09. |
| UAT-020-05 | Operator: ambiguous mail | Simulate accepted-but-response-lost, inspect admin-only unknown state and retry job; no second send, order-access public response unchanged. FR-10/11/15, NFR-02. |
| UAT-020-06 | Customer: manage booking | Exercise errors and success in `ru` and `en`; network failures are distinguishable from no availability and retry is offered. FR-12/13/14. |

For each run record participant role, revision, environment, case data,
observed result, raw evidence and dated decision. Do not manufacture sign-off.
