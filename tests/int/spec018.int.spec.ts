import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { validateEmbedAllowedOrigins, validateTaxRegions } from '@/globals/FeatureSettings'
import { isWithinQuietHours } from '@/jobs/rebookSweep'
import { renderCancellationPolicyText } from '@/lib/booking/consentSnapshot'
import { sanitizeIntakeResponses, validateIntakeFormSchema } from '@/lib/booking/intakeValidation'
import {
  addChannelConsent,
  allowsChannel,
  createUnsubscribeToken,
  removeChannelConsent,
  verifyUnsubscribeToken,
} from '@/lib/consent/messaging'
import { canTransitionGiftCard } from '@/lib/giftCards/service'
import { resolveStripeTaxPolicy } from '@/lib/payments/stripeGateway'
import { redactLogPayload } from '@/lib/security/logRedact'
import {
  generateOpaque128BitCode,
  hashEmail,
  hashIp,
  hashSaltedToken,
  verifySaltedToken,
} from '@/lib/security/piiHash'
import { signTelegramInitData, verifyTelegramInitData } from '@/lib/telegram/miniApp'
import { buildMinimalPassPayload, buildPkpassZipBuffer } from '@/lib/walletPasses/apple'
import { buildGoogleWalletSaveUrl } from '@/lib/walletPasses/google'

describe('Spec 018 security & domain invariants', () => {
  it('salted PII hashing differs from unsalted SHA-256 and normalizes email', () => {
    const unsalted = crypto.createHash('sha256').update('alice@example.com').digest('hex')
    const h1 = hashEmail('  Alice@Example.COM ')
    const h2 = hashEmail('alice@example.com')
    expect(h1).toBe(h2)
    expect(h1).not.toBe(unsalted)
    expect(hashIp('203.0.113.10')).toHaveLength(64)

    const token = generateOpaque128BitCode('WP-')
    const stored = hashSaltedToken(token)
    expect(verifySaltedToken(token, stored)).toBe(true)
    expect(verifySaltedToken('WP-wrong', stored)).toBe(false)
  })

  it('redacts raw PII, emails, IPs, and gift card codes from log payloads', () => {
    const safe = redactLogPayload({
      email: 'user@example.com',
      ip: '198.51.100.42',
      message: 'Failed for bob@corp.test with code GC-ABC1234567890123 and IP 10.0.0.5',
      nested: { authorization: 'Bearer secret-token-value' },
    }) as Record<string, unknown>
    const serialized = JSON.stringify(safe)
    expect(serialized).not.toContain('user@example.com')
    expect(serialized).not.toContain('bob@corp.test')
    expect(serialized).not.toContain('198.51.100.42')
    expect(serialized).not.toContain('secret-token-value')
  })

  it('validates FeatureSettings embed origins strictly (https only, no wildcards, max 20)', () => {
    expect(validateEmbedAllowedOrigins(['https://studio.example.com'])).toBe(true)
    expect(validateEmbedAllowedOrigins(['http://insecure.example.com'])).toBeTypeOf('string')
    expect(validateEmbedAllowedOrigins(['https://*.example.com'])).toBeTypeOf('string')
    expect(validateEmbedAllowedOrigins(['https://studio.example.com/path'])).toBeTypeOf('string')
    const twentyOne = Array.from({ length: 21 }, (_, i) => `https://site${i}.example.com`)
    expect(validateEmbedAllowedOrigins(twentyOne)).toBeTypeOf('string')
  })

  it('excludes RU and EDT from Stripe Tax regions and shows tax-inclusive notice', () => {
    expect(validateTaxRegions(['DE', 'FR'])).toBe(true)
    expect(validateTaxRegions(['RU'])).toBeTypeOf('string')
    expect(validateTaxRegions(['EDT'])).toBeTypeOf('string')

    expect(resolveStripeTaxPolicy('RU', ['DE'])).toMatchObject({
      automaticTaxEnabled: false,
      excluded: true,
    })
    expect(resolveStripeTaxPolicy('DE', ['DE'])).toMatchObject({
      automaticTaxEnabled: true,
      excluded: false,
      taxInclusiveNotice: null,
    })
    expect(resolveStripeTaxPolicy('PL', ['DE'])).toMatchObject({
      automaticTaxEnabled: false,
      excluded: false,
    })
    expect(resolveStripeTaxPolicy('PL', ['DE']).taxInclusiveNotice).toBeTruthy()
  })

  it('enforces intake form schema max 20 fields and whitelisted types', () => {
    expect(
      validateIntakeFormSchema([
        { id: 'allergies', label: 'Allergies', type: 'text', required: true },
        { id: 'pref', label: 'Preference', type: 'select', options: ['Mild', 'Strong'] },
      ]),
    ).toBe(true)
    expect(
      validateIntakeFormSchema([{ id: 'doc', label: 'Upload', type: 'file' }]),
    ).toBeTypeOf('string')
    const tooMany = Array.from({ length: 21 }, (_, i) => ({
      id: `f${i}`,
      label: `Field ${i}`,
      type: 'text',
    }))
    expect(validateIntakeFormSchema(tooMany)).toBeTypeOf('string')

    const sanitized = sanitizeIntakeResponses(
      [{ id: 'allergies', label: 'Allergies', type: 'text', required: true }],
      { allergies: '  None  ', extraInjected: 'ignored' },
    )
    expect(sanitized).toEqual({ ok: true, data: { allergies: 'None' } })
  })

  it('enforces gift card FSM transitions', () => {
    expect(canTransitionGiftCard('ISSUED', 'ACTIVE')).toBe(true)
    expect(canTransitionGiftCard('ACTIVE', 'REDEEMED')).toBe(true)
    expect(canTransitionGiftCard('REDEEMED', 'ACTIVE')).toBe(true)
    expect(canTransitionGiftCard('EXPIRED', 'ACTIVE')).toBe(false)
    expect(canTransitionGiftCard('CLAWBACK', 'ACTIVE')).toBe(false)
  })

  it('verifies Telegram Mini App initData HMAC-SHA-256 and rejects tampered or stale auth_date', () => {
    const botToken = '123456:ABC-DEF-test-token'
    const nowSec = 1_750_000_000
    const valid = signTelegramInitData(
      {
        auth_date: String(nowSec - 60),
        query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
        user: JSON.stringify({ id: 999001, username: 'alice' }),
      },
      botToken,
    )
    expect(verifyTelegramInitData(valid, botToken, nowSec)).toMatchObject({
      ok: true,
      userId: 999001,
      username: 'alice',
    })

    const tampered = valid.replace('alice', 'mallory')
    expect(verifyTelegramInitData(tampered, botToken, nowSec)).toMatchObject({
      ok: false,
      reason: 'BAD_SIGNATURE',
    })

    const expired = signTelegramInitData(
      { auth_date: String(nowSec - 25 * 3600) },
      botToken,
    )
    expect(verifyTelegramInitData(expired, botToken, nowSec)).toMatchObject({
      ok: false,
      reason: 'AUTH_EXPIRED',
    })
  })

  it('handles messaging consent transitions and signed unsubscribe tokens', () => {
    expect(allowsChannel('none', 'email')).toBe(false)
    const c1 = addChannelConsent('none', 'email')
    expect(c1).toBe('email')
    const c2 = addChannelConsent(c1, 'telegram')
    expect(c2).toBe('both')
    expect(removeChannelConsent(c2, 'email')).toBe('telegram')
    expect(removeChannelConsent(c2, 'all')).toBe('none')

    const token = createUnsubscribeToken('Client@Example.com')
    expect(verifyUnsubscribeToken(token)).toBe('client@example.com')
    expect(verifyUnsubscribeToken(`${token}tampered`)).toBeNull()
  })

  it('produces deterministic SHA-256 hash for rendered cancellation policy snapshots', () => {
    const a = renderCancellationPolicyText({ cancellationCutoffHours: 4, locale: 'en' })
    const b = renderCancellationPolicyText({ cancellationCutoffHours: 4, locale: 'en' })
    expect(a.policyHash).toBe(b.policyHash)
    expect(a.policyHash).toHaveLength(64)
  })

  it('builds minimal-PII Apple .pkpass ZIP and Google Wallet Save URL', () => {
    const data = {
      serialNumber: 'AP-42-deadbeef',
      serviceTitle: 'Deep Tissue Massage',
      startTimeIso: '2026-12-20T10:00:00.000Z',
      endTimeIso: '2026-12-20T11:00:00.000Z',
      resourceName: 'Elena',
      organizationName: 'Studio',
      status: 'BOOKED',
    }
    const payload = JSON.stringify(buildMinimalPassPayload(data))
    expect(payload).toContain('Deep Tissue Massage')
    expect(payload).not.toContain('@')
    expect(payload).not.toContain('phone')

    const pkpass = buildPkpassZipBuffer(data)
    // PKZIP magic header: 0x50 0x4b 0x03 0x04
    expect(pkpass[0]).toBe(0x50)
    expect(pkpass[1]).toBe(0x4b)
    expect(pkpass.toString('utf8')).toContain('manifest.json')

    const google = buildGoogleWalletSaveUrl(data)
    expect(google.saveUrl).toMatch(/^https:\/\/pay\.google\.com\/gp\/v\/save\//)
  })

  it('evaluates overnight quiet hours accurately', () => {
    // 23:30 UTC is inside 22..9 quiet hours; 12:00 UTC is outside
    expect(isWithinQuietHours(new Date('2026-12-09T23:30:00Z'), 'UTC', 22, 9)).toBe(true)
    expect(isWithinQuietHours(new Date('2026-12-09T12:00:00Z'), 'UTC', 22, 9)).toBe(false)
  })
})
