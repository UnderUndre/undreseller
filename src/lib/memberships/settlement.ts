import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

import { availableBalance, consumeCredits, type LedgerLot, type LedgerTrx } from './creditLedger'

/**
 * Settlement engine (spec 016 FR-1606, single point for booking 014 AND shop
 * 001): given priced positions and a client's active memberships it decides
 * which positions are covered by visit credits, which get the member discount
 * (best-of, FR-1613), and which remain chargeable. Server-only (STRIDE
 * Tampering): the client never sends discount inputs.
 *
 * Money canon: covered positions leave the chargeable set BEFORE payment-mode
 * math (canon 014 homogeneous modes preserved; fix antigravity F-review) —
 * `MEMBERSHIP_CREDIT` is a snapshot label, never a PaymentIntent mode
 * (NFR-1609). Units are VISITS (`creditsCount`), never money (fix F10).
 *
 * clientId resolution (fix F9): booking resolves by verified `customerEmail`
 * from `users` (guest → null → pure chargeable); shop passes the session user.
 */

export interface SettlementItem {
  productId: string
  priceMinor: number
}

export interface SettlementDecision {
  restoreGeneration: number
  coveredByCredit: Array<{
    productId: string
    creditsCount: number
    lots?: Array<{ grantId: number; membershipId?: number | null; units: number; expiresAt: string | null }>
  }>
  discounted: Array<{ productId: string; originalMinor: number; finalMinor: number; membershipId: number }>
  chargeable: Array<{ productId: string; priceMinor: number; finalMinor: number }>
  appliedDiscount: { membershipId: number; percent?: number; fixedMinor?: number } | null
  ledgerOps: Array<{ type: 'consume'; clientId: number; sourceRef: string; creditsCount: number }>
}

export interface ActiveMembership {
  membershipId: number
  kind: 'visits' | 'discount'
  serviceIds: string[]
  productIds: string[]
  discountPercent: number | null
  discountFixedMinor: number | null
}

export function emptyDecision(): SettlementDecision {
  return {
    restoreGeneration: 0,
    coveredByCredit: [],
    discounted: [],
    chargeable: [],
    appliedDiscount: null,
    ledgerOps: [],
  }
}

/** Loader: active memberships with their version eligibility (≤2 queries, NFR-1603). */
export async function loadActiveMemberships(payload: Payload, clientId: number | null): Promise<ActiveMembership[]> {
  if (!clientId || !Number.isInteger(clientId) || clientId <= 0) return []
  const db: any = payload.db
  const rows = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT m.id AS membership_id, m.kind,
             pv.discount_percent, pv.discount_fixed_minor
      FROM memberships m
      JOIN plan_versions pv ON pv.id = m.plan_version_id
      WHERE m.client_id = ${clientId} AND m.status = 'active'`,
  })
  const raw = (rows.rows ?? []) as Array<{
    membership_id: number
    kind: string
    discount_percent: number | null
    discount_fixed_minor: number | null
  }>
  if (raw.length === 0) return []
  // hasMany eligibility lives in Payload rel tables — resolve via Local API
  // (depth 1 populates the version docs) instead of guessing rel schemas.
  const membershipDocs = await payload.find({
    collection: 'memberships',
    depth: 1,
    limit: 100,
    overrideAccess: true,
    where: { id: { in: raw.map((r) => r.membership_id) } },
  })
  const byId = new Map<string, Record<string, unknown>>(
    membershipDocs.docs.map((d) => [String(d.id), d as unknown as Record<string, unknown>]),
  )
  const out: ActiveMembership[] = []
  for (const r of raw) {
    const doc = byId.get(String(r.membership_id))
    const version = doc?.planVersion as Record<string, unknown> | undefined
    if (!version) continue
    out.push({
      membershipId: Number(r.membership_id),
      kind: r.kind === 'discount' ? 'discount' : 'visits',
      serviceIds: (Array.isArray(version.services) ? version.services : []).map((s) => (typeof s === 'object' && s !== null ? String((s as { id: unknown }).id) : String(s))).filter((id) => id !== 'undefined'),
      productIds: (Array.isArray(version.products) ? version.products : []).map((p) => (typeof p === 'object' && p !== null ? String((p as { id: unknown }).id) : String(p))).filter((id) => id !== 'undefined'),
      discountPercent: r.discount_percent === null ? null : Number(r.discount_percent),
      discountFixedMinor: r.discount_fixed_minor === null ? null : Number(r.discount_fixed_minor),
    })
  }
  return out
}

function covers(m: ActiveMembership, productId: string): boolean {
  return m.serviceIds.includes(productId) || m.productIds.includes(productId)
}

export interface ResolveOptions {
  clientId: number | null
  /** Reserve credits NOW (consumeCredits with advisory lock) — booking/shop do. */
  reserve: boolean
  /** Base for granular sourceRefs: `booking:<intentId>` / `order:<id>`. */
  sourceRefBase: string
  membershipId?: number | null
  planVersionId?: number | null
}

/**
 * Resolve + (optionally) reserve. Shortfall on a covered position falls back
 * to cash (edge case: never blocks the basket, FR-1605/1607).
 */
export async function resolveSettlement(
  payload: Payload,
  items: SettlementItem[],
  options: ResolveOptions,
  trx?: LedgerTrx,
): Promise<SettlementDecision> {
  const decision = emptyDecision()
  const memberships = await loadActiveMemberships(payload, options.clientId)
  if (items.length === 0) return decision
  let quotedVisits = options.reserve || !options.clientId
    ? 0
    : (await availableBalance(payload, options.clientId, trx)).available

  const chargeableAfterVisits: Array<{ item: SettlementItem; index: number }> = []
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!
    const visitMembership = memberships.find((m) => m.kind === 'visits' && covers(m, item.productId))
    if (visitMembership && options.reserve) {
      const res = await consumeCredits(payload, {
        clientId: options.clientId!,
        creditsCount: 1,
        sourceRef: `${options.sourceRefBase}:p${i}`,
        reason: 'settlement.cover',
        membershipId: visitMembership.membershipId,
        planVersionId: null,
      }, trx)
      if (res.consumed === 1) {
        decision.coveredByCredit.push({ productId: item.productId, creditsCount: 1, lots: res.lots })
        decision.ledgerOps.push({
          type: 'consume',
          clientId: options.clientId!,
          sourceRef: `${options.sourceRefBase}:p${i}`,
          creditsCount: 1,
        })
        continue
      }
      // Shortfall → fallback to cash (edge case §3); the replay-guard inside
      // consumeCredits keeps retries from double-charging.
    } else if (visitMembership && quotedVisits > 0) {
      decision.coveredByCredit.push({ productId: item.productId, creditsCount: 1, lots: [] })
      quotedVisits -= 1
      continue
    }
    chargeableAfterVisits.push({ item, index: i })
  }

  // Best-of discount (FR-1613): exactly ONE discount membership wins — the one
  // maximizing the client's total benefit across chargeable eligible positions.
  let best: { membershipId: number; percent: number | null; fixedMinor: number | null; benefit: number } | null = null
  for (const m of memberships) {
    if (m.kind !== 'discount') continue
    let benefit = 0
    for (const { item } of chargeableAfterVisits) {
      if (!covers(m, item.productId)) continue
      benefit +=
        m.discountPercent !== null
          ? Math.round((item.priceMinor * m.discountPercent) / 100)
          : Math.min(item.priceMinor, m.discountFixedMinor ?? 0)
    }
    if (benefit > 0 && (!best || benefit > best.benefit)) {
      best = { membershipId: m.membershipId, percent: m.discountPercent, fixedMinor: m.discountFixedMinor, benefit }
    }
  }
  if (best) decision.appliedDiscount = { membershipId: best.membershipId, percent: best.percent ?? undefined, fixedMinor: best.fixedMinor ?? undefined }

  for (const { item } of chargeableAfterVisits) {
    let finalMinor = item.priceMinor
    if (best && covers(memberships.find((m) => m.membershipId === best!.membershipId)!, item.productId)) {
      finalMinor =
        best.percent !== null && best.percent !== undefined
          ? item.priceMinor - Math.round((item.priceMinor * best.percent) / 100)
          : item.priceMinor - Math.min(item.priceMinor, best.fixedMinor ?? 0)
      if (finalMinor < 0) finalMinor = 0
      decision.discounted.push({ productId: item.productId, originalMinor: item.priceMinor, finalMinor, membershipId: best.membershipId })
    }
    decision.chargeable.push({ productId: item.productId, priceMinor: item.priceMinor, finalMinor })
  }
  return decision
}

export type { LedgerLot }
