import { sql } from '@payloadcms/db-postgres'
import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { authorizeInstanceDevOps } from '@/lib/ops/authorizeInstanceDevOps'
import { createRefundWriteQuiescenceProof } from '@/lib/refunds/quiescence'

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ changeRecordId: string }> },
): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const { changeRecordId } = await context.params
  const path = `/api/ops/refund-quiescence/${changeRecordId}/verify`
  const bodyText = await req.text()
  const auth = await authorizeInstanceDevOps(payload, req.headers, 'POST', path, bodyText)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  let body: Record<string, unknown>
  try {
    body = JSON.parse(bodyText) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const providerAuditEventId = typeof body.providerAuditEventId === 'string' ? body.providerAuditEventId : ''
  const evidenceRef = typeof body.evidenceRef === 'string' ? body.evidenceRef : ''
  if (!providerAuditEventId || !evidenceRef || body.otherRefundWritersExcluded !== true) {
    return NextResponse.json({ error: 'VALIDATION_FAILED' }, { status: 400 })
  }

  const db = payload.db as unknown as { drizzle: unknown; execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<{ rows?: Array<Record<string, unknown>> }> }
  const requestRows = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT metadata_json FROM audit_events
      WHERE action = 'refund.write_quiescence.requested' AND aggregate_id = ${changeRecordId}
      ORDER BY created_at DESC LIMIT 1`,
  })
  const request = requestRows.rows?.[0]?.metadata_json as
    | {
        changeRecordId: string
        scope: 'account' | 'order'
        orderId: number | null
        pi: string | null
        control: 'account-refund-writes-disabled' | 'verified-single-writer'
        accountId: string
        requesterId: string
      }
    | undefined
  if (!request) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 })
  if (request.requesterId === auth.userId) {
    return NextResponse.json({ error: 'OPS_SEPARATION_REQUIRED' }, { status: 403 })
  }
  const keyId = process.env.REFUND_QUIESCENCE_ISSUER_KEY_ID
  const secret = keyId === process.env.REFUND_QUIESCENCE_ISSUER_KEY_ID_NEXT
    ? process.env.REFUND_QUIESCENCE_ISSUER_SECRET_NEXT
    : process.env.REFUND_QUIESCENCE_ISSUER_SECRET
  if (!keyId || !secret || !request.accountId) {
    return NextResponse.json({ error: 'QUIESCENCE_NOT_CONFIGURED' }, { status: 500 })
  }

  const now = new Date()
  const expiresAt = new Date(now.getTime() + (request.scope === 'account' ? 24 * 60 * 60 * 1000 : 5 * 60 * 1000))
  const proof = createRefundWriteQuiescenceProof(
    {
      changeRecordId,
      provider: 'stripe',
      accountId: request.accountId,
      scope: request.scope,
      orderId: request.orderId,
      pi: request.pi,
      control: request.control,
      issuer: 'instance-devops',
      keyId,
      actor: auth.userId,
      providerAuditEventId,
      providerVerifiedAt: now.toISOString(),
      otherRefundWritersExcluded: true,
      evidenceRef,
      issuedAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      verifiedAt: now.toISOString(),
    },
    secret,
  )
  await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
      VALUES ('refund.write_quiescence.granted', ${auth.userId}, 'REFUND_QUIESCENCE', ${changeRecordId},
              ${JSON.stringify({ proof })}::jsonb, now(), now())`,
  })
  return NextResponse.json({ changeRecordId, status: 'GRANTED', expiresAt: proof.expiresAt })
}
