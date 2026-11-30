import type { Payload } from 'payload'
import { sql } from '@payloadcms/db-postgres'

import type { PlanRules } from '@/collections/PlanVersions'

/**
 * Plan service (spec 016 FR-1601/1602/1603): validation + write-once
 * versioning. Every edit of an active plan creates a NEW immutable
 * PlanVersion (Stripe Price is immutable, research D7) — sold memberships
 * ride on their sold version forever.
 */

export const MAX_PLANS_PER_INSTANCE = 50
export const MAX_ACTIVE_PLANS_PER_CLIENT = 10

export interface PlanConfigInput {
  visitsCount?: number | null
  kind: 'visits' | 'discount'
  grantSource: 'package' | 'subscription'
  title: string
  description?: string
  priceMinor: number
  currency?: string
  interval?: 'month' | 'week' | 'year'
  discountPercent?: number | null
  discountFixedMinor?: number | null
  serviceIds?: string[]
  productIds?: string[]
  ownerRole?: 'owner' | 'performer'
  performerId?: number | null
  rules?: Partial<PlanRules>
}

const DEFAULT_RULES: PlanRules = {
  rolloverMax: 1,
  expiryDays: 90,
  minTermMonths: 0,
  pauseAllowed: true,
  noticePeriodDays: 30,
  noShowBurnsVisit: true,
  refundRestoresCredit: true,
  discountAppliesFromPeriod: 2,
}

export class PlanError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export function validatePlanConfig(input: PlanConfigInput): { rules: PlanRules } {
  // Veto cell (FR-1602 / Via Negativa §1.3.1): discount + package = abuse
  // magnet; visits-forward without commitment is fine (a package), discount
  // without commitment is not.
  if (input.kind === 'discount' && input.grantSource === 'package') {
    throw new PlanError('DISCOUNT_PACKAGE_INVALID', 422, 'discount plans must be subscription-backed')
  }
  if (!Number.isInteger(input.priceMinor) || input.priceMinor < 0) {
    throw new PlanError('VALIDATION_FAILED', 422, 'priceMinor must be a non-negative integer')
  }
  if (input.kind === 'visits' && (!Number.isInteger(input.visitsCount) || (input.visitsCount as number) <= 0)) {
    throw new PlanError('VALIDATION_FAILED', 422, 'visits plans require visitsCount ≥ 1 (units per package/period)')
  }
  const rules: PlanRules = { ...DEFAULT_RULES, ...(input.rules ?? {}) }
  if (input.kind === 'discount') {
    const hasPercent = input.discountPercent !== null && input.discountPercent !== undefined
    const hasFixed = input.discountFixedMinor !== null && input.discountFixedMinor !== undefined
    if (hasPercent === hasFixed) {
      throw new PlanError('VALIDATION_FAILED', 422, 'discount requires exactly one of discountPercent / discountFixedMinor')
    }
    if (hasPercent && (input.discountPercent as number) <= 0) {
      throw new PlanError('VALIDATION_FAILED', 422, 'discountPercent must be positive')
    }
    if (hasPercent && (input.discountPercent as number) > 100) {
      throw new PlanError('VALIDATION_FAILED', 422, 'discountPercent must not exceed 100')
    }
    if (hasFixed && (input.discountFixedMinor as number) <= 0) {
      throw new PlanError('VALIDATION_FAILED', 422, 'discountFixedMinor must be positive')
    }
    if (rules.minTermMonths < 1) {
      throw new PlanError('VALIDATION_FAILED', 422, 'discount plans require minTermMonths ≥ 1 (FR-1602)')
    }
  }
  if (rules.noticePeriodDays < 0 || rules.noticePeriodDays > 60) {
    throw new PlanError('VALIDATION_FAILED', 422, 'noticePeriodDays must be within [0..60] (FR-1614)')
  }
  if (!Number.isInteger(rules.discountAppliesFromPeriod) || rules.discountAppliesFromPeriod < 1) {
    throw new PlanError('VALIDATION_FAILED', 422, 'discountAppliesFromPeriod must be ≥ 1 (FR-1613)')
  }
  return { rules }
}

async function planCount(payload: Payload): Promise<number> {
  const docs = await payload.count({ collection: 'membership-plans', overrideAccess: true })
  return docs.totalDocs
}

/** Creates a plan with its first immutable version (v1). Owner-surface only. */
export async function createPlan(payload: Payload, input: PlanConfigInput): Promise<{ planId: number; versionId: number }> {
  const { rules } = validatePlanConfig(input)
  if ((await planCount(payload)) >= MAX_PLANS_PER_INSTANCE) {
    throw new PlanError('PLAN_LIMIT_REACHED', 422, `instance cap is ${MAX_PLANS_PER_INSTANCE} plans (DoS guard)`)
  }
  const plan = await payload.create({
    collection: 'membership-plans',
    data: {
      kind: input.kind,
      grantSource: input.grantSource,
      active: false,
      ownerRole: input.ownerRole ?? 'owner',
      performerId: input.performerId ?? null,
      title: input.title,
      description: input.description ?? null,
    },
    overrideAccess: true,
  })
  const version = await payload.create({
    collection: 'plan-versions',
    data: {
      plan: plan.id,
      version: 1,
      visitsCount: input.visitsCount ?? null,
      priceMinor: input.priceMinor,
      currency: input.currency ?? 'USD',
      interval: input.interval ?? null,
      discountPercent: input.discountPercent ?? null,
      discountFixedMinor: input.discountFixedMinor ?? null,
      services: (input.serviceIds ?? []).map(Number),
      products: (input.productIds ?? []).map(Number),
      rules: { ...rules } as unknown as Record<string, unknown>,
      stripePriceId: null,
    },
    overrideAccess: true,
  })
  await payload.update({
    collection: 'membership-plans',
    id: plan.id,
    data: { currentVersion: version.id },
    overrideAccess: true,
  })
  return { planId: Number(plan.id), versionId: Number(version.id) }
}

/**
 * Edit = a NEW version (write-once canon). The plan keeps riding until the
 * owner activates the new version; memberships stay on their sold version.
 */
export async function updatePlan(
  payload: Payload,
  planId: number,
  input: PlanConfigInput,
): Promise<{ versionId: number; versionNumber: number }> {
  const { rules } = validatePlanConfig(input)
  const db: any = payload.db
  // Get max version for this plan (parameterized by plan_id)
  const maxVersionRes = await db.drizzle.execute(sql`
    SELECT COALESCE(MAX(version), 0) AS max_version
    FROM plan_versions WHERE plan = ${planId}`)
  const currentVersionNumber = Number(maxVersionRes.rows?.[0]?.max_version ?? 0)
  const version = await payload.create({
    collection: 'plan-versions',
    data: {
      plan: planId,
      version: currentVersionNumber + 1,
      visitsCount: input.visitsCount ?? null,
      priceMinor: input.priceMinor,
      currency: input.currency ?? 'USD',
      interval: input.interval ?? null,
      discountPercent: input.discountPercent ?? null,
      discountFixedMinor: input.discountFixedMinor ?? null,
      services: (input.serviceIds ?? []).map(Number),
      products: (input.productIds ?? []).map(Number),
      rules: { ...rules } as unknown as Record<string, unknown>,
      stripePriceId: null,
    },
    overrideAccess: true,
  })
  await payload.update({
    collection: 'membership-plans',
    id: planId,
    data: { currentVersion: version.id, title: input.title, description: input.description ?? null },
    overrideAccess: true,
  })
  return { versionId: Number(version.id), versionNumber: currentVersionNumber + 1 }
}

export async function setActiveVersion(payload: Payload, planId: number, versionId: number): Promise<void> {
  const plan = await payload.update({
    collection: 'membership-plans',
    id: planId,
    data: { currentVersion: versionId, active: true },
    overrideAccess: true,
  })
  void plan
}
