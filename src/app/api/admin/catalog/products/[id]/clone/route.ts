import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { NextResponse } from 'next/server'

import { authorizeCatalogOwner, checkCatalogRateLimit } from '@/lib/catalog/catalogAuth'
import { CatalogServiceError, cloneProductAsDraft } from '@/lib/catalog/catalogImportService'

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
  const productId = Number.parseInt(id, 10)
  if (!Number.isInteger(productId) || productId <= 0) {
    return NextResponse.json({ error: 'INVALID_PRODUCT_ID', message: 'Invalid product id' }, { status: 400 })
  }

  try {
    const cloned = await cloneProductAsDraft(payload, auth.user, productId)
    return NextResponse.json(cloned, { status: 201 })
  } catch (err) {
    if (err instanceof CatalogServiceError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json({ error: 'INTERNAL_ERROR', message: 'Failed to clone product' }, { status: 500 })
  }
}
