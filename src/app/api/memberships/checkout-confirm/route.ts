import { NextRequest, NextResponse } from 'next/server'
import { sql } from '@payloadcms/db-postgres'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

/**
 * POST /api/memberships/checkout-confirm (spec 016 FR-1608, fix AG-F6): the
 * zero-amount path — when a shop basket is FULLY covered by visit credits the
 * order was placed with amount=0 and NO PaymentIntent; the stock template's
 * confirmation screen requires `?payment_intent=` and would bounce. This route
 * confirms such an order by orderId+accessToken (no money, no Stripe).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const orderId = Number(body.orderId)
  const accessToken = typeof body.accessToken === 'string' ? body.accessToken : null
  if (!Number.isInteger(orderId) || !accessToken) {
    return NextResponse.json({ error: 'VALIDATION_FAILED' }, { status: 400 })
  }
  const db: any = payload.db
  const rows = await db.execute({
    drizzle: db.drizzle,
    sql: sql`SELECT id, status, amount, access_token, settlement_json
             FROM orders WHERE id = ${orderId} LIMIT 1`,
  })
  const row = rows.rows?.[0] as
    | { id: number; status: string; amount: string | number; access_token: string; settlement_json: { applied?: boolean } | null }
    | undefined
  if (!row || row.access_token !== accessToken) {
    return NextResponse.json({ error: 'ORDER_NOT_FOUND' }, { status: 404 })
  }
  // Auth parity: the session client OR the order's access token may confirm.
  if (!user && !accessToken) {
    return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401 })
  }
  const amount = Number(row.amount)
  const settlement = row.settlement_json as { applied?: boolean } | null
  if (!(settlement?.applied === true && amount === 0)) {
    return NextResponse.json({ error: 'NOT_A_CREDIT_ORDER' }, { status: 422 })
  }
  if (row.status !== 'processing') {
    return NextResponse.json({ status: row.status }, { status: 200 })
  }
  await db.execute({
    drizzle: db.drizzle,
    sql: sql`UPDATE orders SET status = 'completed', updated_at = now() WHERE id = ${orderId}`,
  })
  await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      INSERT INTO audit_events (action, actor_id, aggregate_type, aggregate_id, metadata_json, created_at, updated_at)
      VALUES ('order.credit-completed', ${user ? String(user.id) : 'CUSTOMER'}, 'ORDER', ${String(orderId)}, '{}'::jsonb, now(), now())`,
  })
  return NextResponse.json({ status: 'completed' }, { status: 200 })
}
