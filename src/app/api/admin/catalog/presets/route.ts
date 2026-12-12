import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { NextResponse } from 'next/server'
import { z } from 'zod'

import { authorizeCatalogOwner, checkCatalogRateLimit } from '@/lib/catalog/catalogAuth'
import { applyCatalogBatch, planCatalogImport } from '@/lib/catalog/catalogImportService'
import { getCatalogPreset, listCatalogPresets } from '@/lib/catalog/presets'

const applyPresetBodySchema = z.object({
  presetId: z.string().min(1).max(64),
  mode: z.enum(['plan', 'apply']).optional().default('plan'),
  idempotencyKey: z.string().min(1).max(128).optional(),
})

export async function GET(req: Request): Promise<NextResponse> {
  const payload = await getPayload({ config: configPromise })
  const auth = await authorizeCatalogOwner(req, payload)
  if (!auth.ok) return auth.response

  const rl = checkCatalogRateLimit(auth.user.id, 'read')
  if (rl) return rl

  return NextResponse.json({ presets: listCatalogPresets() }, { status: 200 })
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

  const parsed = applyPresetBodySchema.safeParse(bodyObj)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'VALIDATION_FAILED', message: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 },
    )
  }

  const preset = getCatalogPreset(parsed.data.presetId)
  if (!preset) {
    return NextResponse.json(
      { error: 'PRESET_NOT_FOUND', message: `Unknown preset "${parsed.data.presetId}"` },
      { status: 404 },
    )
  }

  const planned = await planCatalogImport(payload, auth.user, preset.plan, { source: 'preset' })
  if (parsed.data.mode === 'plan') {
    return NextResponse.json(planned, { status: 200 })
  }

  const applied = await applyCatalogBatch(payload, auth.user, planned.batchId, {
    idempotencyKey: parsed.data.idempotencyKey,
  })
  return NextResponse.json(applied.report, { status: applied.status })
}
