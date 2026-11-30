import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { lockClient, lockPackageEntitlement } from '@/lib/kernel/locks'

import { grantCredits } from './creditLedger'

export interface PackagePurchaseMetadata {
  membership_purchase?: string
  planVersionId?: string
  clientId?: string
}

export type PackageTrx = { execute: (query: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> }

export interface PackageRevokeResult {
  membershipId: number | null
  grantLots: number
  standaloneRestoreLots: number
  revokedUnits: number
}

const MARKER_EVENT_TYPE = 'purchase.fully_refunded'
const MARKER_STATUS = 'REVOKED'

export function packageInboxKey(pi: string): string {
  return `pkg:${pi}`
}

export function readPackageMetadata(obj: Record<string, unknown>): PackagePurchaseMetadata | null {
  const meta = obj.metadata as Record<string, unknown> | undefined
  if (!meta || meta.membership_purchase !== 'package') return null
  const planVersionId =
    typeof meta.planVersionId === 'string' || typeof meta.planVersionId === 'number' ? Number(meta.planVersionId) : NaN
  const clientId = typeof meta.clientId === 'string' || typeof meta.clientId === 'number' ? Number(meta.clientId) : NaN
  if (!Number.isInteger(planVersionId) || !Number.isInteger(clientId)) return null
  return { membership_purchase: 'package', planVersionId: String(planVersionId), clientId: String(clientId) }
}

export async function hasPackageRefundMarker(trx: PackageTrx, pi: string): Promise<boolean> {
  const rows = await trx.execute(sql`
    SELECT 1 FROM package_refund_markers
    WHERE provider = 'STRIPE' AND provider_ref = ${pi}
      AND event_type = ${MARKER_EVENT_TYPE} AND status = ${MARKER_STATUS}
    LIMIT 1`)
  return (rows.rows?.length ?? 0) > 0
}

async function auditPackageEvent(
  trx: PackageTrx,
  action: string,
  pi: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  await trx.execute(sql`
    INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
    VALUES (${action}, 'SYSTEM', 'PACKAGE', ${pi}, ${JSON.stringify(metadata)}::jsonb, now(), now())`)
}

export async function fulfillPackagePurchase(
  payload: Payload,
  meta: { planVersionId: number; clientId: number },
  providerRef: string,
  options: { now?: Date; eventId?: string } = {},
): Promise<{ granted: number; duplicate: boolean; revoked: boolean }> {
  const now = options.now ?? new Date()
  if (!providerRef.startsWith('pi_')) throw new Error('STRIPE_PAYMENT_INTENT_MISSING')
  const pi = providerRef
  const db = payload.db as unknown as {
    drizzle: { transaction: <T>(fn: (trx: PackageTrx) => Promise<T>) => Promise<T> }
  }

  return db.drizzle.transaction(async (trx) => {
    await lockPackageEntitlement(trx, pi)
    await lockClient(trx, meta.clientId)

    const claim = await trx.execute(sql`
      INSERT INTO inbox_events (provider, provider_ref, created_at, updated_at)
      VALUES ('STRIPE', ${packageInboxKey(pi)}, now(), now())
      ON CONFLICT DO NOTHING
      RETURNING id`)
    if ((claim.rows?.length ?? 0) === 0) {
      return { granted: 0, duplicate: true, revoked: false }
    }

    if (await hasPackageRefundMarker(trx, pi)) {
      await auditPackageEvent(trx, 'payment.alert', pi, { reason: 'PACKAGE_REFUND_REVOKED', eventId: options.eventId ?? null })
      return { granted: 0, duplicate: false, revoked: true }
    }

    const versionRows = await trx.execute(sql`
      SELECT pv.visits_count, pv.rules, p.grant_source, p.kind
      FROM plan_versions pv
      JOIN membership_plans p ON p.id = pv.plan_id
      WHERE pv.id = ${meta.planVersionId}
      LIMIT 1`)
    const version = versionRows.rows?.[0] as
      | { visits_count: number | string; rules: unknown; grant_source: string; kind: string }
      | undefined
    if (!version || version.grant_source !== 'package' || version.kind !== 'visits') {
      payload.logger.error({
        message: 'package fulfillment rejected: plan shape mismatch',
        planVersionId: meta.planVersionId,
      })
      return { granted: 0, duplicate: false, revoked: false }
    }
    const visitsCount = Number(version.visits_count ?? 0)
    if (!Number.isInteger(visitsCount) || visitsCount <= 0) {
      payload.logger.error({ message: 'package fulfillment rejected: visitsCount missing', planVersionId: meta.planVersionId })
      return { granted: 0, duplicate: false, revoked: false }
    }
    const rules = (version.rules ?? {}) as { expiryDays?: number }
    const expiryDays = Number(rules.expiryDays ?? 90)
    const expiresAt = new Date(now.getTime() + expiryDays * 24 * 60 * 60 * 1000)

    const membership = await trx.execute(sql`
      INSERT INTO memberships
        (client_id, plan_version_id, grant_source, kind, status, created_at, updated_at)
      VALUES (${meta.clientId}, ${meta.planVersionId}, 'package', 'visits', 'active', now(), now())
      RETURNING id`)
    const membershipId = Number((membership.rows![0] as { id: number }).id)
    const grant = await grantCredits(
      payload,
      {
        clientId: meta.clientId,
        membershipId,
        planVersionId: meta.planVersionId,
        creditsCount: visitsCount,
        sourceRef: `order:${pi}`,
        reason: 'package.purchase',
        expiresAt,
      },
      trx,
    )
    await auditPackageEvent(trx, 'package.fulfilled', pi, {
      membershipId,
      grantId: grant.grantId,
      visitsCount,
      eventId: options.eventId ?? null,
    })
    return { granted: grant.grantId > 0 ? visitsCount : 0, duplicate: false, revoked: false }
  })
}

export async function revokePackageEntitlement(
  trx: PackageTrx,
  pi: string,
): Promise<PackageRevokeResult> {
  const initial = await trx.execute(sql`
    SELECT g.membership_id, g.client_id
    FROM credit_ledger g
    WHERE g.type = 'grant' AND g.source_ref = ${`order:${pi}`}
    ORDER BY g.id DESC LIMIT 1`)
  const found = initial.rows?.[0] as { membership_id: number | null; client_id: number } | undefined
  if (!found?.membership_id) {
    return { membershipId: null, grantLots: 0, standaloneRestoreLots: 0, revokedUnits: 0 }
  }

  const membershipId = Number(found.membership_id)
  const clientId = Number(found.client_id)
  await lockPackageEntitlement(trx, pi)
  await lockClient(trx, clientId)

  const current = await trx.execute(sql`
    SELECT g.membership_id, g.client_id
    FROM credit_ledger g
    WHERE g.type = 'grant' AND g.source_ref = ${`order:${pi}`}
    ORDER BY g.id DESC LIMIT 1`)
  const latest = current.rows?.[0] as { membership_id: number | null; client_id: number } | undefined
  if (!latest?.membership_id || Number(latest.membership_id) !== membershipId) {
    return { membershipId: null, grantLots: 0, standaloneRestoreLots: 0, revokedUnits: 0 }
  }

  await trx.execute(sql`UPDATE memberships SET status = 'canceled', updated_at = now() WHERE id = ${membershipId}`)

  const grantLots = await trx.execute(sql`
    WITH lots AS (
      SELECT g.id, g.client_id, g.membership_id, g.plan_version_id,
             g.amount - COALESCE(d.drawn, 0) + COALESCE(d.given_back, 0) AS remaining
      FROM credit_ledger g
      LEFT JOIN (
        SELECT l.grant_ref_id,
               SUM(CASE WHEN l.type IN ('consume', 'expire') THEN -l.amount ELSE 0 END) AS drawn,
               SUM(CASE WHEN l.type = 'restore' THEN l.amount ELSE 0 END) AS given_back
        FROM credit_ledger l
        WHERE l.grant_ref_id IS NOT NULL
        GROUP BY l.grant_ref_id
      ) d ON d.grant_ref_id = g.id
      WHERE g.type = 'grant' AND g.membership_id = ${membershipId}
    ), inserted AS (
      INSERT INTO credit_ledger
        (client_id, membership_id, plan_version_id, type, amount, grant_ref_id, source_ref, reason, expires_at, created_at, updated_at)
      SELECT client_id, membership_id, plan_version_id, 'expire', -remaining, id,
             ${`refund:${pi}:lot:`} || id, 'package.refund.revoked', null, now(), now()
      FROM lots WHERE remaining > 0
      ON CONFLICT (client_id, source_ref, type) DO NOTHING
      RETURNING id, amount
    )
    SELECT count(*) AS n, COALESCE(sum(-amount), 0) AS units FROM inserted`)
  const grantCount = Number(grantLots.rows?.[0]?.n ?? 0)

  const standaloneLots = await trx.execute(sql`
    WITH lots AS (
      SELECT r.id, r.client_id, r.membership_id, r.plan_version_id,
             r.amount - COALESCE(d.drawn, 0) + COALESCE(d.given_back, 0) AS remaining
      FROM credit_ledger r
      LEFT JOIN (
        SELECT l.grant_ref_id,
               SUM(CASE WHEN l.type IN ('consume', 'expire') THEN -l.amount ELSE 0 END) AS drawn,
               SUM(CASE WHEN l.type = 'restore' THEN l.amount ELSE 0 END) AS given_back
        FROM credit_ledger l
        WHERE l.grant_ref_id IS NOT NULL
        GROUP BY l.grant_ref_id
      ) d ON d.grant_ref_id = r.id
      WHERE r.type = 'restore' AND r.grant_ref_id IS NULL AND r.membership_id = ${membershipId}
    ), inserted AS (
      INSERT INTO credit_ledger
        (client_id, membership_id, plan_version_id, type, amount, grant_ref_id, source_ref, reason, expires_at, created_at, updated_at)
      SELECT client_id, membership_id, plan_version_id, 'expire', -remaining, id,
             ${`refund:${pi}:lot:`} || id, 'package.refund.revoked', null, now(), now()
      FROM lots WHERE remaining > 0
      ON CONFLICT (client_id, source_ref, type) DO NOTHING
      RETURNING id, amount
    )
    SELECT count(*) AS n, COALESCE(sum(-amount), 0) AS units FROM inserted`)
  const standaloneCount = Number(standaloneLots.rows?.[0]?.n ?? 0)
  const grantUnits = Number(grantLots.rows?.[0]?.units ?? 0)
  const standaloneUnits = Number(standaloneLots.rows?.[0]?.units ?? 0)

  await auditPackageEvent(trx, 'package.refund.revoked', pi, {
    membershipId,
    grantLots: grantCount,
    standaloneRestoreLots: standaloneCount,
    revokedUnits: grantUnits + standaloneUnits,
  })
  return {
    membershipId,
    grantLots: grantCount,
    standaloneRestoreLots: standaloneCount,
    revokedUnits: grantUnits + standaloneUnits,
  }
}
