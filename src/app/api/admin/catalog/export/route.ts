import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { NextResponse } from 'next/server'

import { authorizeCatalogOwner, checkCatalogRateLimit } from '@/lib/catalog/catalogAuth'
import { exportCatalogSnapshot } from '@/lib/catalog/catalogImportService'

export async function GET(req: Request): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const auth = await authorizeCatalogOwner(req, payload)
  if (!auth.ok) return auth.response

  const rl = checkCatalogRateLimit(auth.user.id, 'read')
  if (rl) return rl

  const url = new URL(req.url)
  const formatParam = (url.searchParams.get('format') ?? 'jsonl').toLowerCase()
  if (formatParam !== 'jsonl' && formatParam !== 'csv') {
    return NextResponse.json(
      { error: 'INVALID_FORMAT', message: 'format must be "jsonl" or "csv"' },
      { status: 400 },
    )
  }

  const exported = await exportCatalogSnapshot(payload, formatParam)
  return new NextResponse(exported.body, {
    status: 200,
    headers: {
      'Content-Type': exported.contentType,
      'Content-Disposition': `attachment; filename="${exported.filename}"`,
      'Cache-Control': 'no-store',
    },
  })
}
