import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { NextResponse } from 'next/server'

import { authorizeCatalogOwner, checkCatalogRateLimit } from '@/lib/catalog/catalogAuth'
import { generateCatalogTemplateXlsx } from '@/lib/catalog/xlsxTemplate'

export async function GET(req: Request): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const auth = await authorizeCatalogOwner(req, payload)
  if (!auth.ok) return auth.response

  const rl = checkCatalogRateLimit(auth.user.id, 'read')
  if (rl) return rl

  const [cats, shopSettings] = await Promise.all([
    payload.find({ collection: 'categories', limit: 200, depth: 0, overrideAccess: true }),
    payload.findGlobal({ slug: 'shop-settings', overrideAccess: true }).catch(() => null),
  ])

  const categorySlugs = (cats.docs as unknown as Array<{ slug?: string }>)
    .map((c) => c.slug)
    .filter((s): s is string => typeof s === 'string' && s.length > 0)

  const shopTimeZone = String((shopSettings as { timeZone?: string } | null)?.timeZone ?? 'UTC')
  const buffer = await generateCatalogTemplateXlsx({
    categorySlugs: categorySlugs.length > 0 ? categorySlugs : undefined,
    shopTimeZone,
  })

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="undreseller-catalog-template.xlsx"',
      'Cache-Control': 'no-store',
    },
  })
}
