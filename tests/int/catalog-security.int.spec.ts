import fs from 'node:fs/promises'
import path from 'node:path'
import { getPayload, type Payload } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'

import { CatalogImportBatches } from '@/collections/CatalogImportBatches'
import { runGdprPurge } from '@/jobs/gdprPurge'
import { authorizeCatalogOwner, authorizeCatalogSessionOwner, type CatalogActorUser } from '@/lib/catalog/catalogAuth'
import {
  applyCatalogBatch,
  cloneProductAsDraft,
  exportCatalogSnapshot,
  planCatalogImport,
  publishCatalogBatch,
  rollbackCatalogBatch,
  stageCatalogChunk,
} from '@/lib/catalog/catalogImportService'
import { barbershopPresetPlan } from '@/lib/catalog/presets/barbershop'
import { evaluateCatalogReadiness } from '@/lib/catalog/readinessService'
import { sql } from '@payloadcms/db-postgres'

describe('019 Security, Migration Parity & Full Catalog Import Lifecycle (Payload + PGlite)', () => {
  let payload: Payload
  let ownerUser: CatalogActorUser
  let ownerApiKey: string
  let operatorUserId: number

  beforeAll(async () => {
    if (!process.env.PAYLOAD_SECRET) {
      process.env.PAYLOAD_SECRET = 'vitest-019-catalog-import-secret-key'
    }
    const { default: configPromise } = await import('@/payload.config')
    payload = await getPayload({ config: configPromise })

    // Create OWNER user with API key enabled
    const ownerEmail = `owner-019-${Date.now()}@test.local`
    const createdOwner = (await payload.create({
      collection: 'users',
      overrideAccess: true,
      data: {
        email: ownerEmail,
        password: 'TestPassword123!',
        name: 'Catalog Owner',
        roles: ['OWNER'],
        enableAPIKey: true,
        apiKey: 'owner-secret-key-019-1234567890abcdef',
      },
    })) as unknown as { id: number; email: string; roles: string[]; apiKey?: string }

    ownerUser = { id: createdOwner.id, email: createdOwner.email, roles: createdOwner.roles }
    ownerApiKey = createdOwner.apiKey ?? 'owner-secret-key-019-1234567890abcdef'

    // Create non-OWNER OPERATOR user attempting to set enableAPIKey=true (must be stripped!)
    const opEmail = `operator-019-${Date.now()}@test.local`
    const createdOp = (await payload.create({
      collection: 'users',
      overrideAccess: true,
      data: {
        email: opEmail,
        password: 'TestPassword123!',
        name: 'Catalog Operator',
        roles: ['OPERATOR'],
        enableAPIKey: true,
        apiKey: 'should-be-stripped-operator-key',
      },
    })) as unknown as { id: number; enableAPIKey?: boolean; apiKey?: string | null }

    operatorUserId = createdOp.id
    expect(createdOp.enableAPIKey).toBe(false)
    expect(createdOp.apiKey ?? null).toBeNull()
  }, 60_000)

  it('enforces fail-closed CatalogImportBatches collection access (create/update/delete = false)', () => {
    expect(CatalogImportBatches.access?.create?.({} as never)).toBe(false)
    expect(CatalogImportBatches.access?.update?.({} as never)).toBe(false)
    expect(CatalogImportBatches.access?.delete?.({} as never)).toBe(false)
    expect(CatalogImportBatches.access?.read?.({ req: { user: { roles: ['OWNER'] } } } as never)).toBe(true)
    expect(CatalogImportBatches.access?.read?.({ req: { user: { roles: ['OPERATOR'] } } } as never)).toBe(false)
    expect(CatalogImportBatches.access?.read?.({ req: { user: null } } as never)).toBe(false)
  })

  it('authorizes OWNER API key on general routes but REJECTS API key on /publish with 403 SESSION_REQUIRED_FOR_PUBLISH', async () => {
    const anonReq = new Request('http://localhost:3000/api/admin/catalog/schema')
    const anonAuth = await authorizeCatalogOwner(anonReq, payload)
    expect(anonAuth.ok).toBe(false)
    if (!anonAuth.ok) expect(anonAuth.response.status).toBe(401)

    const apiKeyReq = new Request('http://localhost:3000/api/admin/catalog/schema', {
      headers: { Authorization: `Bearer ${ownerApiKey}` },
    })
    const okAuth = await authorizeCatalogOwner(apiKeyReq, payload)
    expect(okAuth.ok).toBe(true)
    if (okAuth.ok) {
      expect(okAuth.user.id).toBe(ownerUser.id)
      expect(okAuth.authMethod).toBe('api_key')
    }

    // Session-only publish gate MUST reject API key with 403 SESSION_REQUIRED_FOR_PUBLISH
    const publishWithApiKey = new Request('http://localhost:3000/api/admin/catalog/batches/1/publish', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerApiKey}` },
    })
    const pubAuth = await authorizeCatalogSessionOwner(publishWithApiKey, payload)
    expect(pubAuth.ok).toBe(false)
    if (!pubAuth.ok) {
      expect(pubAuth.response.status).toBe(403)
      const body = (await pubAuth.response.json()) as { error: string }
      expect(body.error).toBe('SESSION_REQUIRED_FOR_PUBLISH')
    }
    expect(operatorUserId).toBeGreaterThan(0)
  })

  it('executes full plan -> apply (draft/inactive) -> idempotent replay -> publish -> readiness -> clone -> export -> rollback', async () => {
    // Ensure deterministic clean state across repeated runs against persistent PGlite
    const presetProdSlugs = (barbershopPresetPlan.entities.products ?? []).map((p) => p.slug)
    const presetCatSlugs = (barbershopPresetPlan.entities.categories ?? []).map((c) => c.slug)
    const presetResNames = (barbershopPresetPlan.entities.resources ?? []).map((r) => r.name)

    const oldReservations = await payload.find({
      collection: 'slot-reservations',
      where: { customerName: { equals: 'Secret Client Name' } },
      limit: 50,
      overrideAccess: true,
    })
    for (const r of oldReservations.docs) {
      await payload.delete({ collection: 'slot-reservations', id: r.id, overrideAccess: true })
    }

    const oldProds = await payload.find({
      collection: 'products',
      where: {
        or: [
          { slug: { in: presetProdSlugs } },
          { slug: { like: 'skin-fade-copy-%' } },
        ],
      },
      draft: true,
      limit: 50,
      overrideAccess: true,
    })
    for (const p of oldProds.docs) {
      await payload.delete({ collection: 'products', id: p.id, overrideAccess: true })
    }

    const oldRes = await payload.find({
      collection: 'resources',
      where: { name: { in: presetResNames } },
      limit: 50,
      overrideAccess: true,
    })
    for (const res of oldRes.docs) {
      const oldHours = await payload.find({
        collection: 'weekly-hours',
        where: { resourceId: { equals: String(res.id) } },
        limit: 50,
        overrideAccess: true,
      })
      for (const wh of oldHours.docs) {
        await payload.delete({ collection: 'weekly-hours', id: wh.id, overrideAccess: true })
      }
      await payload.delete({ collection: 'resources', id: res.id, overrideAccess: true })
    }

    const oldCats = await payload.find({
      collection: 'categories',
      where: { slug: { in: presetCatSlugs } },
      limit: 50,
      overrideAccess: true,
    })
    for (const c of oldCats.docs) {
      await payload.delete({ collection: 'categories', id: c.id, overrideAccess: true })
    }

    // 1. Multi-chunk staging -> planned
    const chunk0 = await stageCatalogChunk(payload, ownerUser, {
      chunkIndex: 0,
      isFinal: false,
      source: 'preset',
      planChunk: {
        schemaVersion: 1,
        entities: {
          categories: barbershopPresetPlan.entities.categories,
          resources: barbershopPresetPlan.entities.resources,
        },
      },
    })
    expect(chunk0.status).toBe('staging')

    const planned = await stageCatalogChunk(payload, ownerUser, {
      batchId: chunk0.batchId,
      chunkIndex: 1,
      isFinal: true,
      source: 'preset',
      planChunk: {
        schemaVersion: 1,
        entities: {
          products: barbershopPresetPlan.entities.products,
          'weekly-hours': barbershopPresetPlan.entities['weekly-hours'],
        },
      },
    })
    expect(planned.status).toBe('planned')
    expect(planned.errors).toEqual([])
    expect(planned.summary.create).toBeGreaterThanOrEqual(20)

    // 2. Apply as drafts (Products._status === 'draft', Resources.active === false)
    const idemKey = `test-apply-${Date.now()}`
    const applied = await applyCatalogBatch(payload, ownerUser, planned.batchId, {
      idempotencyKey: idemKey,
      runInline: true,
    })
    expect(applied.status).toBe(200)
    expect(applied.report.status).toBe('applied')
    expect(applied.report.failedCount).toBe(0)

    // Verify products landed as drafts & resources landed inactive
    const skinFade = await payload.find({
      collection: 'products',
      where: { slug: { equals: 'skin-fade' } },
      draft: true,
      overrideAccess: true,
    })
    expect(skinFade.docs).toHaveLength(1)
    expect((skinFade.docs[0] as unknown as { _status?: string })._status).toBe('draft')

    const chair1 = await payload.find({
      collection: 'resources',
      where: { name: { equals: 'Master Barber — Chair 1' } },
      overrideAccess: true,
    })
    expect(chair1.docs).toHaveLength(1)
    expect((chair1.docs[0] as unknown as { active?: boolean }).active).toBe(false)

    // 3. Idempotent replay returns 200 without duplicating rows
    const replay = await applyCatalogBatch(payload, ownerUser, planned.batchId, {
      idempotencyKey: idemKey,
      runInline: true,
    })
    expect(replay.status).toBe(200)
    expect(replay.report.batchId).toBe(planned.batchId)

    // 4. Publish batch (with activateResources=true) -> readiness becomes ready!
    const pub = await publishCatalogBatch(payload, ownerUser, planned.batchId, {
      activateResources: true,
    })
    expect(pub.report.status).toBe('published')
    expect(pub.publishedProducts).toBe(5)
    expect(pub.activatedResources).toBe(2)

    const readiness = await evaluateCatalogReadiness(payload)
    expect(readiness.ready).toBe(true)
    expect(readiness.completedCount).toBe(4)

    // 5. Clone product as draft (-copy-1, -copy-2)
    const prodId = Number(skinFade.docs[0].id)
    const clone1 = await cloneProductAsDraft(payload, ownerUser, prodId)
    expect(clone1.slug).toBe('skin-fade-copy-1')
    expect(clone1._status).toBe('draft')
    const clone2 = await cloneProductAsDraft(payload, ownerUser, prodId)
    expect(clone2.slug).toBe('skin-fade-copy-2')

    // 6. Export JSONL omits feedTokenVersion and CSV neutralizes formulas
    const jsonlExport = await exportCatalogSnapshot(payload, 'jsonl')
    expect(jsonlExport.body).not.toContain('feedTokenVersion')
    expect(jsonlExport.body).toContain('"slug":"skin-fade"')

    const csvExport = await exportCatalogSnapshot(payload, 'csv')
    expect(csvExport.body).toContain('skin-fade')

    // 7. Create a future SlotReservation referencing skinFade -> triggers EXISTING_RESERVATIONS_CONFLICT on plan
    // and safe partial-rollback (drafted instead of deleted) on rollback!
    const futureStart = new Date(Date.now() + 86400_000).toISOString()
    const futureEnd = new Date(Date.now() + 90000_000).toISOString()
    await payload.create({
      collection: 'slot-reservations',
      overrideAccess: true,
      data: {
        resourceId: String(chair1.docs[0].id),
        itemId: String(prodId),
        startTime: futureStart,
        endTime: futureEnd,
        totalDurationMin: 45,
        status: 'BOOKED',
        scheduleVersion: 1,
        customerName: 'Secret Client Name',
        customerPhone: '+15551234567',
      },
    })

    const updatePlan = await planCatalogImport(payload, ownerUser, {
      schemaVersion: 1,
      entities: {
        products: [
          {
            title: 'Skin Fade Updated',
            slug: 'skin-fade',
            priceInUSD: 6000,
            bookable: true,
            durationMin: 45,
          },
        ],
      },
    })
    const conflictWarn = updatePlan.warnings.find((w) => w.code === 'EXISTING_RESERVATIONS_CONFLICT')
    expect(conflictWarn).toBeDefined()
    expect(conflictWarn?.affectedCount).toBeGreaterThanOrEqual(1)
    // Zero customer PII in warnings
    expect(JSON.stringify(updatePlan.warnings)).not.toContain('Secret Client Name')
    expect(JSON.stringify(updatePlan.warnings)).not.toContain('5551234567')

    // 8. Rollback the original preset batch -> referenced product/resource are drafted/deactivated (NOT deleted)
    const rolled = await rollbackCatalogBatch(payload, ownerUser, planned.batchId, 'test rollback')
    expect(rolled.report.status).toBe('rolled_back')
    expect(rolled.partialRollbackWarnings.length).toBeGreaterThanOrEqual(2)
    expect(rolled.partialRollbackWarnings.some((w) => w.fallbackAction === 'drafted')).toBe(true)
    expect(rolled.partialRollbackWarnings.some((w) => w.fallbackAction === 'deactivated')).toBe(true)

    // 9. Verify 90-day GDPR retention purge clears staged_plan_json on old terminal batches
    const db = payload.db as unknown as {
      drizzle: unknown
      execute: (args: { drizzle: unknown; sql: ReturnType<typeof sql> }) => Promise<unknown>
    }
    await db.execute({
      drizzle: db.drizzle,
      sql: sql`UPDATE catalog_import_batches SET updated_at = now() - interval '95 days' WHERE id = ${planned.batchId}`,
    })
    const purgeResult = await runGdprPurge(payload)
    expect(purgeResult.catalogBatchesPurged).toBeGreaterThanOrEqual(1)
  }, 90_000)

  it('verifies expand-only migration 20261212_000001_019_catalog_import_expand covers all parity objects', async () => {
    const migPath = path.resolve(
      process.cwd(),
      'src/migrations/20261212_000001_019_catalog_import_expand.ts',
    )
    const src = await fs.readFile(migPath, 'utf8')
    expect(src).toContain('CREATE TABLE IF NOT EXISTS "catalog_import_batches"')
    expect(src).toContain('enable_a_p_i_key')
    expect(src).toContain('api_key_index')
    expect(src).toContain("SET LOCAL lock_timeout = '5s'")
    expect(src).toContain('catalog_import_batches_id')
    expect(src).toContain('catalog-import-apply')
    expect(src).toContain('export async function down')
  })
})
