import { createHash } from 'node:crypto'
import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import {
  decodeInstanceDevOpsProof,
  verifyInstanceDevOpsProof,
} from '@/lib/ops/instanceDevOpsProof'

export type InstanceDevOpsAuthResult =
  | { ok: true; userId: string; keyId: string; nonce: string }
  | { ok: false; status: 401 | 403; error: 'OPS_PROOF_INVALID' | 'OPS_FORBIDDEN' }

export async function authorizeInstanceDevOps(
  payload: Payload,
  headers: Headers,
  method: string,
  path: string,
  bodyText: string,
): Promise<InstanceDevOpsAuthResult> {
  const { user } = await payload.auth({ headers })
  const allowlist = (process.env.INSTANCE_DEVOPS_USER_IDS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  if (!user || !user.roles?.includes('OWNER') || !allowlist.includes(String(user.id))) {
    return { ok: false, status: 403, error: 'OPS_FORBIDDEN' }
  }

  const header = headers.get('x-instance-devops-proof')
  const proof = header ? decodeInstanceDevOpsProof(header) : null
  if (!proof) return { ok: false, status: 401, error: 'OPS_PROOF_INVALID' }
  const bodyHash = createHash('sha256').update(bodyText).digest('hex')
  const expected = {
    userId: String(user.id),
    method,
    path,
    bodyHash,
    nonce: proof.nonce,
    expiresAt: proof.expiresAt,
    keyId: proof.keyId,
  }
  if (!verifyInstanceDevOpsProof(proof, expected, new Date())) {
    return { ok: false, status: 401, error: 'OPS_PROOF_INVALID' }
  }

  const db = payload.db as unknown as {
    drizzle: { transaction: <T>(fn: (trx: { execute: (query: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> }) => Promise<T>) => Promise<T> }
  }
  const claimed = await db.drizzle.transaction(async (trx) => {
    const result = await trx.execute(sql`
      INSERT INTO inbox_events (provider, provider_ref, created_at, updated_at)
      VALUES ('INSTANCE_DEVOPS', ${proof.nonce}, now(), now())
      ON CONFLICT DO NOTHING
      RETURNING id`)
    return (result.rows?.length ?? 0) > 0
  })
  if (!claimed) return { ok: false, status: 401, error: 'OPS_PROOF_INVALID' }
  return { ok: true, userId: String(user.id), keyId: proof.keyId, nonce: proof.nonce }
}
