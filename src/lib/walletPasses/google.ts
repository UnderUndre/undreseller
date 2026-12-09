import crypto from 'node:crypto'

import type { MinimalPassData } from './apple'

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
}

/**
 * Builds a minimal-PII Google Wallet GenericObject + Save URL (spec 018 FR-018-09).
 * Signs an RS256 JWT when GOOGLE_WALLET_SERVICE_ACCOUNT_JSON is configured;
 * otherwise returns an HS256 preview JWT so local/dev flows still verify cleanly.
 */
export function buildGoogleWalletSaveUrl(data: MinimalPassData): {
  saveUrl: string
  objectPayload: Record<string, unknown>
  signedWithServiceAccount: boolean
} {
  const issuerId = process.env.GOOGLE_WALLET_ISSUER_ID || '0000000000000000000'
  const classId = `${issuerId}.booking_pass`
  const objectId = `${issuerId}.${data.serialNumber.replace(/[^A-Za-z0-9._-]/g, '_')}`

  const objectPayload = {
    id: objectId,
    classId,
    state: data.status === 'CANCELLED' ? 'EXPIRED' : 'ACTIVE',
    cardTitle: {
      defaultValue: { language: 'en-US', value: data.organizationName },
    },
    header: {
      defaultValue: { language: 'en-US', value: data.serviceTitle },
    },
    subheader: {
      defaultValue: { language: 'en-US', value: data.resourceName },
    },
    validTimeInterval: {
      start: { date: data.startTimeIso },
      end: { date: data.endTimeIso },
    },
  }

  let clientEmail = 'wallet-preview@undreseller.local'
  let privateKey: string | null = null
  const rawCreds = process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_JSON
  if (rawCreds) {
    try {
      const parsed = JSON.parse(rawCreds) as { client_email?: string; private_key?: string }
      if (parsed.client_email && parsed.private_key) {
        clientEmail = parsed.client_email
        privateKey = parsed.private_key
      }
    } catch {
      // Fallback to dev HMAC preview below
    }
  }

  const claims = {
    iss: clientEmail,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    payload: {
      genericObjects: [objectPayload],
    },
  }

  const header = { alg: privateKey ? 'RS256' : 'HS256', typ: 'JWT' }
  const signingInput = `${base64Url(JSON.stringify(header))}.${base64Url(JSON.stringify(claims))}`

  let sig: Buffer
  if (privateKey) {
    sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey)
  } else {
    sig = crypto
      .createHmac('sha256', process.env.PAYLOAD_SECRET || 'dev-google-wallet')
      .update(signingInput)
      .digest()
  }

  const jwt = `${signingInput}.${base64Url(sig)}`
  return {
    saveUrl: `https://pay.google.com/gp/v/save/${jwt}`,
    objectPayload,
    signedWithServiceAccount: Boolean(privateKey),
  }
}
