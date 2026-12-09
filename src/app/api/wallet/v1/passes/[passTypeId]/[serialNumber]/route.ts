import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import {
  buildPkpassZipBuffer,
  loadMinimalPassDataForReservation,
  verifyApplePassAuth,
} from '@/lib/walletPasses/apple'

export const dynamic = 'force-dynamic'

/**
 * Apple PassKit Web Service: fetch latest signed `.pkpass` bundle for a serial number.
 * GET /api/wallet/v1/passes/[passTypeId]/[serialNumber]
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ passTypeId: string; serialNumber: string }> },
): Promise<NextResponse> {
  const { serialNumber } = await context.params
  const payload = await getPayload({ config: configPromise })
  const auth = await verifyApplePassAuth(payload, serialNumber, req.headers.get('authorization'))
  if (!auth.ok || !auth.reservationId) {
    return new NextResponse(null, { status: 401 })
  }

  const data = await loadMinimalPassDataForReservation(payload, auth.reservationId, serialNumber)
  if (!data) {
    return new NextResponse(null, { status: 404 })
  }

  const zip = buildPkpassZipBuffer(data)
  return new NextResponse(new Uint8Array(zip), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.apple.pkpass',
      'Last-Modified': new Date().toUTCString(),
    },
  })
}
