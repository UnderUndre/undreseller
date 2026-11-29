import 'dotenv/config'

/**
 * push-schema (spec 017 FR-1726f, research D3): boots Payload in development on
 * DATABASE_URL so the drizzle push syncs the collection schema — the dev/QA
 * counterpart of `payload migrate` used by the schema-parity fixtures (T013).
 * No side effects beyond the schema; exits explicitly so CI/scripts never hang
 * on the Payload jobs scheduler.
 */
async function main(): Promise<void> {
  (process.env as { NODE_ENV?: string }).NODE_ENV = 'development'
  const { getPayload } = await import('payload')
  const configPromise = (await import('@payload-config')).default
  await getPayload({ config: configPromise })
  console.log('push-schema: development schema sync complete')
  process.exit(0)
}

void main().catch((err) => {
  console.error('push-schema failed:', err)
  process.exit(1)
})
