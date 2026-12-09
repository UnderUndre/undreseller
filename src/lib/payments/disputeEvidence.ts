import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { POLICY_VERSION } from '@/lib/booking/consentSnapshot'
import { emitTelemetryEvent } from '@/lib/ops/telemetry'
import { hashEmail, hashIp } from '@/lib/security/piiHash'

export const RETENTION_DAYS = 370

type SqlExecutor = {
  execute: (query: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }>
}

/**
 * Stages salted ipHash + emailHash at booking creation time (where customer
 * client IP is available). Kept until paidAt + 370d (finalized on payment
 * success) or cleaned up by disputeEvidencePurge if never paid.
 */
export async function stageDisputeEvidence(
  trx: SqlExecutor,
  input: {
    reservationId: number
    customerEmail?: string | null
    clientIp?: string | null
    policyVersion?: string
    reason?: 'visa_ce3_0' | 'legal'
    now?: Date
  },
): Promise<void> {
  const emailHash = input.customerEmail ? hashEmail(input.customerEmail) : null
  const ipHash = input.clientIp ? hashIp(input.clientIp) : null
  const now = input.now ?? new Date()
  const retainedUntil = new Date(now.getTime() + RETENTION_DAYS * 86_400_000).toISOString()
  const reason = input.reason ?? 'visa_ce3_0'
  const policyVersion = input.policyVersion ?? POLICY_VERSION

  await trx.execute(sql`
    INSERT INTO consent_retention_exemptions (
      reservation_id, ip_hash, email_hash, retained_until_ts,
      reason, policy_version, created_at, updated_at
    )
    VALUES (
      ${input.reservationId}, ${ipHash}, ${emailHash}, ${retainedUntil}::timestamptz,
      ${reason}, ${policyVersion}, now(), now()
    )
    ON CONFLICT (reservation_id) DO UPDATE
      SET ip_hash = COALESCE(consent_retention_exemptions.ip_hash, EXCLUDED.ip_hash),
          email_hash = COALESCE(consent_retention_exemptions.email_hash, EXCLUDED.email_hash),
          updated_at = now()
  `)
}

/**
 * Finalizes the dispute evidence retention row inside the payment success
 * webhook transaction: records Stripe Customer ID, fallback emailHash if
 * missing, and sets retained_until_ts = paidAt + 370 days.
 */
export async function finalizeDisputeEvidenceOnPayment(
  trx: SqlExecutor,
  input: {
    reservationId: number
    stripeCustomerId?: string | null
    customerEmail?: string | null
    paidAt?: Date
    policyVersion?: string
  },
): Promise<void> {
  const paidAt = input.paidAt ?? new Date()
  const retainedUntil = new Date(paidAt.getTime() + RETENTION_DAYS * 86_400_000).toISOString()
  const emailHash = input.customerEmail ? hashEmail(input.customerEmail) : null
  const policyVersion = input.policyVersion ?? POLICY_VERSION

  await trx.execute(sql`
    INSERT INTO consent_retention_exemptions (
      reservation_id, stripe_customer_id, email_hash, retained_until_ts,
      reason, policy_version, created_at, updated_at
    )
    VALUES (
      ${input.reservationId}, ${input.stripeCustomerId ?? null}, ${emailHash},
      ${retainedUntil}::timestamptz, 'visa_ce3_0', ${policyVersion}, now(), now()
    )
    ON CONFLICT (reservation_id) DO UPDATE
      SET stripe_customer_id = COALESCE(EXCLUDED.stripe_customer_id, consent_retention_exemptions.stripe_customer_id),
          email_hash = COALESCE(consent_retention_exemptions.email_hash, EXCLUDED.email_hash),
          retained_until_ts = GREATEST(consent_retention_exemptions.retained_until_ts, EXCLUDED.retained_until_ts),
          updated_at = now()
  `)
}

export async function markDisputeState(
  payload: Payload,
  input: { reservationId: number; state: 'opened' | 'closed'; at?: Date },
): Promise<void> {
  const db: any = payload.db
  const ts = (input.at ?? new Date()).toISOString()
  if (input.state === 'opened') {
    await db.execute({
      drizzle: db.drizzle,
      sql: sql`
        UPDATE consent_retention_exemptions
        SET dispute_opened_at = COALESCE(dispute_opened_at, ${ts}::timestamptz),
            dispute_closed_at = NULL,
            updated_at = now()
        WHERE reservation_id = ${input.reservationId}
      `,
    })
  } else {
    const extendedUntil = new Date((input.at ?? new Date()).getTime() + RETENTION_DAYS * 86_400_000).toISOString()
    await db.execute({
      drizzle: db.drizzle,
      sql: sql`
        UPDATE consent_retention_exemptions
        SET dispute_closed_at = ${ts}::timestamptz,
            retained_until_ts = GREATEST(retained_until_ts, ${extendedUntil}::timestamptz),
            updated_at = now()
        WHERE reservation_id = ${input.reservationId}
      `,
    })
  }
  emitTelemetryEvent(payload, `dispute_evidence.${input.state}`, {
    reservationId: input.reservationId,
  })
}

export interface DisputeEvidenceRecord {
  id: number
  reservationId: number
  stripeCustomerId: string | null
  ipHash: string | null
  emailHash: string | null
  retainedUntilTs: string
  reason: string
  policyVersion: string
  disputeOpenedAt: string | null
  disputeClosedAt: string | null
  purgedAt: string | null
  consentSnapshot: {
    policyVersion: string
    policyHash: string
    policyText: string
    policyUrl: string
    acceptedAt: string
    channel: string
    locale: string
  } | null
}

/**
 * OWNER-only audited read of dispute evidence + consent snapshot for a reservation.
 * Always inserts an AuditEvents record (who, when, reservation, reason).
 */
export async function readDisputeEvidenceAudited(
  payload: Payload,
  input: { reservationId: number; actorId: string; reason: string },
): Promise<DisputeEvidenceRecord | null> {
  const db: any = payload.db
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT e.id, e.reservation_id, e.stripe_customer_id, e.ip_hash, e.email_hash,
             e.retained_until_ts, e.reason, e.policy_version,
             e.dispute_opened_at, e.dispute_closed_at, e.purged_at,
             s.policy_version AS snap_policy_version, s.policy_hash AS snap_policy_hash,
             s.policy_text AS snap_policy_text, s.policy_url AS snap_policy_url,
             s.accepted_at AS snap_accepted_at, s.channel AS snap_channel, s.locale AS snap_locale
      FROM consent_retention_exemptions e
      LEFT JOIN booking_consent_snapshots s ON s.reservation_id = e.reservation_id
      WHERE e.reservation_id = ${input.reservationId}
      LIMIT 1
    `,
  })

  await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
      VALUES (
        'dispute_evidence.read',
        ${input.actorId},
        'BOOKING',
        ${String(input.reservationId)},
        ${JSON.stringify({ reason: input.reason, found: (res.rows?.length ?? 0) > 0 })}::jsonb,
        now(),
        now()
      )
    `,
  })

  const row = res.rows?.[0] as Record<string, unknown> | undefined
  if (!row) return null

  emitTelemetryEvent(payload, 'dispute_evidence.read', {
    reservationId: input.reservationId,
  })

  return {
    id: Number(row.id),
    reservationId: Number(row.reservation_id),
    stripeCustomerId: (row.stripe_customer_id as string | null) ?? null,
    ipHash: (row.ip_hash as string | null) ?? null,
    emailHash: (row.email_hash as string | null) ?? null,
    retainedUntilTs: String(row.retained_until_ts),
    reason: String(row.reason),
    policyVersion: String(row.policy_version),
    disputeOpenedAt: row.dispute_opened_at ? String(row.dispute_opened_at) : null,
    disputeClosedAt: row.dispute_closed_at ? String(row.dispute_closed_at) : null,
    purgedAt: row.purged_at ? String(row.purged_at) : null,
    consentSnapshot: row.snap_policy_hash
      ? {
          policyVersion: String(row.snap_policy_version),
          policyHash: String(row.snap_policy_hash),
          policyText: String(row.snap_policy_text),
          policyUrl: String(row.snap_policy_url),
          acceptedAt: String(row.snap_accepted_at),
          channel: String(row.snap_channel),
          locale: String(row.snap_locale),
        }
      : null,
  }
}
