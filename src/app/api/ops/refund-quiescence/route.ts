import { randomUUID } from 'node:crypto'
import { sql } from '@payloadcms/db-postgres'
import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { hasMinimumRole } from '@/access/roles'
import { authorizeInstanceDevOps } from '@/lib/ops/authorizeInstanceDevOps'

export async function POST(req: NextRequest): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const bodyText = await req.text()
  const auth = await authorizeInstanceDevOps(
    payload,
    req.headers,
    'POST',
    '/api/ops/refund-quiescence',
    bodyText,
  )
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  let body: Record<string, unknown>
  try {
    body = JSON.parse(bodyText) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const scope = body.scope === 'account' || body.scope === 'order' ? body.scope : null
  const control = body.control === 'account-refund-writes-disabled' || body.control === 'verified-single-writer'
    ? body.control
    : null
  const orderId = typeof body.orderId === 'number' && Number.isInteger(body.orderId) ? body.orderId : null
  const pi = typeof body.pi === 'string' && body.pi.trim() ? body.pi.trim() : null
  const providerAuditEventId = typeof body.providerAuditEventId === 'string' ? body.providerAuditEventId : ''
  const evidenceRef = typeof body.evidenceRef === 'string' ? body.evidenceRef : ''
  if (!scope || !control || !providerAuditEventId || !evidenceRef || (scope === 'order' && (!orderId || !pi))) {
    return NextResponse.json({ error: 'VALIDATION_FAILED' }, { status: 400 })
  }

  const changeRecordId = randomUUID()
  const metadata = {
    changeRecordId,
    scope,
    orderId,
    pi,
    control,
    providerAuditEventId,
    evidenceRef,
    accountId: process.env.STRIPE_ACCOUNT_ID ?? process.env.STRIPE_CONNECT_ACCOUNT_ID ?? '',
    status: 'PENDING',
    requesterId: auth.userId,
    proofKeyId: auth.keyId,
    nonce: auth.nonce,
  }
  const db = payload.db as unknown as { drizzle: unknown; execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<unknown> }
  await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
      VALUES ('refund.write_quiescence.requested', ${auth.userId}, 'REFUND_QUIESCENCE', ${changeRecordId},
              ${JSON.stringify(metadata)}::jsonb, now(), now())`,
  })
  return NextResponse.json({ changeRecordId, status: 'PENDING' }, { status: 201 })
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  if (!user || !hasMinimumRole(user.roles, 'OPERATOR')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 })
  }
  const orderId = Number(req.nextUrl.searchParams.get('orderId'))
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return NextResponse.json({ error: 'VALIDATION_FAILED' }, { status: 400 })
  }
  const db = payload.db as unknown as { drizzle: unknown; execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<{ rows?: Array<Record<string, unknown>> }> }
  const rows = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT action, metadata_json FROM audit_events
      WHERE aggregate_type = 'REFUND_QUIESCENCE' AND metadata_json->>'orderId' = ${String(orderId)}
      ORDER BY created_at DESC LIMIT 50`,
  })
  let current: { changeRecordId: string; status: string; expiresAt?: string } | null = null
  for (const row of rows.rows ?? []) {
    const metadata = row.metadata_json as { proof?: { changeRecordId: string; expiresAt: string }; changeRecordId?: string; status?: string }
    if (row.action === 'refund.write_quiescence.granted' && metadata.proof) {
      current = { changeRecordId: metadata.proof.changeRecordId, status: 'GRANTED', expiresAt: metadata.proof.expiresAt }
      break
    }
    if (!current && metadata.changeRecordId) current = { changeRecordId: metadata.changeRecordId, status: 'PENDING' }
  }
  return NextResponse.json({ quiescence: current })
}
