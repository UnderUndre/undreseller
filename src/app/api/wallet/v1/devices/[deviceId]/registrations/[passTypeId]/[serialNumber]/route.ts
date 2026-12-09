import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import {
  registerAppleDevice,
  unregisterAppleDevice,
  verifyApplePassAuth,
} from '@/lib/walletPasses/apple'

export const dynamic = 'force-dynamic'

/**
 * Apple PassKit Web Service: register / unregister a device for push updates.
 * POST / DELETE /api/wallet/v1/devices/[deviceId]/registrations/[passTypeId]/[serialNumber]
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ deviceId: string; passTypeId: string; serialNumber: string }> },
): Promise<NextResponse> {
  const { deviceId, serialNumber } = await context.params
  const payload = await getPayload({ config: configPromise })
  const auth = await verifyApplePassAuth(payload, serialNumber, req.headers.get('authorization'))
  if (!auth.ok) {
    return new NextResponse(null, { status: 401 })
  }

  let pushToken = ''
  try {
    const body = (await req.json()) as { pushToken?: unknown }
    if (typeof body.pushToken === 'string') pushToken = body.pushToken.trim()
  } catch {
    return new NextResponse(null, { status: 400 })
  }
  if (!pushToken) {
    return new NextResponse(null, { status: 400 })
  }

  const ok = await registerAppleDevice(payload, {
    serialNumber,
    deviceLibraryIdentifier: deviceId,
    pushToken,
  })
  return new NextResponse(null, { status: ok ? 201 : 404 })
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ deviceId: string; passTypeId: string; serialNumber: string }> },
): Promise<NextResponse> {
  const { deviceId, serialNumber } = await context.params
  const payload = await getPayload({ config: configPromise })
  const auth = await verifyApplePassAuth(payload, serialNumber, req.headers.get('authorization'))
  if (!auth.ok) {
    return new NextResponse(null, { status: 401 })
  }

  const ok = await unregisterAppleDevice(payload, {
    serialNumber,
    deviceLibraryIdentifier: deviceId,
  })
  return new NextResponse(null, { status: ok ? 200 : 404 })
}
