import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { NextResponse } from 'next/server'

import { authorizeCatalogOwner, checkCatalogRateLimit } from '@/lib/catalog/catalogAuth'
import { CatalogServiceError, rollbackCatalogBatch } from '@/lib/catalog/catalogImportService'
import { rollbackBatchRequestSchema } from '@/lib/catalog/schemas'

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const auth = await authorizeCatalogOwner(req, payload)
  if (!auth.ok) return auth.response

  const rl = checkCatalogRateLimit(auth.user.id, 'mutating')
  if (rl) return rl

  const { id } = await context.params
  const batchId = Number.parseInt(id, 10)
  if (!Number.isInteger(batchId) || batchId <= 0) {
    return NextResponse.json({ error: 'INVALID_BATCH_ID', message: 'Invalid batch id' }, { status: 400 })
  }

  let bodyObj: unknown = {}
  const rawBody = await req.text()
  if (rawBody.trim()) {
    try {
      bodyObj = JSON.parse(rawBody)
    } catch {
      return NextResponse.json({ error: 'INVALID_JSON', message: 'Invalid JSON body' }, { status: 400 })
    }
  }

  const parsed = rollbackBatchRequestSchema.safeParse(bodyObj)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'VALIDATION_FAILED', message: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 },
    )
  }

  try {
    const result = await rollbackCatalogBatch(payload, auth.user, batchId, parsed.data.reason)
    return NextResponse.json(result, { status: 200 })
  } catch (err) {
    if (err instanceof CatalogServiceError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json({ error: 'INTERNAL_ERROR', message: 'Failed to rollback batch' }, { status: 500 })
  }
}
