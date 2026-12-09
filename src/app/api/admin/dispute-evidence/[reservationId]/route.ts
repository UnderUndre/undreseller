import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { hasMinimumRole } from '@/access/roles'
import { readDisputeEvidenceAudited } from '@/lib/payments/disputeEvidence'

export const dynamic = 'force-dynamic'

/**
 * OWNER-only audited read of dispute evidence for a reservation (spec 018 FR-018-03, T006).
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ reservationId: string }> },
): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  if (!user || !hasMinimumRole(user.roles, 'OWNER')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 })
  }

  const { reservationId: rawId } = await context.params
  const reservationId = Number(rawId)
  if (!Number.isInteger(reservationId) || reservationId <= 0) {
    return NextResponse.json({ error: 'INVALID_RESERVATION_ID' }, { status: 400 })
  }

  const reason = (req.nextUrl.searchParams.get('reason') ?? 'dispute_review').trim().slice(0, 200)
  const record = await readDisputeEvidenceAudited(payload, {
    reservationId,
    actorId: `user:${user.id}`,
    reason: reason || 'dispute_review',
  })

  if (!record) {
    return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 })
  }

  return NextResponse.json(record, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  })
}
