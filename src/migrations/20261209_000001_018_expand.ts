import { MigrateDownArgs, MigrateUpArgs, sql } from '@payloadcms/db-postgres'

/**
 * Spec 018 Expand Migration (MIG-01 .. MIG-09).
 * Uses serial/integer PK/FKs matching existing Payload schema, additive IF NOT EXISTS DDL,
 * and idempotent unique indexes for gift cards, referrals, wallet passes, payment links, and reviews.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  // MIG-01: BookingConsentSnapshots & ConsentRetentionExemption
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS booking_consent_snapshots (
      id serial PRIMARY KEY,
      reservation_id integer NOT NULL UNIQUE REFERENCES slot_reservations(id) ON DELETE CASCADE,
      policy_version varchar(32) NOT NULL,
      policy_hash varchar(64) NOT NULL,
      policy_text text NOT NULL,
      policy_url varchar(256) NOT NULL,
      accepted_at timestamptz NOT NULL,
      channel varchar(20) NOT NULL DEFAULT 'web',
      locale varchar(10) NOT NULL DEFAULT 'ru',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    -- Column contract shared by the ConsentRetentionExemption collection
    -- fields and the raw-SQL dispute-evidence writers (disputeEvidence.ts,
    -- disputeEvidencePurge): plural table name, retained_until_ts, reason enum.
    DO $$ BEGIN
      CREATE TYPE enum_consent_retention_exemptions_reason AS ENUM ('visa_ce3_0', 'legal');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;

    CREATE TABLE IF NOT EXISTS consent_retention_exemptions (
      id serial PRIMARY KEY,
      reservation_id integer NOT NULL UNIQUE REFERENCES slot_reservations(id) ON DELETE CASCADE,
      stripe_customer_id varchar,
      ip_hash varchar(64),
      email_hash varchar(64),
      retained_until_ts timestamptz NOT NULL,
      reason enum_consent_retention_exemptions_reason NOT NULL DEFAULT 'visa_ce3_0',
      policy_version varchar NOT NULL,
      dispute_opened_at timestamptz,
      dispute_closed_at timestamptz,
      purged_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_cre_retained_until_ts ON consent_retention_exemptions (retained_until_ts);
    -- Cleanup for DBs migrated by the pre-fix draft of this migration.
    DROP TABLE IF EXISTS consent_retention_exemption;
  `)

  // MIG-02: SlotReservations + Users + CreditLedger + Products additive columns
  await db.execute(sql`
    -- Types mirror push-generated columns (parity fixture): consentSnapshotId
    -- is a Payload number field (numeric), date fields are timestamp(3).
    ALTER TABLE slot_reservations
      ADD COLUMN IF NOT EXISTS consent_snapshot_id numeric,
      ADD COLUMN IF NOT EXISTS intake_responses jsonb,
      ADD COLUMN IF NOT EXISTS rebook_prompt_sent_at timestamp(3) with time zone,
      ADD COLUMN IF NOT EXISTS visit_closed_at timestamp(3) with time zone,
      ADD COLUMN IF NOT EXISTS review_request_sent_at timestamp(3) with time zone;

    CREATE INDEX IF NOT EXISTS idx_sr_visit_closed_at ON slot_reservations (visit_closed_at);

    -- Select-backed columns must use the ENUM types drizzle push generates
    -- (schema-parity fixture compares migrate vs push column types); the
    -- collection fields are not required, so push columns stay nullable.
    DO $$ BEGIN
      CREATE TYPE enum_users_messaging_consent AS ENUM ('none', 'email', 'telegram', 'both');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;

    DO $$ BEGIN
      CREATE TYPE enum_credit_ledger_grant_type AS ENUM ('standard', 'referral');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;

    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS messaging_consent enum_users_messaging_consent DEFAULT 'none';

    ALTER TABLE credit_ledger
      ADD COLUMN IF NOT EXISTS grant_type enum_credit_ledger_grant_type DEFAULT 'standard';

    -- Convert varchar drafts of this migration (DBs migrated before the enum
    -- fix): values are valid enum labels, so the USING cast is lossless.
    DO $$
    DECLARE r record;
    BEGIN
      FOR r IN
        SELECT * FROM (VALUES
          ('users', 'messaging_consent', 'enum_users_messaging_consent', 'none'),
          ('credit_ledger', 'grant_type', 'enum_credit_ledger_grant_type', 'standard')
        ) AS v(tbl, col, typ, def)
      LOOP
        IF (SELECT data_type FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = r.tbl AND column_name = r.col) = 'character varying' THEN
          EXECUTE format('ALTER TABLE %I ALTER COLUMN %I DROP DEFAULT', r.tbl, r.col);
          EXECUTE format('ALTER TABLE %I ALTER COLUMN %I DROP NOT NULL', r.tbl, r.col);
          EXECUTE format('ALTER TABLE %I ALTER COLUMN %I TYPE %s USING %I::%s', r.tbl, r.col, r.typ, r.col, r.typ);
          EXECUTE format('ALTER TABLE %I ALTER COLUMN %I SET DEFAULT %L', r.tbl, r.col, r.def);
        END IF;
      END LOOP;
    END $$;

    ALTER TABLE products
      ADD COLUMN IF NOT EXISTS rebook_interval_days integer,
      ADD COLUMN IF NOT EXISTS intake_form_schema jsonb,
      ADD COLUMN IF NOT EXISTS reviews_enabled boolean NOT NULL DEFAULT false;

    -- Products carry versions (plugin-ecommerce): Payload mirrors every field
    -- into _products_v with a version_ prefix, so the versions table needs
    -- the same columns or version saves fail at runtime.
    ALTER TABLE _products_v
      ADD COLUMN IF NOT EXISTS version_rebook_interval_days integer,
      ADD COLUMN IF NOT EXISTS version_intake_form_schema jsonb,
      ADD COLUMN IF NOT EXISTS version_reviews_enabled boolean DEFAULT false;

    -- Job task_slug enums (created by 20261122_000002) must learn the five
    -- spec-018 tasks registered in payload.config jobs.tasks.
    ALTER TYPE enum_payload_jobs_task_slug ADD VALUE IF NOT EXISTS 'visit-close-sweep';
    ALTER TYPE enum_payload_jobs_task_slug ADD VALUE IF NOT EXISTS 'dispute-evidence-purge';
    ALTER TYPE enum_payload_jobs_task_slug ADD VALUE IF NOT EXISTS 'gift-card-expiry';
    ALTER TYPE enum_payload_jobs_task_slug ADD VALUE IF NOT EXISTS 'rebook-sweep';
    ALTER TYPE enum_payload_jobs_task_slug ADD VALUE IF NOT EXISTS 'review-request-sweep';
    ALTER TYPE enum_payload_jobs_log_task_slug ADD VALUE IF NOT EXISTS 'visit-close-sweep';
    ALTER TYPE enum_payload_jobs_log_task_slug ADD VALUE IF NOT EXISTS 'dispute-evidence-purge';
    ALTER TYPE enum_payload_jobs_log_task_slug ADD VALUE IF NOT EXISTS 'gift-card-expiry';
    ALTER TYPE enum_payload_jobs_log_task_slug ADD VALUE IF NOT EXISTS 'rebook-sweep';
    ALTER TYPE enum_payload_jobs_log_task_slug ADD VALUE IF NOT EXISTS 'review-request-sweep';
  `)

  // MIG-03: FeatureSettings global
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS feature_settings (
      id serial PRIMARY KEY,
      gift_card_purchase_enabled boolean NOT NULL DEFAULT false,
      gift_card_jurisdiction_check_at timestamptz,
      gift_card_validity_days integer NOT NULL DEFAULT 1825,
      referral_reward_kind varchar(16) NOT NULL DEFAULT 'visit',
      referral_visit_credits integer NOT NULL DEFAULT 1,
      referral_money_minor integer NOT NULL DEFAULT 0,
      referral_expiry_days integer,
      referral_per_user_cap integer NOT NULL DEFAULT 50,
      referral_monthly_cap_minor integer,
      referral_visit_cap_count integer NOT NULL DEFAULT 100,
      payment_link_max_minor integer NOT NULL DEFAULT 50000,
      quiet_hours_start integer NOT NULL DEFAULT 22,
      quiet_hours_end integer NOT NULL DEFAULT 9,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `)

  // MIG-04: GiftCards & GiftCardTransactions
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS gift_cards (
      id serial PRIMARY KEY,
      code_hash varchar(64) NOT NULL UNIQUE,
      amount_minor integer NOT NULL CHECK (amount_minor > 0),
      currency varchar(3) NOT NULL DEFAULT 'USD',
      balance_minor integer NOT NULL CHECK (balance_minor >= 0),
      holder_user_id integer REFERENCES users(id) ON DELETE SET NULL,
      recipient_email_hash varchar(64),
      expiry_ts timestamptz NOT NULL,
      transferable boolean NOT NULL DEFAULT true,
      status varchar(16) NOT NULL DEFAULT 'ISSUED',
      origin varchar(16) NOT NULL DEFAULT 'purchased',
      issued_by_order_id integer REFERENCES orders(id) ON DELETE SET NULL,
      created_ts timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_gc_status_expiry ON gift_cards (status, expiry_ts);

    CREATE TABLE IF NOT EXISTS gift_card_transactions (
      id serial PRIMARY KEY,
      gift_card_id integer NOT NULL REFERENCES gift_cards(id) ON DELETE CASCADE,
      type varchar(16) NOT NULL,
      amount_minor integer NOT NULL,
      source_ref varchar(128) NOT NULL,
      reservation_id integer REFERENCES slot_reservations(id) ON DELETE SET NULL,
      reason varchar(200),
      created_ts timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (gift_card_id, type, source_ref)
    );
  `)

  // MIG-05: ReferralCodes & ReferralRedemptions
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS referral_codes (
      id serial PRIMARY KEY,
      code varchar(32) NOT NULL UNIQUE,
      referrer_user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status varchar(16) NOT NULL DEFAULT 'ASSIGNED',
      expires_at timestamptz,
      created_ts timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_codes_one_assigned
      ON referral_codes (referrer_user_id) WHERE status = 'ASSIGNED';

    CREATE TABLE IF NOT EXISTS referral_redemptions (
      id serial PRIMARY KEY,
      code_id integer NOT NULL REFERENCES referral_codes(id) ON DELETE CASCADE,
      referrer_user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      referee_user_id integer NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      referee_email_hash varchar(64) NOT NULL,
      vesting_reservation_id integer REFERENCES slot_reservations(id) ON DELETE SET NULL,
      status varchar(16) NOT NULL DEFAULT 'PAIRED',
      paired_at timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (code_id, referee_user_id)
    );
  `)

  // MIG-06: WalletPasses
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS wallet_passes (
      id serial PRIMARY KEY,
      reservation_id integer NOT NULL REFERENCES slot_reservations(id) ON DELETE CASCADE,
      platform varchar(16) NOT NULL,
      serial_number varchar(64) NOT NULL UNIQUE,
      auth_token_hash varchar(128) NOT NULL,
      device_library_identifier varchar(128),
      push_token varchar(256),
      status varchar(20) NOT NULL DEFAULT 'ACTIVE',
      last_updated_ts timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_wp_device ON wallet_passes (device_library_identifier);
  `)

  // MIG-07: PaymentLinks
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS payment_links (
      id serial PRIMARY KEY,
      order_id integer NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      kind varchar(16) NOT NULL,
      amount_minor integer NOT NULL CHECK (amount_minor > 0),
      currency varchar(3) NOT NULL DEFAULT 'USD',
      stripe_payment_link_id varchar(128) NOT NULL,
      url varchar(512) NOT NULL,
      status varchar(16) NOT NULL DEFAULT 'ACTIVE',
      created_by_user_id integer REFERENCES users(id) ON DELETE SET NULL,
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (order_id, kind)
    );
  `)

  // MIG-08 & MIG-09: Reviews
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS reviews (
      id serial PRIMARY KEY,
      reservation_id integer NOT NULL UNIQUE REFERENCES slot_reservations(id) ON DELETE CASCADE,
      product_id integer NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      author_user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating integer NOT NULL CHECK (rating >= 1 AND rating <= 5),
      text text,
      status varchar(16) NOT NULL DEFAULT 'PENDING',
      moderation_note varchar(500),
      published_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_reviews_product_status ON reviews (product_id, status);
  `)

  // MIG-10: locked-document rels columns + FeatureSettings global side tables.
  // Payload's locked-docs query joins payload_locked_documents_rels across ALL
  // collections, so every 018 collection needs its `<table>_id` column there;
  // the global's array/group fields live in `_<global>_<field>` side tables.
  await db.execute(sql`
    ALTER TABLE payload_locked_documents_rels
      ADD COLUMN IF NOT EXISTS booking_consent_snapshots_id integer REFERENCES booking_consent_snapshots(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS consent_retention_exemptions_id integer REFERENCES consent_retention_exemptions(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS gift_cards_id integer REFERENCES gift_cards(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS gift_card_transactions_id integer REFERENCES gift_card_transactions(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS referral_codes_id integer REFERENCES referral_codes(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS referral_redemptions_id integer REFERENCES referral_redemptions(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS wallet_passes_id integer REFERENCES wallet_passes(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS payment_links_id integer REFERENCES payment_links(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS reviews_id integer REFERENCES reviews(id) ON DELETE SET NULL;

    CREATE TABLE IF NOT EXISTS feature_settings_embed_allowed_origins (
      _order integer NOT NULL,
      _parent_id integer NOT NULL REFERENCES feature_settings(id) ON DELETE CASCADE,
      id varchar NOT NULL,
      origin varchar NOT NULL
    );
    CREATE INDEX IF NOT EXISTS feature_settings_embed_allowed_origins_order_idx
      ON feature_settings_embed_allowed_origins (_order);
    CREATE INDEX IF NOT EXISTS feature_settings_embed_allowed_origins_parent_id_idx
      ON feature_settings_embed_allowed_origins (_parent_id);

    CREATE TABLE IF NOT EXISTS feature_settings_tax_regions (
      _order integer NOT NULL,
      _parent_id integer NOT NULL REFERENCES feature_settings(id) ON DELETE CASCADE,
      id varchar NOT NULL,
      code varchar NOT NULL
    );
    CREATE INDEX IF NOT EXISTS feature_settings_tax_regions_order_idx
      ON feature_settings_tax_regions (_order);
    CREATE INDEX IF NOT EXISTS feature_settings_tax_regions_parent_id_idx
      ON feature_settings_tax_regions (_parent_id);
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP TABLE IF EXISTS reviews CASCADE;
    DROP TABLE IF EXISTS payment_links CASCADE;
    DROP TABLE IF EXISTS wallet_passes CASCADE;
    DROP TABLE IF EXISTS referral_redemptions CASCADE;
    DROP TABLE IF EXISTS referral_codes CASCADE;
    DROP TABLE IF EXISTS gift_card_transactions CASCADE;
    DROP TABLE IF EXISTS gift_cards CASCADE;
    DROP TABLE IF EXISTS consent_retention_exemptions CASCADE;
    DROP TABLE IF EXISTS consent_retention_exemption CASCADE;
    DROP TYPE IF EXISTS enum_consent_retention_exemptions_reason;
    DROP TABLE IF EXISTS booking_consent_snapshots CASCADE;
    DROP TABLE IF EXISTS feature_settings CASCADE;
    ALTER TABLE payload_locked_documents_rels
      DROP COLUMN IF EXISTS booking_consent_snapshots_id,
      DROP COLUMN IF EXISTS consent_retention_exemptions_id,
      DROP COLUMN IF EXISTS gift_cards_id,
      DROP COLUMN IF EXISTS gift_card_transactions_id,
      DROP COLUMN IF EXISTS referral_codes_id,
      DROP COLUMN IF EXISTS referral_redemptions_id,
      DROP COLUMN IF EXISTS wallet_passes_id,
      DROP COLUMN IF EXISTS payment_links_id,
      DROP COLUMN IF EXISTS reviews_id;
    -- Additive columns from MIG-02 (task_slug enum labels cannot be removed
    -- in Postgres, so the five 018 labels intentionally remain).
    ALTER TABLE _products_v
      DROP COLUMN IF EXISTS version_rebook_interval_days,
      DROP COLUMN IF EXISTS version_intake_form_schema,
      DROP COLUMN IF EXISTS version_reviews_enabled;
    ALTER TABLE products
      DROP COLUMN IF EXISTS rebook_interval_days,
      DROP COLUMN IF EXISTS intake_form_schema,
      DROP COLUMN IF EXISTS reviews_enabled;
    ALTER TABLE users DROP COLUMN IF EXISTS messaging_consent;
    ALTER TABLE credit_ledger DROP COLUMN IF EXISTS grant_type;
    ALTER TABLE slot_reservations
      DROP COLUMN IF EXISTS consent_snapshot_id,
      DROP COLUMN IF EXISTS intake_responses,
      DROP COLUMN IF EXISTS rebook_prompt_sent_at,
      DROP COLUMN IF EXISTS visit_closed_at,
      DROP COLUMN IF EXISTS review_request_sent_at;
    DROP INDEX IF EXISTS idx_sr_visit_closed_at;
    DROP TYPE IF EXISTS enum_credit_ledger_grant_type;
    DROP TYPE IF EXISTS enum_users_messaging_consent;
  `)
}
