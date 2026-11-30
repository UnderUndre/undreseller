import { createHmac, timingSafeEqual } from 'node:crypto'

export interface InstanceDevOpsProofPayload {
  userId: string
  method: string
  path: string
  bodyHash: string
  nonce: string
  expiresAt: string
  keyId: string
  signature: string
}

function canonical(payload: Omit<InstanceDevOpsProofPayload, 'signature'>): string {
  return [
    payload.userId,
    payload.method,
    payload.path,
    payload.bodyHash,
    payload.nonce,
    payload.expiresAt,
    payload.keyId,
  ].join('|')
}

function sign(payload: Omit<InstanceDevOpsProofPayload, 'signature'>, secret: string): string {
  return createHmac('sha256', secret).update(canonical(payload)).digest('base64url')
}

export function createInstanceDevOpsProof(
  payload: Omit<InstanceDevOpsProofPayload, 'signature'>,
  secret: string,
): InstanceDevOpsProofPayload {
  return { ...payload, signature: sign(payload, secret) }
}

export function encodeInstanceDevOpsProof(payload: InstanceDevOpsProofPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
}

export function decodeInstanceDevOpsProof(header: string): InstanceDevOpsProofPayload | null {
  try {
    const value = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as InstanceDevOpsProofPayload
    if (!value || typeof value !== 'object') return null
    return value
  } catch {
    return null
  }
}

export function verifyInstanceDevOpsProof(
  proof: InstanceDevOpsProofPayload,
  expected: Omit<InstanceDevOpsProofPayload, 'signature'>,
  now: Date,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (
    proof.userId !== expected.userId ||
    proof.method !== expected.method ||
    proof.path !== expected.path ||
    proof.bodyHash !== expected.bodyHash ||
    proof.nonce !== expected.nonce ||
    proof.expiresAt !== expected.expiresAt ||
    proof.keyId !== expected.keyId
  ) return false
  const expiresAt = new Date(proof.expiresAt).getTime()
  if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime() || expiresAt > now.getTime() + 5 * 60 * 1000) return false
  const currentKeyId = env.INSTANCE_DEVOPS_PROOF_KEY_ID
  const nextKeyId = env.INSTANCE_DEVOPS_PROOF_KEY_ID_NEXT
  const secret = proof.keyId === currentKeyId
    ? env.INSTANCE_DEVOPS_PROOF_SECRET
    : proof.keyId === nextKeyId
      ? env.INSTANCE_DEVOPS_PROOF_SECRET_NEXT
      : undefined
  if (!secret) return false
  const expectedSignature = sign(expected, secret)
  if (proof.signature.length !== expectedSignature.length) return false
  return timingSafeEqual(Buffer.from(proof.signature), Buffer.from(expectedSignature))
}
