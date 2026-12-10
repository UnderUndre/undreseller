import 'dotenv/config'

/**
 * migrate-up runner (spec 017 T009/T013 fixture support): executes Payload
 * migrations IN-PROCESS via the adapter API (`db.migrate()`), avoiding the
 * CLI spawn hang observed under vitest (zcode 2026-11-30: `payload migrate`
 * CLI hangs >420s on the SECOND in-session invocation — orphaned bundler
 * service; the adapter path boots via getPayload like push-schema and exits).
 *
 * The DATABASE_URL env var selects the target scratch database (process env
 * wins over dotenv's non-override load).
 */
async function main(): Promise<void> {
  process.env.USE_PGLITE = 'false'
  ;(process.env as { NODE_ENV?: string }).NODE_ENV = 'development'
  process.env.PAYLOAD_MIGRATING = 'true'
  process.env.DISABLE_PAYLOAD_HMR = 'true'
  process.env.PAYLOAD_DISABLE_DEPENDENCY_CHECKER = 'true'
  const { getPayload } = await import('payload')
  const config = await (await import('@payload-config')).default
  const payload = await getPayload({
    config: {
      ...config,
      typescript: { ...config.typescript, autoGenerate: false },
    },
  })
  await payload.db.migrate()
  console.log('migrate-up: complete')
  process.exit(0)
}

void main().catch((err) => {
  console.error('migrate-up failed:', err)
  process.exit(1)
})
