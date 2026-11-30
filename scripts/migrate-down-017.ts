import 'dotenv/config'

import { sql } from '@payloadcms/db-postgres'

async function main(): Promise<void> {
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
  const migration = await import('../src/migrations/20261122_000002_memberships_schema')
  await payload.db.drizzle.transaction(async (trx) => {
    const db = { execute: (query: ReturnType<typeof sql>) => trx.execute(query) }
    await migration.down({ db } as Parameters<typeof migration.down>[0])
  })
  console.log('migrate-down-017: complete')
  process.exit(0)
}

void main().catch((err) => {
  console.error('migrate-down-017 failed:', err)
  process.exit(1)
})
