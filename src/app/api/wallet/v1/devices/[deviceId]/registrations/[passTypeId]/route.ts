import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import { listUpdatedAppleSerials } from '@/lib/walletPasses/apple'

export const dynamic = 'force-dynamic'

/**
 * Apple PassKit Web Service: list serial numbers updated since `passesUpdatedSince`.
 * GET /api/wallet/v1/devices/[deviceId]/registrations/[passTypeId]
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ deviceId: string; passTypeId: string }> },
): Promise<NextResponse> {
  const { deviceId } = await context.params
  const since = req.nextUrl.searchParams.get('passesUpdatedSince')
  const payload = await getPayload({ config: configPromise })
  const out = await listUpdatedAppleSerials(payload, deviceId, since)

  if (out.serialNumbers.length === 0) {
    return new NextResponse(null, { status: 204 })
  }
  return NextResponse.json(out, { status: 200 })
}
