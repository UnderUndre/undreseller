import { createHash } from 'node:crypto'
import { sql } from '@payloadcms/db-postgres'

export type BookingChannel = 'web' | 'telegram' | 'embed'

export const POLICY_VERSION = '2026-12-09.v1'

export interface RenderPolicyInput {
  cancellationCutoffHours: number
  locale?: string
  paymentMode?: string
}

export function renderCancellationPolicyText(input: RenderPolicyInput): {
  policyVersion: string
  policyText: string
  policyHash: string
  policyUrl: string
  locale: string
} {
  const cutoff = Number.isFinite(input.cancellationCutoffHours)
    ? Math.max(0, Math.round(input.cancellationCutoffHours))
    : 3
  const locale = input.locale === 'en' ? 'en' : 'ru'
  const policyUrl = `/${locale}/accessibility#cancellation-policy`

  const policyText =
    locale === 'en'
      ? `Cancellation policy (${POLICY_VERSION}): Free cancellation or rescheduling is available up to ${cutoff} hour(s) before the appointment start time. Late cancellations may require staff review for refunds. Pseudonymous payment dispute evidence is retained for 370 days under legitimate interest.`
      : `Политика отмены (${POLICY_VERSION}): Бесплатная отмена или перенос возможны не позднее чем за ${cutoff} ч. до начала визита. При более поздней отмене возврат рассматривается оператором. Псевдонимизированные данные для защиты от платёжных споров хранятся 370 дней на основании законного интереса.`

  const policyHash = createHash('sha256').update(policyText, 'utf8').digest('hex')

  return {
    policyVersion: POLICY_VERSION,
    policyText,
    policyHash,
    policyUrl,
    locale,
  }
}

export interface WriteConsentSnapshotInput {
  reservationId: number
  cancellationCutoffHours: number
  channel?: BookingChannel
  locale?: string
  paymentMode?: string
  acceptedAt?: Date
}

/**
 * Inserts the immutable BookingConsentSnapshots row inside the caller's
 * reservation transaction and links `slot_reservations.consent_snapshot_id`.
 */
export async function writeBookingConsentSnapshot(
  trx: { execute: (query: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> },
  input: WriteConsentSnapshotInput,
): Promise<{ snapshotId: number; policyVersion: string; policyHash: string }> {
  const rendered = renderCancellationPolicyText({
    cancellationCutoffHours: input.cancellationCutoffHours,
    locale: input.locale,
    paymentMode: input.paymentMode,
  })
  const channel: BookingChannel =
    input.channel === 'telegram' || input.channel === 'embed' ? input.channel : 'web'
  const acceptedAt = (input.acceptedAt ?? new Date()).toISOString()

  const inserted = await trx.execute(sql`
    INSERT INTO booking_consent_snapshots (
      reservation_id, policy_version, policy_hash, policy_text, policy_url,
      accepted_at, channel, locale, created_at, updated_at
    )
    VALUES (
      ${input.reservationId}, ${rendered.policyVersion}, ${rendered.policyHash},
      ${rendered.policyText}, ${rendered.policyUrl}, ${acceptedAt}::timestamptz,
      ${channel}, ${rendered.locale}, now(), now()
    )
    ON CONFLICT (reservation_id) DO UPDATE
      SET updated_at = booking_consent_snapshots.updated_at
    RETURNING id
  `)

  const snapshotId = Number((inserted.rows?.[0] as { id?: number } | undefined)?.id ?? 0)
  if (snapshotId > 0) {
    await trx.execute(sql`
      UPDATE slot_reservations
      SET consent_snapshot_id = ${snapshotId}
      WHERE id = ${input.reservationId}
    `)
  }

  return {
    snapshotId,
    policyVersion: rendered.policyVersion,
    policyHash: rendered.policyHash,
  }
}
