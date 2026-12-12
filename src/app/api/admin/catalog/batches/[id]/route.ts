import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { NextResponse } from 'next/server'

import { authorizeCatalogOwner, checkCatalogRateLimit } from '@/lib/catalog/catalogAuth'
import { CatalogServiceError, getCatalogBatchStatus } from '@/lib/catalog/catalogImportService'

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const auth = await authorizeCatalogOwner(req, payload)
  if (!auth.ok) return auth.response

  const rl = checkCatalogRateLimit(auth.user.id, 'read')
  if (rl) return rl

  const { id } = await context.params
  const batchId = Number.parseInt(id, 10)
  if (!Number.isInteger(batchId) || batchId <= 0) {
    return NextResponse.json({ error: 'INVALID_BATCH_ID', message: 'Invalid batch id' }, { status: 400 })
  }

  try {
    const report = await getCatalogBatchStatus(payload, batchId)
    return NextResponse.json(report, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch (err) {
    if (err instanceof CatalogServiceError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json({ error: 'INTERNAL_ERROR', message: 'Failed to load batch' }, { status: 500 })
  }
}
