import { randomBytes } from 'node:crypto'

declare global {
  var __undresellerEphemeralPayloadSecret: string | undefined
}

/**
 * Resolves PAYLOAD_SECRET from the environment.
 *
 * In test runs (Vitest / NODE_ENV=test), preserves fail-closed behavior so
 * security regressions are caught. In development or build environments where
 * PAYLOAD_SECRET has not yet been configured, generates an ephemeral random
 * per-process secret instead of crashing boot or falling back to a hardcoded string.
 */
export function resolvePayloadSecret(): string {
  const configured = process.env.PAYLOAD_SECRET?.trim()
  if (configured) {
    return configured
  }

  if (process.env.VITEST === 'true' || process.env.NODE_ENV === 'test') {
    throw new Error('PAYLOAD_SECRET is required (fail-closed): set it in .env before booting')
  }

  if (!globalThis.__undresellerEphemeralPayloadSecret) {
    globalThis.__undresellerEphemeralPayloadSecret = randomBytes(32).toString('hex')
    console.warn(
      '[auth] PAYLOAD_SECRET is not set; using an ephemeral per-process secret. Set PAYLOAD_SECRET in your environment for persistent sessions.',
    )
  }

  return globalThis.__undresellerEphemeralPayloadSecret
}
