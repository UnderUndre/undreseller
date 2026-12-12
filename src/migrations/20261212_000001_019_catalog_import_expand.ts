import type { MigrateDownArgs, MigrateUpArgs } from '@payloadcms/db-postgres'
import { sql } from '@payloadcms/db-postgres'

/**
 * Spec 019-catalog-import-ai-agents — Expand-Only Migration (Wave 1 MVP).
 *
 * Adds:
 * 1. `enum_catalog_import_batches_source` & `enum_catalog_import_batches_status`
 * 2. `catalog_import_batches` table + indexes (`status`, `idempotency_key`, `actor_user_id`, `created_at`)
 * 3. Payload `Users.auth.useAPIKey` columns (`enable_a_p_i_key`, `api_key`, `api_key_index`)
 *    + `users_api_key_index_idx` with bounded `lock_timeout = '5s'`
 * 4. `payload_locked_documents_rels.catalog_import_batches_id` FK column + index
 * 5. `catalog-import-apply` task slug enum values on `payload_jobs` enums
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    DO $$ BEGIN
      CREATE TYPE "public"."enum_catalog_import_batches_source" AS ENUM(
        'csv', 'xlsx', 'jsonl', 'cli', 'preset', 'bulk_edit'
      );
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    DO $$ BEGIN
      CREATE TYPE "public"."enum_catalog_import_batches_status" AS ENUM(
        'staging', 'planned', 'applying', 'applied', 'partial',
        'failed', 'published', 'rolling_back', 'rolled_back', 'rollback_failed'
      );
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    CREATE TABLE IF NOT EXISTS "catalog_import_batches" (
      "id" serial PRIMARY KEY NOT NULL,
      "source" "enum_catalog_import_batches_source" DEFAULT 'jsonl' NOT NULL,
      "status" "enum_catalog_import_batches_status" DEFAULT 'planned' NOT NULL,
      "actor_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
      "idempotency_key" varchar,
      "payload_sha256" varchar,
      "total_rows" numeric DEFAULT 0 NOT NULL,
      "processed_rows" numeric DEFAULT 0 NOT NULL,
      "created_count" numeric DEFAULT 0 NOT NULL,
      "updated_count" numeric DEFAULT 0 NOT NULL,
      "skipped_count" numeric DEFAULT 0 NOT NULL,
      "failed_count" numeric DEFAULT 0 NOT NULL,
      "staged_plan_json" jsonb,
      "summary_json" jsonb,
      "errors_json" jsonb,
      "warnings_json" jsonb,
      "rollback_snapshot_json" jsonb,
      "chunks_received" numeric DEFAULT 0,
      "applied_at" timestamp(3) with time zone,
      "published_at" timestamp(3) with time zone,
      "rolled_back_at" timestamp(3) with time zone,
      "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
      "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS "catalog_import_batches_idempotency_key_idx"
      ON "catalog_import_batches" ("idempotency_key");
    CREATE INDEX IF NOT EXISTS "catalog_import_batches_status_idx"
      ON "catalog_import_batches" ("status");
    CREATE INDEX IF NOT EXISTS "catalog_import_batches_actor_user_idx"
      ON "catalog_import_batches" ("actor_user_id");
    CREATE INDEX IF NOT EXISTS "catalog_import_batches_created_at_idx"
      ON "catalog_import_batches" ("created_at");
    CREATE INDEX IF NOT EXISTS "catalog_import_batches_updated_at_idx"
      ON "catalog_import_batches" ("updated_at");

    SET LOCAL lock_timeout = '5s';

    ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "enable_a_p_i_key" boolean,
      ADD COLUMN IF NOT EXISTS "api_key" varchar,
      ADD COLUMN IF NOT EXISTS "api_key_index" varchar;

    CREATE INDEX IF NOT EXISTS "users_api_key_index_idx"
      ON "users" ("api_key_index");

    ALTER TABLE "payload_locked_documents_rels"
      ADD COLUMN IF NOT EXISTS "catalog_import_batches_id" integer
      REFERENCES "catalog_import_batches"("id") ON DELETE CASCADE;

    CREATE INDEX IF NOT EXISTS "payload_locked_documents_rels_catalog_import_batches_id_idx"
      ON "payload_locked_documents_rels" ("catalog_import_batches_id");

    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'enum_payload_jobs_task_slug') THEN
        ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE IF NOT EXISTS 'catalog-import-apply';
      END IF;
    END $$;

    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'enum_payload_jobs_log_task_slug') THEN
        ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE IF NOT EXISTS 'catalog-import-apply';
      END IF;
    END $$;
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    SET LOCAL lock_timeout = '5s';

    DROP INDEX IF EXISTS "payload_locked_documents_rels_catalog_import_batches_id_idx";
    ALTER TABLE "payload_locked_documents_rels"
      DROP COLUMN IF EXISTS "catalog_import_batches_id";

    DROP INDEX IF EXISTS "users_api_key_index_idx";
    ALTER TABLE "users"
      DROP COLUMN IF EXISTS "api_key_index",
      DROP COLUMN IF EXISTS "api_key",
      DROP COLUMN IF EXISTS "enable_a_p_i_key";

    DROP TABLE IF EXISTS "catalog_import_batches";
    DROP TYPE IF EXISTS "public"."enum_catalog_import_batches_status";
    DROP TYPE IF EXISTS "public"."enum_catalog_import_batches_source";
  `)
}
