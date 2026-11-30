import { NextRequest, NextResponse } from 'next/server'
import { sql } from '@payloadcms/db-postgres'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { availableBalance } from '@/lib/memberships/creditLedger'

/**
 * Client memberships view (spec 016 FR-1609): ownership-scoped — a client sees
 * ONLY their own memberships, balance and ledger tail (IDOR guard: no id
 * parameter is accepted at all; the user comes from the session).
 *
 * T041 (FR-1713): planTitle must resolve (depth 2 or lookup), never empty string.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401 })
  }
  const clientId = Number(user.id)
  const memberships = await payload.find({
    collection: 'memberships',
    depth: 2, // T041: depth 2 to resolve planVersion.plan.title
    limit: 50,
    overrideAccess: true,
    where: { client: { equals: clientId } },
  })
  const ledger = await (payload.db as unknown as { execute: (q: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> }).execute({
    drizzle: (payload.db as unknown as { drizzle: unknown }).drizzle,
    sql: sql`
      SELECT type, amount, source_ref, reason, expires_at, created_at
      FROM credit_ledger
      WHERE client_id = ${clientId}
      ORDER BY id DESC
      LIMIT 50`,
  })
  const balance = await availableBalance(payload, clientId)
  return NextResponse.json({
    memberships: memberships.docs.map((m) => {
      const v = m.planVersion as unknown as Record<string, unknown> | null
      const planTitle = v
        ? String((v.plan as Record<string, unknown>)?.title ?? '').trim() || 'Membership Plan'
        : 'Membership Plan'
      return {
        id: Number(m.id),
        status: m.status,
        kind: m.kind,
        grantSource: m.grantSource,
        planTitle,
        priceMinor: v ? Number(v.priceMinor ?? 0) : null,
        currentPeriodEnd: m.currentPeriodEnd ?? null,
        cancelAtPeriodEnd: m.cancelAtPeriodEnd === true,
      }
    }),
    balance,
    ledger: (ledger.rows ?? []).map((r) => ({
      type: String(r.type),
      amount: Number(r.amount),
      sourceRef: String(r.source_ref),
      reason: String(r.reason),
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      createdAt: String(r.created_at),
    })),
  })
}
