import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { NextResponse } from 'next/server'

import { authorizeCatalogOwner, checkCatalogRateLimit } from '@/lib/catalog/catalogAuth'
import { evaluateCatalogReadiness } from '@/lib/catalog/readinessService'

export async function GET(req: Request): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const auth = await authorizeCatalogOwner(req, payload)
  if (!auth.ok) return auth.response

  const rl = checkCatalogRateLimit(auth.user.id, 'read')
  if (rl) return rl

  const report = await evaluateCatalogReadiness(payload)
  return NextResponse.json(report, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  })
}
