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

    CREATE TABLE IF NOT EXISTS consent_retention_exemption (
      id serial PRIMARY KEY,
      reservation_id integer NOT NULL UNIQUE REFERENCES slot_reservations(id) ON DELETE CASCADE,
      stripe_charge_id varchar(128),
      stripe_customer_id varchar(128),
      ip_hash varchar(64),
      device_ua_hash varchar(64),
      consent_snapshot_id integer NOT NULL REFERENCES booking_consent_snapshots(id),
      retained_until timestamptz NOT NULL,
      dispute_status varchar(20) NOT NULL DEFAULT 'NONE',
      dispute_closed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_cre_retained_until ON consent_retention_exemption (retained_until);
  `)

  // MIG-02: SlotReservations + Users + CreditLedger + Products additive columns
  await db.execute(sql`
    ALTER TABLE slot_reservations
      ADD COLUMN IF NOT EXISTS consent_snapshot_id integer REFERENCES booking_consent_snapshots(id),
      ADD COLUMN IF NOT EXISTS intake_responses jsonb,
      ADD COLUMN IF NOT EXISTS rebook_prompt_sent_at timestamptz,
      ADD COLUMN IF NOT EXISTS visit_closed_at timestamptz,
      ADD COLUMN IF NOT EXISTS review_request_sent_at timestamptz;

    CREATE INDEX IF NOT EXISTS idx_sr_visit_closed_at ON slot_reservations (visit_closed_at);

    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS messaging_consent varchar(16) NOT NULL DEFAULT 'none';

    ALTER TABLE credit_ledger
      ADD COLUMN IF NOT EXISTS grant_type varchar(16) NOT NULL DEFAULT 'standard';

    ALTER TABLE products
      ADD COLUMN IF NOT EXISTS rebook_interval_days integer,
      ADD COLUMN IF NOT EXISTS intake_form_schema jsonb,
      ADD COLUMN IF NOT EXISTS reviews_enabled boolean NOT NULL DEFAULT false;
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
    DROP TABLE IF EXISTS consent_retention_exemption CASCADE;
    DROP TABLE IF EXISTS booking_consent_snapshots CASCADE;
    DROP TABLE IF EXISTS feature_settings CASCADE;
  `)
}
