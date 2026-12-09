import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'

import configPromise from '@payload-config'

import {
  buildPkpassZipBuffer,
  issueOrGetWalletPass,
  loadMinimalPassDataForReservation,
} from '@/lib/walletPasses/apple'
import { buildGoogleWalletSaveUrl } from '@/lib/walletPasses/google'

export const dynamic = 'force-dynamic'

/**
 * Public pass download / save-URL endpoint authenticated by the booking order's `accessToken`.
 * GET /api/wallet/[platform]/[serialNumber]?reservationId=<id>&accessToken=<token>
 * Note: `serialNumber` may be `latest` to issue-or-fetch the pass for `reservationId`.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ platform: string; serialNumber: string }> },
): Promise<NextResponse> {
  const { platform, serialNumber } = await context.params
  if (platform !== 'apple' && platform !== 'google') {
    return NextResponse.json({ error: 'UNSUPPORTED_PLATFORM' }, { status: 400 })
  }

  const reservationIdRaw = req.nextUrl.searchParams.get('reservationId')
  const accessToken = req.nextUrl.searchParams.get('accessToken')
  const reservationId = Number(reservationIdRaw)
  if (!Number.isInteger(reservationId) || reservationId <= 0 || !accessToken) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 })
  }

  const payload = await getPayload({ config: configPromise })
  const slotRes = await payload.find({
    collection: 'slot-reservations',
    where: { id: { equals: reservationId } },
    limit: 1,
    overrideAccess: true,
    depth: 0,
  })
  const slot = slotRes.docs[0] as unknown as { id: number; order?: number | string | null } | undefined
  if (!slot?.order) {
    return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 })
  }

  const orderRes = await payload.find({
    collection: 'orders',
    where: {
      and: [{ id: { equals: String(slot.order) } }, { accessToken: { equals: accessToken } }],
    },
    limit: 1,
    overrideAccess: true,
    depth: 0,
  })
  if (orderRes.docs.length === 0) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 })
  }

  const pass = await issueOrGetWalletPass(payload, reservationId, platform)
  const resolvedSerial = serialNumber === 'latest' ? pass.serialNumber : serialNumber
  const passData = await loadMinimalPassDataForReservation(payload, reservationId, resolvedSerial)
  if (!passData) {
    return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 })
  }

  if (platform === 'apple') {
    const zip = buildPkpassZipBuffer(passData, pass.authToken)
    return new NextResponse(new Uint8Array(zip), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.apple.pkpass',
        'Content-Disposition': `attachment; filename="booking-${reservationId}.pkpass"`,
        'Cache-Control': 'no-store',
      },
    })
  }

  const google = buildGoogleWalletSaveUrl(passData)
  return NextResponse.json(
    {
      serialNumber: resolvedSerial,
      saveUrl: google.saveUrl,
      signedWithServiceAccount: google.signedWithServiceAccount,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}
