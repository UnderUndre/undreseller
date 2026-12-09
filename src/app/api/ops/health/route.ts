import { NextResponse } from 'next/server'

import { getOpsHealthSnapshot } from '@/lib/ops/telemetry'

export const dynamic = 'force-dynamic'

/**
 * Operational health & job last-run endpoint (spec 018 T011).
 * Exposes non-PII service status, nightly job timestamps, and counters.
 */
export async function GET(): Promise<NextResponse> {
  const snapshot = getOpsHealthSnapshot()
  return NextResponse.json(snapshot, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  })
}
