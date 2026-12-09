import { sql } from '@payloadcms/db-postgres'
import { headers as getHeaders } from 'next/headers'
import { redirect } from 'next/navigation'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { hasMinimumRole } from '@/access/roles'

export const dynamic = 'force-dynamic'

export default async function OpsDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>
}) {
  const headers = await getHeaders()
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers })

  if (!user || !hasMinimumRole(user.roles, 'OWNER')) {
    redirect('/login?warning=Owner+access+required')
  }

  const sp = await searchParams
  const rawDays = Number(sp.days ?? 30)
  const windowDays = [7, 30, 90, 365].includes(rawDays) ? rawDays : 30
  const sinceIso = new Date(Date.now() - windowDays * 86_400_000).toISOString()

  const db: any = payload.db
  const summaryRes = await db.execute({
    drizzle: db.drizzle,
    sql: sql`
      SELECT
        COUNT(*) FILTER (WHERE status = 'BOOKED') AS total_booked,
        COUNT(*) FILTER (WHERE status = 'BOOKED' AND visit_closed_at IS NOT NULL) AS completed_visits,
        COUNT(*) FILTER (WHERE status = 'CANCELLED') AS cancelled_count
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

  const s = (summaryRes.rows?.[0] ?? {}) as Record<string, unknown>
  const r = (repeatRes.rows?.[0] ?? {}) as Record<string, unknown>
  const totalBooked = Number(s.total_booked ?? 0)
  const completedVisits = Number(s.completed_visits ?? 0)
  const cancelledCount = Number(s.cancelled_count ?? 0)
  const uniqueCustomers = Number(r.unique_customers ?? 0)
  const repeatCustomers = Number(r.repeat_customers ?? 0)
  const utilizationPct =
    totalBooked + cancelledCount > 0
      ? Math.round((totalBooked / (totalBooked + cancelledCount)) * 100)
      : 0
  const rebookPct =
    uniqueCustomers > 0 ? Math.round((repeatCustomers / uniqueCustomers) * 100) : 0

  return (
    <main className="container py-12 space-y-8" data-testid="ops-dashboard">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold">Operator Dashboard</h1>
        <div className="flex gap-2">
          {[7, 30, 90, 365].map((d) => (
            <a
              key={d}
              href={`?days=${d}`}
              className={`min-h-11 inline-flex items-center rounded border px-3 py-2 text-sm font-medium ${
                windowDays === d ? 'bg-black text-white border-black' : 'hover:bg-neutral-50'
              }`}
            >
              {d}d
            </a>
          ))}
        </div>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border p-5">
          <p className="text-xs uppercase tracking-wide text-neutral-500">Booked Slots</p>
          <p className="mt-2 text-3xl font-semibold">{totalBooked}</p>
        </div>
        <div className="rounded-lg border p-5">
          <p className="text-xs uppercase tracking-wide text-neutral-500">Completed Visits</p>
          <p className="mt-2 text-3xl font-semibold">{completedVisits}</p>
        </div>
        <div className="rounded-lg border p-5">
          <p className="text-xs uppercase tracking-wide text-neutral-500">Slot Utilization</p>
          <p className="mt-2 text-3xl font-semibold">{utilizationPct}%</p>
        </div>
        <div className="rounded-lg border p-5">
          <p className="text-xs uppercase tracking-wide text-neutral-500">Repeat / Rebook Rate</p>
          <p className="mt-2 text-3xl font-semibold">{rebookPct}%</p>
          <p className="mt-1 text-xs text-neutral-500">
            {repeatCustomers} of {uniqueCustomers} returning customers
          </p>
        </div>
      </section>
    </main>
  )
}
