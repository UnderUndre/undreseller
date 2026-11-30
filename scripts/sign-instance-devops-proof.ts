import { parseArgs } from 'node:util'

import {
  createInstanceDevOpsProof,
  encodeInstanceDevOpsProof,
} from '../src/lib/ops/instanceDevOpsProof'

const { values } = parseArgs({
  options: {
    user: { type: 'string' },
    method: { type: 'string' },
    path: { type: 'string' },
    'body-hash': { type: 'string' },
    nonce: { type: 'string' },
    'expires-at': { type: 'string' },
    'key-id': { type: 'string' },
  },
})

const required = ['user', 'method', 'path', 'body-hash', 'nonce', 'expires-at'] as const
for (const key of required) {
  if (!values[key]) throw new Error(`--${key} is required`)
}

const currentKeyId = process.env.INSTANCE_DEVOPS_PROOF_KEY_ID
const nextKeyId = process.env.INSTANCE_DEVOPS_PROOF_KEY_ID_NEXT
const keyId = values['key-id'] ?? currentKeyId
if (!keyId) throw new Error('INSTANCE_DEVOPS_PROOF_KEY_ID or --key-id is required')
const secret = keyId === currentKeyId
  ? process.env.INSTANCE_DEVOPS_PROOF_SECRET
  : keyId === nextKeyId
    ? process.env.INSTANCE_DEVOPS_PROOF_SECRET_NEXT
    : undefined
if (!secret) throw new Error(`no secret configured for key ${keyId}`)

const proof = createInstanceDevOpsProof(
  {
    userId: values.user!,
    method: values.method!,
    path: values.path!,
    bodyHash: values['body-hash']!,
    nonce: values.nonce!,
    expiresAt: values['expires-at']!,
    keyId,
  },
  secret,
)
console.log(encodeInstanceDevOpsProof(proof))
