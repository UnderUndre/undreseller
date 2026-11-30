import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import {
  createRefundWriteQuiescenceProof,
  type RefundWriteQuiescenceProof,
} from '@/lib/refunds/quiescence'

export async function seedRefundQuiescence(
  payload: Payload,
  input: { orderId: number; pi: string; scope?: 'account' | 'order' },
): Promise<RefundWriteQuiescenceProof> {
  process.env.REFUND_QUIESCENCE_ISSUER_KEY_ID = 'test-issuer'
  process.env.REFUND_QUIESCENCE_ISSUER_SECRET = 'test-quiescence-secret'
  const now = new Date()
  const scope = input.scope ?? 'account'
  const proof = createRefundWriteQuiescenceProof(
    {
      changeRecordId: crypto.randomUUID(),
      provider: 'stripe',
      accountId: 'acct_test',
      scope,
      orderId: scope === 'order' ? input.orderId : null,
      pi: scope === 'order' ? input.pi : null,
      control: scope === 'account' ? 'account-refund-writes-disabled' : 'verified-single-writer',
      issuer: 'instance-devops',
      keyId: 'test-issuer',
      actor: 'verifier-2',
      providerAuditEventId: 'evt_provider_control',
      providerVerifiedAt: now.toISOString(),
      otherRefundWritersExcluded: true,
      evidenceRef: 'test-evidence',
      issuedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + (scope === 'account' ? 60 * 60 * 1000 : 5 * 60 * 1000)).toISOString(),
      verifiedAt: now.toISOString(),
    },
    'test-quiescence-secret',
  )
  const db = payload.db as unknown as { drizzle: unknown; execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<unknown> }
  await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
      VALUES ('refund.write_quiescence.granted', 'verifier-2', 'REFUND_QUIESCENCE', ${proof.changeRecordId},
              ${JSON.stringify({ proof })}::jsonb, now(), now())`,
  })
  return proof
}
