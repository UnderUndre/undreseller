import { MigrateDownArgs, MigrateUpArgs, sql } from '@payloadcms/db-postgres'

/**
 * Migration for 016-subscriptions (FR-1601, Expand-only — Principle X):
 * - settlement_json jsonb on booking_intents + orders (settlement snapshots, US3)
 * - composite/partial UNIQUE + FIFO indexes for credit_ledger (fix AG-F2:
 *   per-client granular idempotency; the table itself is Payload-owned —
 *   created by the collection schema sync, this migration adds ONLY what
 *   Payload cannot express: partial/conditional uniques and enum DDL)
 * - Payload Jobs enum DDL for the membership task slugs (fix AG-F7, canon of
 *   20261118_000001_local_ai_triage.ts:10) — without it the queue throws
 *   22P02 invalid input value for enum.
 * down() drops only the new; the enum values are kept (enum ALTER is
 * transactional-safe here; removal is a dedicated cleanup decision).
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "booking_intents" ADD COLUMN IF NOT EXISTS "settlement_json" jsonb;
    ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "settlement_json" jsonb;
  `)
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS "credit_ledger_client_source_type_uidx"
      ON "credit_ledger" ("client_id", "source_ref", "type");
    CREATE INDEX IF NOT EXISTS "credit_ledger_client_expires_idx"
      ON "credit_ledger" ("client_id", "expires_at");
    CREATE UNIQUE INDEX IF NOT EXISTS "memberships_client_version_sub_uidx"
      ON "memberships" ("client_id", "plan_version_id")
      WHERE status IN ('active', 'past_due', 'paused') AND grant_source = 'subscription';
  `)
  await db.execute(sql`
    ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE IF NOT EXISTS 'expiry-sweep';
    ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE IF NOT EXISTS 'expiry-sweep';
    ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE IF NOT EXISTS 'pre-expiry-notify';
    ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE IF NOT EXISTS 'pre-expiry-notify';
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "memberships_client_version_sub_uidx";
    DROP INDEX IF EXISTS "credit_ledger_client_expires_idx";
    DROP INDEX IF EXISTS "credit_ledger_client_source_type_uidx";
    ALTER TABLE "booking_intents" DROP COLUMN IF EXISTS "settlement_json";
    ALTER TABLE "orders" DROP COLUMN IF EXISTS "settlement_json";
  `)
}
