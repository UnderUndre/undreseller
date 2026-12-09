import { createHmac } from 'node:crypto'
import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { constantTimeEqual, normalizeEmail } from '@/lib/security/piiHash'

export type MessagingConsentValue = 'none' | 'email' | 'telegram' | 'both'
export type MessagingChannel = 'email' | 'telegram'

const VALID_VALUES = new Set<MessagingConsentValue>(['none', 'email', 'telegram', 'both'])

export function allowsChannel(
  consent: string | null | undefined,
  channel: MessagingChannel,
): boolean {
  if (!consent) return false
  if (consent === 'both') return true
  return consent === channel
}

export function addChannelConsent(
  current: string | null | undefined,
  channel: MessagingChannel,
): MessagingConsentValue {
  const cur: MessagingConsentValue = VALID_VALUES.has(current as MessagingConsentValue)
    ? (current as MessagingConsentValue)
    : 'none'
  if (cur === 'both' || cur === channel) return cur
  if (cur === 'none') return channel
  return 'both'
}

export function removeChannelConsent(
  current: string | null | undefined,
  channel: MessagingChannel | 'all',
): MessagingConsentValue {
  if (channel === 'all') return 'none'
  const cur: MessagingConsentValue = VALID_VALUES.has(current as MessagingConsentValue)
    ? (current as MessagingConsentValue)
    : 'none'
  if (cur === 'none') return 'none'
  if (cur === channel) return 'none'
  if (cur === 'both') return channel === 'email' ? 'telegram' : 'email'
  return cur
}

function unsubscribeSecret(): string {
  return (
    process.env.PAYLOAD_SECRET ||
    process.env.PII_HASH_SALT ||
    'undreseller-dev-unsubscribe-secret'
  )
}

export function createUnsubscribeToken(email: string): string {
  const normalized = normalizeEmail(email)
  const sig = createHmac('sha256', unsubscribeSecret())
    .update(`unsub:${normalized}`)
    .digest('hex')
  return Buffer.from(`${normalized}|${sig}`, 'utf8').toString('base64url')
}

export function verifyUnsubscribeToken(token: string): string | null {
  try {
    const decoded = Buffer.from(token, 'base64url').toString('utf8')
    const sep = decoded.lastIndexOf('|')
    if (sep <= 0) return null
    const email = decoded.slice(0, sep)
    const sig = decoded.slice(sep + 1)
    const expected = createHmac('sha256', unsubscribeSecret())
      .update(`unsub:${normalizeEmail(email)}`)
      .digest('hex')
    if (!constantTimeEqual(sig, expected)) return null
    return normalizeEmail(email)
  } catch {
    return null
  }
}

export async function updateUserMessagingConsentByEmail(
  payload: Payload,
  email: string,
  action: { type: 'opt_in'; channel: MessagingChannel } | { type: 'opt_out'; channel: MessagingChannel | 'all' },
): Promise<{ updated: boolean; consent: MessagingConsentValue }> {
  const db: any = payload.db
  const normalized = normalizeEmail(email)
  const existing = await db.execute({
    drizzle: db.drizzle,
    sql: sql`SELECT id, messaging_consent FROM users WHERE LOWER(email) = ${normalized} LIMIT 1`,
  })
  const row = existing.rows?.[0] as { id: number; messaging_consent?: string | null } | undefined
  if (!row) return { updated: false, consent: 'none' }

  const next =
    action.type === 'opt_in'
      ? addChannelConsent(row.messaging_consent, action.channel)
      : removeChannelConsent(row.messaging_consent, action.channel)

  await db.execute({
    drizzle: db.drizzle,
    sql: sql`UPDATE users SET messaging_consent = ${next}, updated_at = now() WHERE id = ${row.id}`,
  })
  return { updated: true, consent: next }
}

export async function updateUserMessagingConsentByChatId(
  payload: Payload,
  chatId: string,
  action: 'subscribe' | 'stop',
): Promise<{ updated: boolean; consent: MessagingConsentValue }> {
  const db: any = payload.db
  const found = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT u.id, u.messaging_consent
      FROM tg_links tl
      JOIN orders o ON o.id = tl.order_id
      JOIN users u ON u.id = o.customer_id
      WHERE tl.chat_id = ${chatId}
      ORDER BY tl.id DESC
      LIMIT 1
    `,
  })
  const row = found.rows?.[0] as { id: number; messaging_consent?: string | null } | undefined
  if (!row) return { updated: false, consent: 'none' }

  const next =
    action === 'subscribe'
      ? addChannelConsent(row.messaging_consent, 'telegram')
      : removeChannelConsent(row.messaging_consent, 'telegram')

  await db.execute({
    drizzle: db.drizzle,
    sql: sql`UPDATE users SET messaging_consent = ${next}, updated_at = now() WHERE id = ${row.id}`,
  })
  return { updated: true, consent: next }
}
