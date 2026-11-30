import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

export interface RefundWriteQuiescenceProof {
  changeRecordId: string
  provider: 'stripe'
  accountId: string
  scope: 'account' | 'order'
  orderId: number | null
  pi: string | null
  control: 'account-refund-writes-disabled' | 'verified-single-writer'
  issuer: string
  keyId: string
  actor: string
  providerAuditEventId: string
  providerVerifiedAt: string
  otherRefundWritersExcluded: boolean
  canonicalPayloadHash: string
  evidenceRef: string
  signature: string
  issuedAt: string
  expiresAt: string
  verifiedAt: string
}

const CANONICAL_FIELDS = [
  'changeRecordId',
  'provider',
  'accountId',
  'scope',
  'orderId',
  'pi',
  'control',
  'issuer',
  'keyId',
  'actor',
  'providerAuditEventId',
  'providerVerifiedAt',
  'otherRefundWritersExcluded',
  'evidenceRef',
  'issuedAt',
  'expiresAt',
  'verifiedAt',
] as const

function canonicalPayload(proof: Omit<RefundWriteQuiescenceProof, 'signature' | 'canonicalPayloadHash'>): string {
  return JSON.stringify(Object.fromEntries(CANONICAL_FIELDS.map((field) => [field, proof[field]])))
}

export function quiescencePayloadHash(proof: Omit<RefundWriteQuiescenceProof, 'signature' | 'canonicalPayloadHash'>): string {
  return createHash('sha256').update(canonicalPayload(proof)).digest('hex')
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url')
}

export function createRefundWriteQuiescenceProof(
  input: Omit<RefundWriteQuiescenceProof, 'signature' | 'canonicalPayloadHash'>,
  secret: string,
): RefundWriteQuiescenceProof {
  const canonicalPayloadHash = quiescencePayloadHash(input)
  const signature = sign(canonicalPayload(input), secret)
  return { ...input, canonicalPayloadHash, signature }
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'))
}

export function verifyRefundWriteQuiescence(
  proof: RefundWriteQuiescenceProof,
  now: Date,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (proof.provider !== 'stripe' || !proof.accountId || !proof.changeRecordId || !proof.actor) return false
  if (proof.scope !== 'account' && proof.scope !== 'order') return false
  if (proof.control !== 'account-refund-writes-disabled' && proof.control !== 'verified-single-writer') return false
  if (proof.otherRefundWritersExcluded !== true || !proof.providerAuditEventId || !proof.evidenceRef) return false
  if (proof.scope === 'order' && (!proof.orderId || !proof.pi)) return false

  const issuedAt = new Date(proof.issuedAt).getTime()
  const expiresAt = new Date(proof.expiresAt).getTime()
  const verifiedAt = new Date(proof.verifiedAt).getTime()
  const providerVerifiedAt = new Date(proof.providerVerifiedAt).getTime()
  const nowMs = now.getTime()
  if (![issuedAt, expiresAt, verifiedAt, providerVerifiedAt, nowMs].every(Number.isFinite)) return false
  if (issuedAt > verifiedAt || verifiedAt > nowMs || providerVerifiedAt > nowMs || expiresAt <= nowMs) return false
  const ttlMs = expiresAt - issuedAt
  if (ttlMs <= 0 || ttlMs > (proof.scope === 'account' ? 24 * 60 * 60 * 1000 : 5 * 60 * 1000)) return false

  const currentKeyId = env.REFUND_QUIESCENCE_ISSUER_KEY_ID
  const nextKeyId = env.REFUND_QUIESCENCE_ISSUER_KEY_ID_NEXT
  const secret = proof.keyId === currentKeyId
    ? env.REFUND_QUIESCENCE_ISSUER_SECRET
    : proof.keyId === nextKeyId
      ? env.REFUND_QUIESCENCE_ISSUER_SECRET_NEXT
      : undefined
  if (!secret) return false
  const unsigned = { ...proof }
  const expectedHash = quiescencePayloadHash(unsigned)
  if (!safeEqualHex(proof.canonicalPayloadHash, expectedHash)) return false
  const expectedSignature = sign(canonicalPayload(unsigned), secret)
  return safeEqualHex(proof.signature, expectedSignature)
}

export async function loadLatestRefundWriteQuiescenceProof(
  payload: Payload,
  orderId: number,
  pi: string,
  now: Date,
): Promise<RefundWriteQuiescenceProof | null> {
  const db = payload.db as unknown as {
    execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<{ rows?: Array<Record<string, unknown>> }>
  }
  const rows = await db.execute({
    drizzle: (payload.db as unknown as { drizzle: unknown }).drizzle,
    sql: sql`
      SELECT metadata_json FROM audit_events
      WHERE action = 'refund.write_quiescence.granted'
      ORDER BY created_at DESC LIMIT 50`,
  })
  for (const row of rows.rows ?? []) {
    const proof = (row.metadata_json as { proof?: RefundWriteQuiescenceProof } | undefined)?.proof
    if (!proof) continue
    if (proof.scope === 'order' && (proof.orderId !== orderId || proof.pi !== pi)) continue
    if (verifyRefundWriteQuiescence(proof, now)) return proof
  }
  return null
}

export async function loadRefundWriteQuiescenceProof(
  payload: Payload,
  changeRecordId: string,
  orderId: number,
  pi: string,
  now: Date,
): Promise<RefundWriteQuiescenceProof | null> {
  const db = payload.db as unknown as {
    execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<{ rows?: Array<Record<string, unknown>> }>
  }
  const rows = await db.execute({
    drizzle: (payload.db as unknown as { drizzle: unknown }).drizzle,
    sql: sql`
      SELECT metadata_json FROM audit_events
      WHERE action = 'refund.write_quiescence.granted' AND aggregate_id = ${changeRecordId}
      ORDER BY created_at DESC LIMIT 1`,
  })
  const metadata = rows.rows?.[0]?.metadata_json as { proof?: RefundWriteQuiescenceProof } | undefined
  const proof = metadata?.proof
  if (!proof || proof.changeRecordId !== changeRecordId) return null
  if (proof.scope === 'order' && (proof.orderId !== orderId || proof.pi !== pi)) return null
  return verifyRefundWriteQuiescence(proof, now) ? proof : null
}
