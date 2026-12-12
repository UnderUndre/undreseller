import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { NextResponse } from 'next/server'
import { z } from 'zod'

import { authorizeCatalogOwner, checkCatalogRateLimit } from '@/lib/catalog/catalogAuth'
import { planCatalogImport } from '@/lib/catalog/catalogImportService'
import {
  buildCopyWeeklyHoursPlan,
  buildHolidayExceptionsPlan,
  buildWeekdayTemplatePlan,
  WEEKDAY_TEMPLATES,
  type WeekdayTemplateId,
} from '@/lib/catalog/scheduleService'

const scheduleActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('copy_hours'),
    sourceResourceId: z.number().int().positive(),
    targetResourceIds: z.array(z.number().int().positive()).min(1).max(50),
  }),
  z.object({
    action: z.literal('apply_template'),
    resourceIds: z.array(z.number().int().positive()).min(1).max(50),
    templateId: z.enum(['mon_fri_9_18', 'mon_sat_10_20', 'tue_sun_10_19', 'daily_9_21']),
    breakStartTime: z.string().optional(),
    breakEndTime: z.string().optional(),
  }),
  z.object({
    action: z.literal('import_holidays'),
    resourceIds: z.array(z.number().int().positive()).min(1).max(50),
    holidays: z
      .array(
        z.object({
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          isClosed: z.boolean().optional(),
          startTime: z.string().optional(),
          endTime: z.string().optional(),
        }),
      )
      .min(1)
      .max(200),
  }),
])

export async function GET(req: Request): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const auth = await authorizeCatalogOwner(req, payload)
  if (!auth.ok) return auth.response

  const rl = checkCatalogRateLimit(auth.user.id, 'read')
  if (rl) return rl

  const [resourcesRes, productsRes] = await Promise.all([
    payload.find({ collection: 'resources', limit: 200, depth: 0, overrideAccess: true }),
    payload.find({
      collection: 'products',
      limit: 500,
      depth: 0,
      draft: true,
      overrideAccess: true,
    }),
  ])

  const resources = (resourcesRes.docs as unknown as Array<Record<string, unknown>>).map((r) => ({
    id: Number(r.id),
    name: String(r.name ?? ''),
    active: Boolean(r.active),
  }))

  const products = (productsRes.docs as unknown as Array<Record<string, unknown>>).map((p) => ({
    id: Number(p.id),
    title: String(p.title ?? ''),
    slug: String(p.slug ?? ''),
    priceInUSD: typeof p.priceInUSD === 'number' ? p.priceInUSD : null,
    bookable: Boolean(p.bookable),
    addOn: Boolean(p.addOn),
    durationMin: typeof p.durationMin === 'number' ? p.durationMin : null,
    bufferBeforeMin: typeof p.bufferBeforeMin === 'number' ? p.bufferBeforeMin : 0,
    bufferAfterMin: typeof p.bufferAfterMin === 'number' ? p.bufferAfterMin : 0,
    paymentMode: String(p.paymentMode ?? 'NONE'),
    depositAmount: typeof p.depositAmount === 'number' ? p.depositAmount : null,
    cancellationCutoffHours: typeof p.cancellationCutoffHours === 'number' ? p.cancellationCutoffHours : 3,
    status: String(p._status ?? 'draft'),
  }))

  return NextResponse.json(
    {
      resources,
      products,
      templates: Object.entries(WEEKDAY_TEMPLATES).map(([id, t]) => ({ id, ...t })),
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function POST(req: Request): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const auth = await authorizeCatalogOwner(req, payload)
  if (!auth.ok) return auth.response

  const rl = checkCatalogRateLimit(auth.user.id, 'mutating')
  if (rl) return rl

  let bodyObj: unknown
  try {
    bodyObj = await req.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON', message: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = scheduleActionSchema.safeParse(bodyObj)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'VALIDATION_FAILED', message: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 },
    )
  }

  const data = parsed.data
  let plan
  if (data.action === 'copy_hours') {
    plan = await buildCopyWeeklyHoursPlan(payload, data.sourceResourceId, data.targetResourceIds)
  } else if (data.action === 'apply_template') {
    plan = buildWeekdayTemplatePlan(
      data.resourceIds,
      data.templateId as WeekdayTemplateId,
      data.breakStartTime && data.breakEndTime
        ? { startTime: data.breakStartTime, endTime: data.breakEndTime }
        : undefined,
    )
  } else {
    plan = buildHolidayExceptionsPlan(data.resourceIds, data.holidays)
  }

  const report = await planCatalogImport(payload, auth.user, plan, { source: 'bulk_edit' })
  return NextResponse.json(report, { status: 200 })
}
