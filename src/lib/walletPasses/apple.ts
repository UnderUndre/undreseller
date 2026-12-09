import crypto from 'node:crypto'

import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { emitTelemetryEvent } from '@/lib/ops/telemetry'
import { generateOpaque128BitCode, hashSaltedToken, verifySaltedToken } from '@/lib/security/piiHash'

export interface MinimalPassData {
  serialNumber: string
  serviceTitle: string
  startTimeIso: string
  endTimeIso: string
  resourceName: string
  organizationName: string
  status: string
}

/**
 * Strictly minimal pass payload (spec 018 FR-018-09 / NFR-018-06):
 * contains ONLY service title, date/time, resource name, and serialNumber.
 * NEVER includes customer email, phone, or intake notes.
 */
export function buildMinimalPassPayload(
  data: MinimalPassData,
  authToken?: string,
): Record<string, unknown> {
  const passTypeIdentifier = process.env.APPLE_PASS_TYPE_ID || 'pass.com.undreseller.booking'
  const teamIdentifier = process.env.APPLE_TEAM_ID || '0000000000'
  const webServiceURL = process.env.NEXT_PUBLIC_SERVER_URL
    ? `${process.env.NEXT_PUBLIC_SERVER_URL.replace(/\/$/, '')}/api/wallet`
    : undefined

  const base: Record<string, unknown> = {
    formatVersion: 1,
    passTypeIdentifier,
    serialNumber: data.serialNumber,
    teamIdentifier,
    organizationName: data.organizationName,
    description: data.serviceTitle,
    relevantDate: data.startTimeIso,
    eventTicket: {
      primaryFields: [
        {
          key: 'service',
          label: 'Service',
          value: data.serviceTitle,
        },
      ],
      secondaryFields: [
        {
          key: 'start',
          label: 'Starts',
          value: data.startTimeIso,
          dateStyle: 'PKDateStyleMedium',
          timeStyle: 'PKDateStyleShort',
        },
        {
          key: 'resource',
          label: 'Specialist',
          value: data.resourceName,
        },
      ],
      auxiliaryFields: [
        {
          key: 'status',
          label: 'Status',
          value: data.status,
        },
      ],
    },
  }

  if (webServiceURL && authToken) {
    base.webServiceURL = webServiceURL
    base.authenticationToken = authToken
  }
  return base
}

// CRC-32 table for minimal valid PKZIP writer (zero external dependencies).
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function buildStoreZip(entries: Array<{ name: string; content: Buffer }>): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8')
    const crc = crc32(entry.content)
    const size = entry.content.length

    const local = Buffer.alloc(30 + nameBuf.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4) // version needed
    local.writeUInt16LE(0, 6) // flags
    local.writeUInt16LE(0, 8) // STORE compression
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(size, 18)
    local.writeUInt32LE(size, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    nameBuf.copy(local, 30)

    localParts.push(local, entry.content)

    const central = Buffer.alloc(46 + nameBuf.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt16LE(0, 12)
    central.writeUInt16LE(0, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(size, 20)
    central.writeUInt32LE(size, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    nameBuf.copy(central, 46)
    centralParts.push(central)

    offset += local.length + size
  }

  const centralSize = centralParts.reduce((s, b) => s + b.length, 0)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralSize, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, ...centralParts, eocd])
}

/**
 * Generates an Apple `.pkpass` bundle (ZIP containing `pass.json`, `manifest.json`, and `signature`).
 * Uses APPLE_PASS_KEY_PEM if configured; falls back to HMAC dev signature when unconfigured.
 */
export function buildPkpassZipBuffer(
  data: MinimalPassData,
  authToken?: string,
): Buffer {
  const passJson = Buffer.from(JSON.stringify(buildMinimalPassPayload(data, authToken), null, 2), 'utf8')
  const passSha1 = crypto.createHash('sha1').update(passJson).digest('hex')
  const manifestJson = Buffer.from(JSON.stringify({ 'pass.json': passSha1 }, null, 2), 'utf8')

  let signature: Buffer
  const keyPem = process.env.APPLE_PASS_KEY_PEM
  if (keyPem) {
    try {
      signature = crypto.sign('sha256', manifestJson, keyPem)
    } catch {
      signature = crypto
        .createHmac('sha256', process.env.PAYLOAD_SECRET || 'dev-pkpass-secret')
        .update(manifestJson)
        .digest()
    }
  } else {
    signature = crypto
      .createHmac('sha256', process.env.PAYLOAD_SECRET || 'dev-pkpass-secret')
      .update(manifestJson)
      .digest()
  }

  return buildStoreZip([
    { name: 'pass.json', content: passJson },
    { name: 'manifest.json', content: manifestJson },
    { name: 'signature', content: signature },
  ])
}

export async function loadMinimalPassDataForReservation(
  payload: Payload,
  reservationId: number,
  serialNumber: string,
): Promise<MinimalPassData | null> {
  const db: any = payload.db
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT sr.id, sr.start_time, sr.end_time, sr.status, sr.item_id, sr.items_json,
             r.name AS resource_name
      FROM slot_reservations sr
      LEFT JOIN resources r ON r.id = sr.resource_id
      WHERE sr.id = ${reservationId}
      LIMIT 1
    `,
  })
  const row = res.rows?.[0] as
    | {
        id: number
        start_time: string
        end_time: string
        status: string
        item_id: string | null
        items_json: Array<{ title?: string }> | null
        resource_name: string | null
      }
    | undefined
  if (!row) return null

  let serviceTitle = 'Booked Service'
  if (Array.isArray(row.items_json) && row.items_json[0]?.title) {
    serviceTitle = String(row.items_json[0].title)
  } else if (row.item_id) {
    const prod = (await payload
      .findByID({ collection: 'products', id: String(row.item_id), depth: 0, overrideAccess: true })
      .catch(() => null)) as { title?: string } | null
    if (prod?.title) serviceTitle = prod.title
  }

  return {
    serialNumber,
    serviceTitle,
    startTimeIso: new Date(row.start_time).toISOString(),
    endTimeIso: new Date(row.end_time).toISOString(),
    resourceName: row.resource_name || 'Specialist',
    organizationName: process.env.NEXT_PUBLIC_SITE_NAME || 'Booking Studio',
    status: String(row.status),
  }
}

export async function issueOrGetWalletPass(
  payload: Payload,
  reservationId: number,
  platform: 'apple' | 'google',
): Promise<{ serialNumber: string; authToken?: string; status: string }> {
  const db: any = payload.db
  const existing = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT serial_number, status
      FROM wallet_passes
      WHERE reservation_id = ${reservationId} AND platform = ${platform}
      ORDER BY id DESC
      LIMIT 1
    `,
  })
  if ((existing.rows?.length ?? 0) > 0) {
    const r = existing.rows[0] as { serial_number: string; status: string }
    return { serialNumber: String(r.serial_number), status: String(r.status) }
  }

  const serialNumber = `${platform === 'apple' ? 'AP' : 'GW'}-${reservationId}-${crypto.randomBytes(6).toString('hex')}`
  const authToken = generateOpaque128BitCode('WP-')
  const authTokenHash = hashSaltedToken(authToken)

  await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      INSERT INTO wallet_passes (
        reservation_id, platform, serial_number, auth_token_hash, status, last_updated_ts, created_at, updated_at
      )
      VALUES (
        ${reservationId}, ${platform}, ${serialNumber}, ${authTokenHash}, 'ACTIVE', now(), now(), now()
      )
    `,
  })

  return { serialNumber, authToken, status: 'ACTIVE' }
}

export function extractApplePassToken(authHeader: string | null): string | null {
  if (!authHeader) return null
  const match = /^ApplePass\s+(.+)$/i.exec(authHeader.trim())
  return match ? match[1].trim() : null
}

export async function verifyApplePassAuth(
  payload: Payload,
  serialNumber: string,
  authHeader: string | null,
): Promise<{ ok: boolean; passId?: number; reservationId?: number }> {
  const token = extractApplePassToken(authHeader)
  if (!token) return { ok: false }

  const db: any = payload.db
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT id, reservation_id, auth_token_hash
      FROM wallet_passes
      WHERE serial_number = ${serialNumber} AND platform = 'apple'
      LIMIT 1
    `,
  })
  const row = res.rows?.[0] as
    | { id: number; reservation_id: number; auth_token_hash: string }
    | undefined
  if (!row) return { ok: false }

  if (!verifySaltedToken(token, String(row.auth_token_hash))) {
    return { ok: false }
  }
  return { ok: true, passId: Number(row.id), reservationId: Number(row.reservation_id) }
}

export async function registerAppleDevice(
  payload: Payload,
  input: { serialNumber: string; deviceLibraryIdentifier: string; pushToken: string },
): Promise<boolean> {
  const db: any = payload.db
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      UPDATE wallet_passes
      SET device_library_identifier = ${input.deviceLibraryIdentifier},
          push_token = ${input.pushToken},
          last_updated_ts = now(),
          updated_at = now()
      WHERE serial_number = ${input.serialNumber} AND platform = 'apple'
      RETURNING id
    `,
  })
  return (res.rows?.length ?? 0) > 0
}

export async function unregisterAppleDevice(
  payload: Payload,
  input: { serialNumber: string; deviceLibraryIdentifier: string },
): Promise<boolean> {
  const db: any = payload.db
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      UPDATE wallet_passes
      SET device_library_identifier = NULL,
          push_token = NULL,
          updated_at = now()
      WHERE serial_number = ${input.serialNumber}
        AND platform = 'apple'
        AND device_library_identifier = ${input.deviceLibraryIdentifier}
      RETURNING id
    `,
  })
  return (res.rows?.length ?? 0) > 0
}

export async function listUpdatedAppleSerials(
  payload: Payload,
  deviceLibraryIdentifier: string,
  passesUpdatedSince?: string | null,
): Promise<{ serialNumbers: string[]; lastUpdated: string }> {
  const db: any = payload.db
  const filter = passesUpdatedSince
    ? sql`AND last_updated_ts > ${new Date(passesUpdatedSince).toISOString()}::timestamptz`
    : sql``
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT serial_number, last_updated_ts
      FROM wallet_passes
      WHERE platform = 'apple'
        AND device_library_identifier = ${deviceLibraryIdentifier}
        ${filter}
      ORDER BY last_updated_ts DESC
      LIMIT 100
    `,
  })
  const rows = (res.rows ?? []) as Array<{ serial_number: string; last_updated_ts: string }>
  return {
    serialNumbers: rows.map((r) => String(r.serial_number)),
    lastUpdated: rows[0]?.last_updated_ts
      ? new Date(rows[0].last_updated_ts).toISOString()
      : new Date().toISOString(),
  }
}

/**
 * Push-update notification for a modified/cancelled reservation pass.
 * Retries up to 3 times; on exhaustion degrades gracefully to DEGRADED_STATIC (FR-018-09).
 */
export async function pushWalletPassUpdateWithRetry(
  payload: Payload,
  reservationId: number,
  sender?: (pushToken: string) => Promise<boolean>,
): Promise<{ updated: number; degraded: number }> {
  const db: any = payload.db
  const res = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT id, serial_number, push_token
      FROM wallet_passes
      WHERE reservation_id = ${reservationId} AND status = 'ACTIVE'
    `,
  })

  let updated = 0
  let degraded = 0
  for (const row of (res.rows ?? []) as Array<{
    id: number
    serial_number: string
    push_token: string | null
  }>) {
    await db.execute({
      drizzle: db.drizzle,
      sql: sql`UPDATE wallet_passes SET last_updated_ts = now(), updated_at = now() WHERE id = ${row.id}`,
    })
    if (!row.push_token) {
      updated++
      continue
    }

    let ok = false
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        ok = sender ? await sender(row.push_token) : Boolean(process.env.APPLE_PASS_CERT_PEM)
        if (ok) break
      } catch {
        ok = false
      }
    }

    if (ok) {
      updated++
    } else {
      degraded++
      await db.execute({
        drizzle: db.drizzle,
        sql: sql`
          UPDATE wallet_passes SET status = 'DEGRADED_STATIC', updated_at = now()
          WHERE id = ${row.id}
        `,
      })
      emitTelemetryEvent(payload, 'wallet_pass.push_degraded', {
        passId: row.id,
        reservationId,
      })
    }
  }

  return { updated, degraded }
}
