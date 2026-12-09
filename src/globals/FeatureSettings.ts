import type { GlobalConfig, Payload } from 'payload'

import { adminOnly } from '@/access/adminOnly'
import { EXCLUDED_TAX_REGIONS } from '@/lib/payments/stripeGateway'

export const EMBED_MAX_ORIGINS = 20

/**
 * Validates `embedAllowedOrigins` (spec 018 FR-018-11):
 * - Array of exact https:// origins only (no http:, no wildcards, no paths)
 * - Max 20 origins
 */
export function validateEmbedAllowedOrigins(value: unknown): true | string {
  if (value === null || value === undefined) return true
  if (!Array.isArray(value)) return 'embedAllowedOrigins must be an array'
  if (value.length > EMBED_MAX_ORIGINS) {
    return `embedAllowedOrigins cannot exceed ${EMBED_MAX_ORIGINS} entries`
  }

  for (let i = 0; i < value.length; i++) {
    const raw =
      typeof value[i] === 'string'
        ? (value[i] as string)
        : typeof (value[i] as { origin?: unknown })?.origin === 'string'
          ? ((value[i] as { origin: string }).origin)
          : ''
    const trimmed = raw.trim()
    if (!trimmed) return `Origin #${i + 1} must not be empty`
    if (trimmed.includes('*')) return `Wildcards are forbidden in embedAllowedOrigins ("${trimmed}")`
    let parsed: URL
    try {
      parsed = new URL(trimmed)
    } catch {
      return `Invalid origin URL "${trimmed}"`
    }
    if (parsed.protocol !== 'https:') {
      return `Only https:// origins are allowed ("${trimmed}")`
    }
    if (parsed.origin !== trimmed) {
      return `Origin must not include path, query, or hash ("${trimmed}")`
    }
  }
  return true
}

export function validateTaxRegions(value: unknown): true | string {
  if (value === null || value === undefined) return true
  if (!Array.isArray(value)) return 'taxRegions must be an array'
  for (const entry of value) {
    const code = (
      typeof entry === 'string'
        ? entry
        : typeof (entry as { code?: unknown })?.code === 'string'
          ? (entry as { code: string }).code
          : ''
    )
      .trim()
      .toUpperCase()
    if (!/^[A-Z]{2,3}$/.test(code)) {
      return `Invalid ISO region code "${code}"`
    }
    if (EXCLUDED_TAX_REGIONS.has(code)) {
      return `Region "${code}" is excluded from Stripe Tax`
    }
  }
  return true
}

export interface FeatureSettingsData {
  giftCardPurchaseEnabled: boolean
  giftCardJurisdictionCheckAt: string | null
  giftCardValidityDays: number
  referralRewardKind: 'visit' | 'money'
  referralVisitCredits: number
  referralMoneyMinor: number
  referralExpiryDays: number | null
  referralPerUserCap: number
  referralMonthlyCapMinor: number | null
  referralVisitCapCount: number
  paymentLinkMaxMinor: number
  embedAllowedOrigins: string[]
  taxRegions: string[]
  quietHoursStart: number
  quietHoursEnd: number
}

export const DEFAULT_FEATURE_SETTINGS: FeatureSettingsData = {
  giftCardPurchaseEnabled: false,
  giftCardJurisdictionCheckAt: null,
  giftCardValidityDays: 1825,
  referralRewardKind: 'visit',
  referralVisitCredits: 1,
  referralMoneyMinor: 0,
  referralExpiryDays: null,
  referralPerUserCap: 50,
  referralMonthlyCapMinor: null,
  referralVisitCapCount: 100,
  paymentLinkMaxMinor: 50000,
  embedAllowedOrigins: [],
  taxRegions: [],
  quietHoursStart: 22,
  quietHoursEnd: 9,
}

export async function getFeatureSettings(payload: Payload): Promise<FeatureSettingsData> {
  try {
    const raw = (await payload.findGlobal({
      slug: 'feature-settings',
      depth: 0,
      overrideAccess: true,
    })) as unknown as Record<string, unknown> | null

    if (!raw) return { ...DEFAULT_FEATURE_SETTINGS }

    const origins = Array.isArray(raw.embedAllowedOrigins)
      ? raw.embedAllowedOrigins
          .map((item) =>
            typeof item === 'string'
              ? item.trim()
              : typeof (item as { origin?: unknown })?.origin === 'string'
                ? (item as { origin: string }).origin.trim()
                : '',
          )
          .filter(Boolean)
      : []

    const taxRegions = Array.isArray(raw.taxRegions)
      ? raw.taxRegions
          .map((item) =>
            typeof item === 'string'
              ? item.trim().toUpperCase()
              : typeof (item as { code?: unknown })?.code === 'string'
                ? (item as { code: string }).code.trim().toUpperCase()
                : '',
          )
          .filter((c) => Boolean(c) && !EXCLUDED_TAX_REGIONS.has(c))
      : []

    return {
      giftCardPurchaseEnabled: raw.giftCardPurchaseEnabled === true,
      giftCardJurisdictionCheckAt:
        typeof raw.giftCardJurisdictionCheckAt === 'string'
          ? raw.giftCardJurisdictionCheckAt
          : null,
      giftCardValidityDays:
        typeof raw.giftCardValidityDays === 'number' && raw.giftCardValidityDays > 0
          ? raw.giftCardValidityDays
          : DEFAULT_FEATURE_SETTINGS.giftCardValidityDays,
      referralRewardKind: raw.referralRewardKind === 'money' ? 'money' : 'visit',
      referralVisitCredits:
        typeof raw.referralVisitCredits === 'number' && raw.referralVisitCredits > 0
          ? Math.floor(raw.referralVisitCredits)
          : DEFAULT_FEATURE_SETTINGS.referralVisitCredits,
      referralMoneyMinor:
        typeof raw.referralMoneyMinor === 'number' && raw.referralMoneyMinor >= 0
          ? Math.floor(raw.referralMoneyMinor)
          : DEFAULT_FEATURE_SETTINGS.referralMoneyMinor,
      referralExpiryDays:
        typeof raw.referralExpiryDays === 'number' && raw.referralExpiryDays > 0
          ? Math.floor(raw.referralExpiryDays)
          : null,
      referralPerUserCap:
        typeof raw.referralPerUserCap === 'number' && raw.referralPerUserCap >= 0
          ? Math.floor(raw.referralPerUserCap)
          : DEFAULT_FEATURE_SETTINGS.referralPerUserCap,
      referralMonthlyCapMinor:
        typeof raw.referralMonthlyCapMinor === 'number' && raw.referralMonthlyCapMinor >= 0
          ? Math.floor(raw.referralMonthlyCapMinor)
          : null,
      referralVisitCapCount:
        typeof raw.referralVisitCapCount === 'number' && raw.referralVisitCapCount >= 0
          ? Math.floor(raw.referralVisitCapCount)
          : DEFAULT_FEATURE_SETTINGS.referralVisitCapCount,
      paymentLinkMaxMinor:
        typeof raw.paymentLinkMaxMinor === 'number' && raw.paymentLinkMaxMinor > 0
          ? Math.floor(raw.paymentLinkMaxMinor)
          : DEFAULT_FEATURE_SETTINGS.paymentLinkMaxMinor,
      embedAllowedOrigins: origins,
      taxRegions,
      quietHoursStart:
        typeof raw.quietHoursStart === 'number'
          ? raw.quietHoursStart
          : DEFAULT_FEATURE_SETTINGS.quietHoursStart,
      quietHoursEnd:
        typeof raw.quietHoursEnd === 'number'
          ? raw.quietHoursEnd
          : DEFAULT_FEATURE_SETTINGS.quietHoursEnd,
    }
  } catch {
    return { ...DEFAULT_FEATURE_SETTINGS }
  }
}

export const FeatureSettings: GlobalConfig = {
  slug: 'feature-settings',
  label: 'Feature Settings (018)',
  access: {
    read: adminOnly,
    update: adminOnly,
  },
  admin: {
    group: 'Settings',
  },
  fields: [
    {
      name: 'giftCardPurchaseEnabled',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        description:
          'Feature-flagged OFF by default. Purchase stays blocked until giftCardJurisdictionCheckAt is recorded.',
      },
    },
    {
      name: 'giftCardJurisdictionCheckAt',
      type: 'date',
      admin: {
        description:
          'Date OWNER verified stored-value/e-money compliance for the merchant jurisdiction (FR-018-07).',
      },
    },
    {
      name: 'giftCardValidityDays',
      type: 'number',
      defaultValue: 1825,
      min: 30,
      max: 36500,
    },
    {
      name: 'referralRewardKind',
      type: 'select',
      defaultValue: 'visit',
      options: ['visit', 'money'],
    },
    {
      name: 'referralVisitCredits',
      type: 'number',
      defaultValue: 1,
      min: 1,
      max: 100,
    },
    {
      name: 'referralMoneyMinor',
      type: 'number',
      defaultValue: 0,
      min: 0,
    },
    {
      name: 'referralExpiryDays',
      type: 'number',
      min: 1,
      max: 3650,
    },
    {
      name: 'referralPerUserCap',
      type: 'number',
      defaultValue: 50,
      min: 0,
      max: 10000,
    },
    {
      name: 'referralMonthlyCapMinor',
      type: 'number',
      min: 0,
    },
    {
      name: 'referralVisitCapCount',
      type: 'number',
      defaultValue: 100,
      min: 0,
    },
    {
      name: 'paymentLinkMaxMinor',
      type: 'number',
      defaultValue: 50000,
      min: 100,
      admin: { description: 'Max amount in minor units for staff payment links (FR-018-10)' },
    },
    {
      name: 'embedAllowedOrigins',
      type: 'array',
      maxRows: EMBED_MAX_ORIGINS,
      validate: validateEmbedAllowedOrigins,
      fields: [
        {
          name: 'origin',
          type: 'text',
          required: true,
        },
      ],
      admin: { description: 'Allowed https:// origins for /book/* CSP frame-ancestors (max 20, no wildcards)' },
    },
    {
      name: 'taxRegions',
      type: 'array',
      validate: validateTaxRegions,
      fields: [
        {
          name: 'code',
          type: 'text',
          required: true,
        },
      ],
      admin: { description: 'ISO region codes registered for Stripe Tax (RU/EDT excluded)' },
    },
    {
      name: 'quietHoursStart',
      type: 'number',
      defaultValue: 22,
      min: 0,
      max: 23,
    },
    {
      name: 'quietHoursEnd',
      type: 'number',
      defaultValue: 9,
      min: 0,
      max: 23,
    },
  ],
}
