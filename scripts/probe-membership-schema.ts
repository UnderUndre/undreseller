import 'dotenv/config'
import { sql } from '@payloadcms/db-postgres'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

/** One-shot schema probe: dump the push-managed membership tables (T006 parity source). */
async function main(): Promise<void> {
  (process.env as { NODE_ENV?: string }).NODE_ENV = 'development'
  const payload = await getPayload({ config: configPromise })
  const db: any = payload.db
  const q = async (query: ReturnType<typeof sql>) => (await db.execute({ drizzle: db.drizzle, sql: query })).rows
  const tables = ['membership_plans', 'plan_versions', 'memberships', 'credit_ledger', 'consent_records', 'plan_versions_rels']
  for (const t of tables) {
    const cols = await q(sql`
      SELECT column_name, data_type, is_nullable, column_default
      FROM information_schema.columns WHERE table_name = ${t} ORDER BY ordinal_position`)
    console.log(`== ${t} ==`)
    for (const c of cols as Array<Record<string, unknown>>) {
      console.log(`  ${c.column_name} ${c.data_type} null=${c.is_nullable} def=${c.column_default ?? '-'}`)
    }
  }
  const cons = await q(sql`
      SELECT conrelid::regclass AS tbl, conname, pg_get_constraintdef(c.oid) AS def
      FROM pg_constraint c
      WHERE conrelid IN ('membership_plans'::regclass,'plan_versions'::regclass,'memberships'::regclass,'credit_ledger'::regclass,'consent_records'::regclass,'plan_versions_rels'::regclass)
      ORDER BY conrelid::regclass::text, conname`)
  console.log('== constraints ==')
  for (const r of cons as Array<Record<string, unknown>>) console.log(`  ${r.tbl} ${r.conname}: ${r.def}`)
  const mIdx = await q(sql`
      SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'memberships' AND indexname NOT LIKE '%_pkey'`)
  console.log('== memberships indexes ==')
  for (const r of mIdx as Array<Record<string, unknown>>) console.log(`  ${r.indexname}: ${r.indexdef}`)
  const en = await q(sql`SELECT t.typname AS typ, e.enumlabel AS lbl FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname LIKE 'enum_membership%' OR t.typname LIKE 'enum_plan_versions%' OR t.typname LIKE 'enum_credit%' OR t.typname LIKE 'enum_consent%' ORDER BY t.typname, e.enumsortorder`)
  console.log('== enums ==')
  for (const r of en as Array<Record<string, unknown>>) console.log('  ' + r.typ + ': ' + r.lbl)
  process.exit(0)
}

void main().catch((e) => {
  console.error(e)
  process.exit(1)
})
