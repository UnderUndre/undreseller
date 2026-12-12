import type { Payload } from 'payload'

import type {
  AvailabilityExceptionImportRow,
  CatalogImportPlan,
  WeeklyHourImportRow,
} from './types'

export type WeekdayTemplateId = 'mon_fri_9_18' | 'mon_sat_10_20' | 'tue_sun_10_19' | 'daily_9_21'

export const WEEKDAY_TEMPLATES: Record<
  WeekdayTemplateId,
  { labelEn: string; labelRu: string; weekdays: number[]; startTime: string; endTime: string }
> = {
  mon_fri_9_18: {
    labelEn: 'Mon–Fri, 09:00–18:00',
    labelRu: 'Пн–Пт, 09:00–18:00',
    weekdays: [1, 2, 3, 4, 5],
    startTime: '09:00',
    endTime: '18:00',
  },
  mon_sat_10_20: {
    labelEn: 'Mon–Sat, 10:00–20:00',
    labelRu: 'Пн–Сб, 10:00–20:00',
    weekdays: [1, 2, 3, 4, 5, 6],
    startTime: '10:00',
    endTime: '20:00',
  },
  tue_sun_10_19: {
    labelEn: 'Tue–Sun, 10:00–19:00',
    labelRu: 'Вт–Вс, 10:00–19:00',
    weekdays: [2, 3, 4, 5, 6, 7],
    startTime: '10:00',
    endTime: '19:00',
  },
  daily_9_21: {
    labelEn: 'Daily (Mon–Sun), 09:00–21:00',
    labelRu: 'Ежедневно (Пн–Вс), 09:00–21:00',
    weekdays: [1, 2, 3, 4, 5, 6, 7],
    startTime: '09:00',
    endTime: '21:00',
  },
}

/**
 * Compile a "Copy WeeklyHours from Resource A to Target Resources" action into
 * a canonical `CatalogImportPlan` v1 routed through `catalogImportService`.
 */
export async function buildCopyWeeklyHoursPlan(
  payload: Payload,
  sourceResourceId: number,
  targetResourceIds: number[],
): Promise<CatalogImportPlan> {
  const sourceHours = await payload.find({
    collection: 'weekly-hours',
    where: { resourceId: { equals: sourceResourceId } },
    limit: 100,
    depth: 0,
    overrideAccess: true,
  })

  const rows: WeeklyHourImportRow[] = []
  for (const targetId of targetResourceIds) {
    if (targetId === sourceResourceId) continue
    for (const h of sourceHours.docs as unknown as Array<Record<string, unknown>>) {
      rows.push({
        resourceId: targetId,
        weekday: Number(h.weekday),
        startMin: Number(h.startMin),
        endMin: Number(h.endMin),
        ...(typeof h.breakStartMin === 'number' ? { breakStartMin: h.breakStartMin } : {}),
        ...(typeof h.breakEndMin === 'number' ? { breakEndMin: h.breakEndMin } : {}),
      })
    }
  }

  return {
    schemaVersion: 1,
    source: 'bulk_edit',
    entities: {
      'weekly-hours': rows,
    },
  }
}

/**
 * Compile a preset weekday template for one or more resources into a `CatalogImportPlan` v1.
 */
export function buildWeekdayTemplatePlan(
  resourceIds: number[],
  templateId: WeekdayTemplateId,
  breakWindow?: { startTime: string; endTime: string },
): CatalogImportPlan {
  const tpl = WEEKDAY_TEMPLATES[templateId]
  const rows: WeeklyHourImportRow[] = []

  for (const resourceId of resourceIds) {
    for (const weekday of tpl.weekdays) {
      rows.push({
        resourceId,
        weekday,
        startTime: tpl.startTime,
        endTime: tpl.endTime,
        ...(breakWindow
          ? { breakStartTime: breakWindow.startTime, breakEndTime: breakWindow.endTime }
          : {}),
      })
    }
  }

  return {
    schemaVersion: 1,
    source: 'bulk_edit',
    entities: {
      'weekly-hours': rows,
    },
  }
}

/**
 * Compile a list of holiday dates (`YYYY-MM-DD`) into closed `AvailabilityExceptions`
 * across selected resources via `CatalogImportPlan` v1.
 */
export function buildHolidayExceptionsPlan(
  resourceIds: number[],
  holidays: Array<{ date: string; isClosed?: boolean; startTime?: string; endTime?: string }>,
): CatalogImportPlan {
  const rows: AvailabilityExceptionImportRow[] = []

  for (const resourceId of resourceIds) {
    for (const h of holidays) {
      const isClosed = h.isClosed ?? true
      rows.push({
        resourceId,
        date: h.date.trim(),
        isClosed,
        ...(!isClosed ? { startTime: h.startTime, endTime: h.endTime } : {}),
      })
    }
  }

  return {
    schemaVersion: 1,
    source: 'bulk_edit',
    entities: {
      'availability-exceptions': rows,
    },
  }
}
