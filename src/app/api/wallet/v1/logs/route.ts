import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { redactLogPayload } from '@/lib/security/logRedact'

export const dynamic = 'force-dynamic'

/**
 * Apple PassKit Web Service: diagnostic error log ingestion.
 * Strips PII/secrets before logging (spec 018 NFR-018-06).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const body = (await req.json()) as { logs?: unknown }
    const payload = await getPayload({ config: configPromise })
    payload.logger.warn(redactLogPayload({ passkitLogs: body.logs ?? [] }), 'Apple PassKit diagnostic log')
  } catch {
    // Ignore malformed bodies per PassKit spec
  }
  return new NextResponse(null, { status: 200 })
}
