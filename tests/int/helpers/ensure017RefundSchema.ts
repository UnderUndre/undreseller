import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

export async function ensure017RefundSchema(payload: Payload): Promise<void> {
  await payload.db.drizzle.execute(sql`
    CREATE TABLE IF NOT EXISTS package_refund_markers (
      id serial PRIMARY KEY NOT NULL,
      provider varchar NOT NULL,
      provider_ref varchar NOT NULL,
      event_type varchar DEFAULT 'purchase.fully_refunded' NOT NULL,
      status varchar DEFAULT 'REVOKED' NOT NULL,
      updated_at timestamp(3) with time zone DEFAULT now() NOT NULL,
      created_at timestamp(3) with time zone DEFAULT now() NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS package_refund_markers_provider_ref_uidx
      ON package_refund_markers (provider, provider_ref);
    CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_client_source_type_uidx
      ON credit_ledger (client_id, source_ref, type);
    CREATE INDEX IF NOT EXISTS credit_ledger_client_expires_idx
      ON credit_ledger (client_id, expires_at);
    CREATE UNIQUE INDEX IF NOT EXISTS memberships_client_version_sub_uidx
      ON memberships (client_id, plan_version_id)
      WHERE status IN ('active', 'past_due', 'paused') AND grant_source = 'subscription';
  `)
}
