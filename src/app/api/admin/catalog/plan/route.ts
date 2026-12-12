import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { NextResponse } from 'next/server'

import { authorizeCatalogOwner, checkCatalogRateLimit } from '@/lib/catalog/catalogAuth'
import {
  CatalogServiceError,
  parseIncomingPlanPayload,
  planCatalogImport,
  stageCatalogChunk,
} from '@/lib/catalog/catalogImportService'
import {
  CATALOG_IMPORT_SOURCE_OPTIONS,
  MAX_CATALOG_PAYLOAD_BYTES,
  type CatalogImportSource,
} from '@/lib/catalog/types'

export async function POST(req: Request): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const auth = await authorizeCatalogOwner(req, payload)
  if (!auth.ok) return auth.response

  const rl = checkCatalogRateLimit(auth.user.id, 'mutating')
  if (rl) return rl

  const contentLength = Number(req.headers.get('content-length') ?? 0)
  if (contentLength > MAX_CATALOG_PAYLOAD_BYTES) {
    return NextResponse.json(
      { error: 'BATCH_LIMIT_EXCEEDED', message: 'Payload exceeds 5 MB limit' },
      { status: 413 },
    )
  }

  const rawText = await req.text()
  const contentType = req.headers.get('content-type') ?? 'application/json'
  const sourceHeader = req.headers.get('x-catalog-source')?.trim() as CatalogImportSource | undefined
  const source: CatalogImportSource =
    sourceHeader && CATALOG_IMPORT_SOURCE_OPTIONS.includes(sourceHeader) ? sourceHeader : 'jsonl'

  try {
    const planPayload = parseIncomingPlanPayload(rawText, contentType, source)

    const chunkIndexHeader = req.headers.get('x-chunk-index')
    if (chunkIndexHeader !== null) {
      const chunkIndex = Number.parseInt(chunkIndexHeader, 10)
      const isFinal = (req.headers.get('x-chunk-final') ?? 'false').toLowerCase() === 'true'
      const batchIdHeader = req.headers.get('x-batch-id')
      const batchId = batchIdHeader ? Number.parseInt(batchIdHeader, 10) : undefined
      if (batchIdHeader && (!Number.isInteger(batchId) || (batchId ?? 0) <= 0)) {
        return NextResponse.json(
          { error: 'INVALID_CHUNK_SEQUENCE', message: 'X-Batch-Id must be a positive integer' },
          { status: 400 },
        )
      }

      const report = await stageCatalogChunk(payload, auth.user, {
        batchId,
        chunkIndex,
        isFinal,
        source: planPayload.source ?? source,
        planChunk: planPayload,
      })

      return NextResponse.json(report, { status: isFinal ? 200 : 202 })
    }

    const report = await planCatalogImport(payload, auth.user, planPayload, {
      source: planPayload.source ?? source,
    })

    return NextResponse.json(report, { status: 200 })
  } catch (err) {
    if (err instanceof CatalogServiceError) {
      return NextResponse.json(
        { error: err.code, message: err.message, details: err.details },
        { status: err.status },
      )
    }
    return NextResponse.json(
      { error: 'INTERNAL_ERROR', message: 'Failed to plan catalog import' },
      { status: 500 },
    )
  }
}
