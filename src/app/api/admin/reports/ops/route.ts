import { sql } from '@payloadcms/db-postgres'
import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { hasMinimumRole } from '@/access/roles'

export const dynamic = 'force-dynamic'

/**
 * Operator dashboard SQL aggregation endpoint (spec 018 FR-018-13).
 * OWNER-only: returns slot utilization, completed visits, and repeat/rebook rate
 * over a configurable window (`days=30|90|365`).
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  if (!user || !hasMinimumRole(user.roles, 'OWNER')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 })
  }

  const rawDays = Number(req.nextUrl.searchParams.get('days') ?? 30)
  const windowDays = [7, 30, 90, 365].includes(rawDays) ? rawDays : 30
  const sinceIso = new Date(Date.now() - windowDays * 86_400_000).toISOString()

  const db: any = payload.db
  const summaryRes = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT
        COUNT(*) FILTER (WHERE status = 'BOOKED') AS total_booked,
        COUNT(*) FILTER (WHERE status = 'BOOKED' AND visit_closed_at IS NOT NULL) AS completed_visits,
        COUNT(*) FILTER (WHERE status = 'CANCELLED') AS cancelled_count,
        COUNT(*) FILTER (WHERE rebook_prompt_sent_at IS NOT NULL) AS rebook_prompts_sent
      FROM slot_reservations
      WHERE created_at >= ${sinceIso}::timestamptz
    `,
  })

  const repeatRes = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      WITH per_customer AS (
        SELECT o.customer_id, COUNT(*) AS visits
        FROM slot_reservations sr
        JOIN orders o ON o.id = sr.order_id
        WHERE sr.status = 'BOOKED'
          AND sr.visit_closed_at IS NOT NULL
          AND sr.created_at >= ${sinceIso}::timestamptz
          AND o.customer_id IS NOT NULL
        GROUP BY o.customer_id
      )
      SELECT
        COUNT(*) AS unique_customers,
        COUNT(*) FILTER (WHERE visits >= 2) AS repeat_customers
      FROM per_customer
    `,
  })

  const byServiceRes = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT
        COALESCE(sr.item_id, 'unknown') AS service_id,
        COUNT(*) FILTER (WHERE sr.status = 'BOOKED') AS booked_count,
        COUNT(*) FILTER (WHERE sr.visit_closed_at IS NOT NULL) AS completed_count
      FROM slot_reservations sr
      WHERE sr.created_at >= ${sinceIso}::timestamptz
      GROUP BY COALESCE(sr.item_id, 'unknown')
      ORDER BY booked_count DESC
      LIMIT 25
    `,
  })

  const s = (summaryRes.rows?.[0] ?? {}) as Record<string, unknown>
  const r = (repeatRes.rows?.[0] ?? {}) as Record<string, unknown>
  const totalBooked = Number(s.total_booked ?? 0)
  const completedVisits = Number(s.completed_visits ?? 0)
  const cancelledCount = Number(s.cancelled_count ?? 0)
  const rebookPromptsSent = Number(s.rebook_prompts_sent ?? 0)
  const uniqueCustomers = Number(r.unique_customers ?? 0)
  const repeatCustomers = Number(r.repeat_customers ?? 0)

  const totalAttempts = totalBooked + cancelledCount
  const utilizationRate = totalAttempts > 0 ? Number((totalBooked / totalAttempts).toFixed(4)) : 0
  const rebookRate = uniqueCustomers > 0 ? Number((repeatCustomers / uniqueCustomers).toFixed(4)) : 0

  return NextResponse.json(
    {
      windowDays,
      since: sinceIso,
      metrics: {
        totalBooked,
        completedVisits,
        cancelledCount,
        rebookPromptsSent,
        utilizationRate,
        uniqueCustomers,
        repeatCustomers,
        rebookRate,
      },
      byService: ((byServiceRes.rows ?? []) as Array<Record<string, unknown>>).map((row) => ({
        serviceId: String(row.service_id),
        bookedCount: Number(row.booked_count ?? 0),
        completedCount: Number(row.completed_count ?? 0),
      })),
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}
