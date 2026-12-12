import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { NextResponse } from 'next/server'

import { authorizeCatalogSessionOwner, checkCatalogRateLimit } from '@/lib/catalog/catalogAuth'
import { CatalogServiceError, publishCatalogBatch } from '@/lib/catalog/catalogImportService'
import { publishBatchRequestSchema } from '@/lib/catalog/schemas'

/**
 * Publish staged drafts in a catalog import batch.
 * Strictly requires a human OWNER browser session cookie (`payload-token`) —
 * API keys are rejected with HTTP 403 `SESSION_REQUIRED_FOR_PUBLISH`.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const auth = await authorizeCatalogSessionOwner(req, payload)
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

  const parsed = publishBatchRequestSchema.safeParse(bodyObj)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'VALIDATION_FAILED', message: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 },
    )
  }

  try {
    const result = await publishCatalogBatch(payload, auth.user, batchId, {
      activateResources: parsed.data.activateResources,
      activateMembershipPlans: parsed.data.activateMembershipPlans,
    })
    return NextResponse.json(result, { status: 200 })
  } catch (err) {
    if (err instanceof CatalogServiceError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json({ error: 'INTERNAL_ERROR', message: 'Failed to publish batch' }, { status: 500 })
  }
}
