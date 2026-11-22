import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { grantCredits } from './creditLedger'

/**
 * Package fulfillment (spec 016 FR-1604, fix AG-F1 antigravity): the GRANT path
 * for Wave 1 package purchases. It runs ONLY from verified gateway events
 * (payment_intent.succeeded / checkout.session.completed carrying
 * `membership_purchase` metadata) — money and credits cannot diverge because
 * fulfillment never happens on a client claim.
 *
 * Dedupe: its own InboxEvent row keyed on the gateway ref + ':pkg' suffix, so
 * the legacy booking path (`applyGatewayEvent`) keeps its own identity and
 * Stripe retries reprocess atomically (insert claim + domain writes share ONE
 * transaction — canon of 003 US2).
 */
export interface PackagePurchaseMetadata {
  membership_purchase?: string
  planVersionId?: string
  clientId?: string
}

export function readPackageMetadata(obj: Record<string, unknown>): PackagePurchaseMetadata | null {
  const meta = obj.metadata as Record<string, unknown> | undefined
  if (!meta || meta.membership_purchase !== 'package') return null
  const planVersionId = typeof meta.planVersionId === 'string' || typeof meta.planVersionId === 'number' ? Number(meta.planVersionId) : NaN
  const clientId = typeof meta.clientId === 'string' || typeof meta.clientId === 'number' ? Number(meta.clientId) : NaN
  if (!Number.isInteger(planVersionId) || !Number.isInteger(clientId)) return null
  return { membership_purchase: 'package', planVersionId: String(planVersionId), clientId: String(clientId) }
}

export async function fulfillPackagePurchase(
  payload: Payload,
  meta: { planVersionId: number; clientId: number },
  providerRef: string,
): Promise<{ granted: number; duplicate: boolean }> {
  const db: any = payload.db
  const version = await payload.findByID({
    collection: 'plan-versions',
    id: meta.planVersionId,
    depth: 1,
    overrideAccess: true,
  })
  const plan = version.plan as unknown as Record<string, unknown> | null
  if (!plan || plan.grantSource !== 'package' || plan.kind !== 'visits') {
    // Only visits+package grants ride this path; subscriptions fulfill on
    // invoice.paid in Wave 2. Log loudly — a paid order we cannot fulfill is a
    // manual-review case, never a silent grant.
    payload.logger.error({ message: 'package fulfillment rejected: plan shape mismatch', planVersionId: meta.planVersionId })
    return { granted: 0, duplicate: false }
  }
  const visitsCount = Number(version.visitsCount ?? 0)
  if (visitsCount <= 0) {
    payload.logger.error({ message: 'package fulfillment rejected: visitsCount missing', planVersionId: meta.planVersionId })
    return { granted: 0, duplicate: false }
  }
  const rules = (version.rules ?? {}) as { expiryDays?: number }
  const expiryDays = Number(rules.expiryDays ?? 90)
  const expiresAt = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000)

  const result = await db.drizzle.transaction(async (trx: unknown) => {
    const tx = trx as { execute: (q: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> }
    const claim = await tx.execute(sql`
      INSERT INTO inbox_events (provider, provider_ref, created_at, updated_at)
      VALUES ('STRIPE', ${providerRef + ':pkg'}, now(), now())
      ON CONFLICT DO NOTHING
      RETURNING id`)
    if ((claim.rows ?? []).length === 0) {
      return { granted: 0, duplicate: true }
    }
    // Partial unique index: one ACTIVE subscription membership per (client,
    // version) — package memberships are EXEMPT (separate rows per purchase,
    // fix F1 analyze#1 banking canon).
    const membership = await tx.execute(sql`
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
        sourceRef: `order:${providerRef}`,
        reason: 'package.purchase',
        expiresAt,
      },
      tx,
    )
    return { granted: grant.grantId > 0 ? visitsCount : 0, duplicate: false }
  })
  return result
}
