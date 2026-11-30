import { MigrateDownArgs, MigrateUpArgs, sql } from '@payloadcms/db-postgres'

/**
 * Migration for 017-code-review (FR-1701..1704, FR-1708, FR-1714, FR-1717..1719 —
 * Expand-only, Constitution X; qoder F7/F8/F10, analyze M-Z1 lineage).
 *
 * Mirrors the push-managed membership schema (dev parity source, probe 2026-11-30)
 * plus the 017 remediation objects:
 *  - 8 tables: 5 membership collections + plan_versions_rels + telegram_staff_confirmations
 *    + migration-only package_refund_markers (UNIQUE(provider,provider_ref); no DDL on payment_events)
 *  - stable self-FK credit_ledger.grant_ref_id (Payload field `grantRef` NOT renamed; fix AG-F1 42703)
 *  - slot_reservations.settlement_json, nullable telegram_outbox.lease_token,
 *    nullable orders.refund_attempt_id varchar(36)
 *  - telegram_staff_confirmations slot binding: slot_fingerprint + schedule_version NOT NULL
 *  - additive enum labels 'order-refund' in BOTH payload_jobs enums (permanent; down() never drops labels)
 *  - payload_locked_documents_rels: 5 metadata-only columns + NOT VALID FKs (indexes/VALIDATE
 *    run later via scripts/apply-nonlocking-ddl.ts — T009, non-transactional)
 *
 * Everything is idempotent (IF NOT EXISTS / DO-guarded) with bounded lock/statement timeouts;
 * a lock timeout aborts before the migration ledger commits and is safe to rerun.
 * `down()` is a guarded scratch/test operation — NEVER a production rollback path.
 */
const BOUNDED = sql`SET lock_timeout = '5s'; SET statement_timeout = '60s';`

const ENUMS = sql`
  DO $$ BEGIN CREATE TYPE "enum_membership_plans_kind" AS ENUM('visits', 'discount'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE TYPE "enum_membership_plans_grant_source" AS ENUM('package', 'subscription'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE TYPE "enum_membership_plans_owner_role" AS ENUM('owner', 'performer'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE TYPE "enum_plan_versions_interval" AS ENUM('month', 'week', 'year'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE TYPE "enum_memberships_grant_source" AS ENUM('package', 'subscription'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE TYPE "enum_memberships_kind" AS ENUM('visits', 'discount'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE TYPE "enum_memberships_status" AS ENUM('active', 'past_due', 'paused', 'canceled', 'unpaid', 'expired'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE TYPE "enum_credit_ledger_type" AS ENUM('grant', 'consume', 'restore', 'expire'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE TYPE "enum_consent_records_channel" AS ENUM('web', 'telegram'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TYPE "enum_payload_jobs_task_slug" ADD VALUE IF NOT EXISTS 'order-refund'; EXCEPTION WHEN undefined_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TYPE "enum_payload_jobs_log_task_slug" ADD VALUE IF NOT EXISTS 'order-refund'; EXCEPTION WHEN undefined_object THEN NULL; END $$;
`

const TABLES = sql`
  CREATE TABLE IF NOT EXISTS "membership_plans" (
    "id" serial PRIMARY KEY NOT NULL,
    "kind" "enum_membership_plans_kind" NOT NULL,
    "grant_source" "enum_membership_plans_grant_source" NOT NULL,
    "active" boolean DEFAULT false,
    "owner_role" "enum_membership_plans_owner_role" DEFAULT 'owner' NOT NULL,
    "performer_id_id" integer,
    "current_version_id" integer,
    "title" varchar NOT NULL,
    "description" varchar,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  CREATE TABLE IF NOT EXISTS "plan_versions" (
    "id" serial PRIMARY KEY NOT NULL,
    "plan_id" integer NOT NULL,
    "version" numeric NOT NULL,
    "visits_count" numeric,
    "price_minor" numeric NOT NULL,
    "currency" varchar DEFAULT 'USD' NOT NULL,
    "interval" "enum_plan_versions_interval",
    "discount_percent" numeric,
    "discount_fixed_minor" numeric,
    "rules" jsonb NOT NULL,
    "stripe_price_id" varchar,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  CREATE TABLE IF NOT EXISTS "plan_versions_rels" (
    "id" serial PRIMARY KEY NOT NULL,
    "order" integer,
    "parent_id" integer NOT NULL,
    "path" varchar NOT NULL,
    "products_id" integer
  );
  CREATE TABLE IF NOT EXISTS "memberships" (
    "id" serial PRIMARY KEY NOT NULL,
    "client_id" integer NOT NULL,
    "plan_version_id" integer NOT NULL,
    "grant_source" "enum_memberships_grant_source" NOT NULL,
    "kind" "enum_memberships_kind" NOT NULL,
    "status" "enum_memberships_status" DEFAULT 'active' NOT NULL,
    "current_period_start" timestamp(3) with time zone,
    "current_period_end" timestamp(3) with time zone,
    "stripe_subscription_id" varchar,
    "stripe_latest_invoice_id" varchar,
    "cancel_at_period_end" boolean DEFAULT false,
    "paused_at" timestamp(3) with time zone,
    "canceled_at" timestamp(3) with time zone,
    "consent_record_id" integer,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  CREATE TABLE IF NOT EXISTS "credit_ledger" (
    "id" serial PRIMARY KEY NOT NULL,
    "client_id" integer NOT NULL,
    "membership_id" integer,
    "plan_version_id" integer,
    "type" "enum_credit_ledger_type" NOT NULL,
    "amount" numeric NOT NULL,
    "grant_ref_id" integer,
    "source_ref" varchar NOT NULL,
    "reason" varchar NOT NULL,
    "expires_at" timestamp(3) with time zone,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  CREATE TABLE IF NOT EXISTS "consent_records" (
    "id" serial PRIMARY KEY NOT NULL,
    "client_id" integer NOT NULL,
    "plan_version_id" integer NOT NULL,
    "terms_version" varchar NOT NULL,
    "channel" "enum_consent_records_channel" NOT NULL,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  CREATE TABLE IF NOT EXISTS "telegram_staff_confirmations" (
    "id" serial PRIMARY KEY NOT NULL,
    "staff_chat_ref" varchar NOT NULL,
    "staff_actor_ref" varchar NOT NULL,
    "action" varchar NOT NULL,
    "reservation_id" integer NOT NULL,
    "first_update_id" varchar NOT NULL,
    "slot_fingerprint" varchar NOT NULL,
    "schedule_version" integer NOT NULL,
    "expires_at" timestamp(3) with time zone,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  CREATE TABLE IF NOT EXISTS "package_refund_markers" (
    "id" serial PRIMARY KEY NOT NULL,
    "provider" varchar NOT NULL,
    "provider_ref" varchar NOT NULL,
    "event_type" varchar DEFAULT 'purchase.fully_refunded' NOT NULL,
    "status" varchar DEFAULT 'REVOKED' NOT NULL,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
`

const COLUMNS = sql`
  ALTER TABLE "membership_plans" ALTER COLUMN "owner_role" SET NOT NULL;
  ALTER TABLE "slot_reservations" ADD COLUMN IF NOT EXISTS "settlement_json" jsonb;
  ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "refund_attempt_id" varchar(36);
  ALTER TABLE "telegram_outbox" ADD COLUMN IF NOT EXISTS "lease_token" uuid;
`

const PAYLOAD_FKS = sql`
  DO $$ BEGIN ALTER TABLE "membership_plans" ADD CONSTRAINT "membership_plans_performer_id_id_users_id_fk" FOREIGN KEY ("performer_id_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; WHEN duplicate_table THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "membership_plans" ADD CONSTRAINT "membership_plans_current_version_id_plan_versions_id_fk" FOREIGN KEY ("current_version_id") REFERENCES "public"."plan_versions"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "plan_versions" ADD CONSTRAINT "plan_versions_plan_id_membership_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."membership_plans"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "plan_versions_rels" ADD CONSTRAINT "plan_versions_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."plan_versions"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "plan_versions_rels" ADD CONSTRAINT "plan_versions_rels_products_fk" FOREIGN KEY ("products_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "memberships" ADD CONSTRAINT "memberships_client_id_users_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "memberships" ADD CONSTRAINT "memberships_plan_version_id_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."plan_versions"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "memberships" ADD CONSTRAINT "memberships_consent_record_id_consent_records_id_fk" FOREIGN KEY ("consent_record_id") REFERENCES "public"."consent_records"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "credit_ledger" ADD CONSTRAINT "credit_ledger_client_id_users_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "credit_ledger" ADD CONSTRAINT "credit_ledger_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "credit_ledger" ADD CONSTRAINT "credit_ledger_plan_version_id_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."plan_versions"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "credit_ledger" ADD CONSTRAINT "credit_ledger_grant_ref_id_credit_ledger_id_fk" FOREIGN KEY ("grant_ref_id") REFERENCES "public"."credit_ledger"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_client_id_users_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_plan_version_id_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."plan_versions"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
`

const PAYLOAD_INDEXES = sql`
  CREATE INDEX IF NOT EXISTS "membership_plans_performer_id_idx" ON "membership_plans" USING btree ("performer_id_id");
  CREATE INDEX IF NOT EXISTS "membership_plans_current_version_idx" ON "membership_plans" USING btree ("current_version_id");
  CREATE INDEX IF NOT EXISTS "membership_plans_updated_at_idx" ON "membership_plans" USING btree ("updated_at");
  CREATE INDEX IF NOT EXISTS "membership_plans_created_at_idx" ON "membership_plans" USING btree ("created_at");
  CREATE INDEX IF NOT EXISTS "plan_versions_plan_idx" ON "plan_versions" USING btree ("plan_id");
  CREATE INDEX IF NOT EXISTS "plan_versions_updated_at_idx" ON "plan_versions" USING btree ("updated_at");
  CREATE INDEX IF NOT EXISTS "plan_versions_created_at_idx" ON "plan_versions" USING btree ("created_at");
  CREATE INDEX IF NOT EXISTS "plan_versions_rels_order_idx" ON "plan_versions_rels" USING btree ("order");
  CREATE INDEX IF NOT EXISTS "plan_versions_rels_parent_idx" ON "plan_versions_rels" USING btree ("parent_id");
  CREATE INDEX IF NOT EXISTS "plan_versions_rels_path_idx" ON "plan_versions_rels" USING btree ("path");
  CREATE INDEX IF NOT EXISTS "plan_versions_rels_products_id_idx" ON "plan_versions_rels" USING btree ("products_id");
  CREATE INDEX IF NOT EXISTS "memberships_client_idx" ON "memberships" USING btree ("client_id");
  CREATE INDEX IF NOT EXISTS "memberships_plan_version_idx" ON "memberships" USING btree ("plan_version_id");
  CREATE INDEX IF NOT EXISTS "memberships_consent_record_idx" ON "memberships" USING btree ("consent_record_id");
  CREATE INDEX IF NOT EXISTS "memberships_updated_at_idx" ON "memberships" USING btree ("updated_at");
  CREATE INDEX IF NOT EXISTS "memberships_created_at_idx" ON "memberships" USING btree ("created_at");
  CREATE INDEX IF NOT EXISTS "credit_ledger_client_idx" ON "credit_ledger" USING btree ("client_id");
  CREATE INDEX IF NOT EXISTS "credit_ledger_membership_idx" ON "credit_ledger" USING btree ("membership_id");
  CREATE INDEX IF NOT EXISTS "credit_ledger_plan_version_idx" ON "credit_ledger" USING btree ("plan_version_id");
  CREATE INDEX IF NOT EXISTS "credit_ledger_grant_ref_idx" ON "credit_ledger" USING btree ("grant_ref_id");
  CREATE INDEX IF NOT EXISTS "credit_ledger_updated_at_idx" ON "credit_ledger" USING btree ("updated_at");
  CREATE INDEX IF NOT EXISTS "credit_ledger_created_at_idx" ON "credit_ledger" USING btree ("created_at");
  CREATE INDEX IF NOT EXISTS "consent_records_client_idx" ON "consent_records" USING btree ("client_id");
  CREATE INDEX IF NOT EXISTS "consent_records_plan_version_idx" ON "consent_records" USING btree ("plan_version_id");
  CREATE INDEX IF NOT EXISTS "consent_records_updated_at_idx" ON "consent_records" USING btree ("updated_at");
  CREATE INDEX IF NOT EXISTS "consent_records_created_at_idx" ON "consent_records" USING btree ("created_at");
  CREATE UNIQUE INDEX IF NOT EXISTS "plan_versions_plan_version_uidx" ON "plan_versions" USING btree ("plan_id","version");
  CREATE UNIQUE INDEX IF NOT EXISTS "package_refund_markers_provider_ref_uidx" ON "package_refund_markers" USING btree ("provider","provider_ref");
  CREATE UNIQUE INDEX IF NOT EXISTS "telegram_staff_confirmations_barrier_uidx" ON "telegram_staff_confirmations" USING btree ("staff_chat_ref","staff_actor_ref","action","reservation_id");
`

const LOCKED_DOCS_RELS = sql`
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN IF NOT EXISTS "membership_plans_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN IF NOT EXISTS "plan_versions_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN IF NOT EXISTS "memberships_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN IF NOT EXISTS "credit_ledger_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN IF NOT EXISTS "consent_records_id" integer;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_membership_plans_id_fk";
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_plan_versions_id_fk";
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_memberships_id_fk";
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_credit_ledger_id_fk";
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_consent_records_id_fk";
  -- Push-parity FK names/actions (probe 2026-11-30): CASCADE, NOT VALID until
  -- scripts/apply-nonlocking-ddl.ts VALIDATEs them (T009, non-transactional).
  DO $$ BEGIN ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_membership_plans_fk" FOREIGN KEY ("membership_plans_id") REFERENCES "public"."membership_plans"("id") ON DELETE CASCADE NOT VALID; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_plan_versions_fk" FOREIGN KEY ("plan_versions_id") REFERENCES "public"."plan_versions"("id") ON DELETE CASCADE NOT VALID; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_memberships_fk" FOREIGN KEY ("memberships_id") REFERENCES "public"."memberships"("id") ON DELETE CASCADE NOT VALID; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_credit_ledger_fk" FOREIGN KEY ("credit_ledger_id") REFERENCES "public"."credit_ledger"("id") ON DELETE CASCADE NOT VALID; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_consent_records_fk" FOREIGN KEY ("consent_records_id") REFERENCES "public"."consent_records"("id") ON DELETE CASCADE NOT VALID; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(BOUNDED)
  await db.execute(ENUMS)
  await db.execute(TABLES)
  await db.execute(COLUMNS)
  await db.execute(PAYLOAD_FKS)
  await db.execute(PAYLOAD_INDEXES)
  await db.execute(LOCKED_DOCS_RELS)
}

/**
 * Guarded down (FR-1701, NFR-1703; qoder F8): aborts when ANY migration-owned
 * object holds rows/data. The additive `order-refund` enum labels are permanent
 * (PostgreSQL cannot drop enum values) and never block the guard. Scratch/test only.
 */
export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DO $$
    DECLARE violation text;
    BEGIN
      IF EXISTS (SELECT 1 FROM membership_plans)
        OR EXISTS (SELECT 1 FROM plan_versions)
        OR EXISTS (SELECT 1 FROM plan_versions_rels)
        OR EXISTS (SELECT 1 FROM memberships)
        OR EXISTS (SELECT 1 FROM credit_ledger)
        OR EXISTS (SELECT 1 FROM consent_records)
        OR EXISTS (SELECT 1 FROM telegram_staff_confirmations)
        OR EXISTS (SELECT 1 FROM package_refund_markers)
        OR (EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'slot_reservations' AND column_name = 'settlement_json')
            AND EXISTS (SELECT 1 FROM slot_reservations WHERE settlement_json IS NOT NULL))
        OR (EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'telegram_outbox' AND column_name = 'lease_token')
            AND EXISTS (SELECT 1 FROM telegram_outbox WHERE lease_token IS NOT NULL))
        OR (EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'orders' AND column_name = 'refund_attempt_id')
            AND EXISTS (SELECT 1 FROM orders WHERE refund_attempt_id IS NOT NULL))
        OR EXISTS (SELECT 1 FROM telegram_staff_confirmations WHERE slot_fingerprint IS NOT NULL OR schedule_version IS NOT NULL)
        OR EXISTS (SELECT 1 FROM payload_locked_documents_rels WHERE membership_plans_id IS NOT NULL OR plan_versions_id IS NOT NULL OR memberships_id IS NOT NULL OR credit_ledger_id IS NOT NULL OR consent_records_id IS NOT NULL)
        OR EXISTS (SELECT 1 FROM payload_jobs WHERE task_slug = 'order-refund')
        OR EXISTS (SELECT 1 FROM payload_jobs_log WHERE task_slug = 'order-refund')
      THEN
        violation = '017 down() refused: migration-owned objects contain data (guarded down is scratch/test only)';
        RAISE EXCEPTION '%', violation;
      END IF;
    END $$;
  `)
  await db.execute(sql`
    DROP INDEX IF EXISTS "telegram_staff_confirmations_barrier_uidx";
    DROP INDEX IF EXISTS "package_refund_markers_provider_ref_uidx";
    DROP INDEX IF EXISTS "plan_versions_plan_version_uidx";
    DROP INDEX IF EXISTS "consent_records_created_at_idx";
    DROP INDEX IF EXISTS "consent_records_updated_at_idx";
    DROP INDEX IF EXISTS "credit_ledger_created_at_idx";
    DROP INDEX IF EXISTS "credit_ledger_updated_at_idx";
    DROP INDEX IF EXISTS "credit_ledger_grant_ref_idx";
    DROP INDEX IF EXISTS "credit_ledger_plan_version_idx";
    DROP INDEX IF EXISTS "credit_ledger_membership_idx";
    DROP INDEX IF EXISTS "credit_ledger_client_idx";
    DROP INDEX IF EXISTS "consent_records_plan_version_idx";
    DROP INDEX IF EXISTS "consent_records_client_idx";
    DROP INDEX IF EXISTS "memberships_created_at_idx";
    DROP INDEX IF EXISTS "memberships_updated_at_idx";
    DROP INDEX IF EXISTS "memberships_consent_record_idx";
    DROP INDEX IF EXISTS "memberships_plan_version_idx";
    DROP INDEX IF EXISTS "memberships_client_idx";
    DROP INDEX IF EXISTS "plan_versions_rels_products_id_idx";
    DROP INDEX IF EXISTS "plan_versions_rels_path_idx";
    DROP INDEX IF EXISTS "plan_versions_rels_parent_idx";
    DROP INDEX IF EXISTS "plan_versions_rels_order_idx";
    DROP INDEX IF EXISTS "plan_versions_created_at_idx";
    DROP INDEX IF EXISTS "plan_versions_updated_at_idx";
    DROP INDEX IF EXISTS "plan_versions_plan_idx";
    DROP INDEX IF EXISTS "membership_plans_created_at_idx";
    DROP INDEX IF EXISTS "membership_plans_updated_at_idx";
    DROP INDEX IF EXISTS "membership_plans_current_version_idx";
    DROP INDEX IF EXISTS "membership_plans_performer_id_idx";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_consent_records_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_consent_records_id_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_credit_ledger_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_credit_ledger_id_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_memberships_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_memberships_id_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_plan_versions_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_plan_versions_id_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_membership_plans_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_membership_plans_id_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "consent_records_id";
    ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "credit_ledger_id";
    ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "memberships_id";
    ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "plan_versions_id";
    ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "membership_plans_id";
    ALTER TABLE "membership_plans" DROP CONSTRAINT IF EXISTS "membership_plans_current_version_id_plan_versions_id_fk";
    ALTER TABLE "plan_versions" DROP CONSTRAINT IF EXISTS "plan_versions_plan_id_membership_plans_id_fk";
    DROP TABLE IF EXISTS "credit_ledger";
    DROP TABLE IF EXISTS "memberships";
    DROP TABLE IF EXISTS "consent_records";
    DROP TABLE IF EXISTS "plan_versions_rels";
    DROP TABLE IF EXISTS "plan_versions";
    DROP TABLE IF EXISTS "membership_plans";
    DROP TABLE IF EXISTS "package_refund_markers";
    DROP TABLE IF EXISTS "telegram_staff_confirmations";
    ALTER TABLE "telegram_outbox" DROP COLUMN IF EXISTS "lease_token";
    ALTER TABLE "orders" DROP COLUMN IF EXISTS "refund_attempt_id";
    ALTER TABLE "slot_reservations" DROP COLUMN IF EXISTS "settlement_json";
  `)
}
