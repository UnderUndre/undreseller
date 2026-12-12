import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { NextResponse } from 'next/server'

import { authorizeCatalogOwner, checkCatalogRateLimit } from '@/lib/catalog/catalogAuth'
import { applyCatalogBatch, CatalogServiceError } from '@/lib/catalog/catalogImportService'
import { applyBatchRequestSchema } from '@/lib/catalog/schemas'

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

  const parsed = applyBatchRequestSchema.safeParse(bodyObj)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'VALIDATION_FAILED', message: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 },
    )
  }

  const idempotencyKey =
    req.headers.get('idempotency-key')?.trim() || parsed.data.idempotencyKey || undefined

  try {
    const result = await applyCatalogBatch(payload, auth.user, batchId, { idempotencyKey })
    return NextResponse.json(result.report, { status: result.status })
  } catch (err) {
    if (err instanceof CatalogServiceError) {
      return NextResponse.json(
        { error: err.code, message: err.message, details: err.details },
        { status: err.status },
      )
    }
    return NextResponse.json({ error: 'INTERNAL_ERROR', message: 'Failed to apply batch' }, { status: 500 })
  }
}
