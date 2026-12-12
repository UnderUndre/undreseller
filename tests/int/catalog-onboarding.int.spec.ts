import { describe, expect, it } from 'vitest'

import { buildPresetMapping } from '@/components/admin/catalog/ColumnMapper'
import { validateCatalogImportPlan } from '@/lib/catalog/planValidator'
import { getCatalogPreset, listCatalogPresets } from '@/lib/catalog/presets'
import { buildHolidayExceptionsPlan, buildWeekdayTemplatePlan } from '@/lib/catalog/scheduleService'

describe('019 Deterministic Onboarding Presets, Schedule Builders & Column Presets', () => {
  it('validates both Wave 1 starter presets (barbershop & beauty-salon) with zero errors', () => {
    const list = listCatalogPresets()
    expect(list.map((p) => p.id)).toEqual(['barbershop', 'beauty-salon'])

    for (const meta of list) {
      const full = getCatalogPreset(meta.id)
      expect(full).not.toBeNull()
      const result = validateCatalogImportPlan(full!.plan)
      expect(result.valid, `Preset ${meta.id} errors: ${JSON.stringify(result.errors)}`).toBe(true)
      expect(result.errors).toEqual([])
      expect(result.totalRows).toBeGreaterThanOrEqual(15)
    }
  })

  it('compiles weekday templates and holiday exceptions into valid CatalogImportPlans', () => {
    const tplPlan = buildWeekdayTemplatePlan([1, 2], 'mon_sat_10_20', {
      startTime: '14:00',
      endTime: '14:30',
    })
    const tplCheck = validateCatalogImportPlan(tplPlan)
    expect(tplCheck.valid).toBe(true)
    expect(tplCheck.totalRows).toBe(12)

    const holidayPlan = buildHolidayExceptionsPlan([1, 2], [
      { date: '2027-01-01', isClosed: true },
      { date: '2027-12-31', isClosed: false, startTime: '10:00', endTime: '15:00' },
    ])
    const holCheck = validateCatalogImportPlan(holidayPlan)
    expect(holCheck.valid).toBe(true)
    expect(holCheck.totalRows).toBe(4)
  })

  it('maps Fresha, Square, and YCLIENTS headers accurately', () => {
    const fresha = buildPresetMapping(
      ['Service Name', 'Category Name', 'Retail Price', 'Duration (min)', 'Description'],
      'fresha',
    )
    expect(fresha.mapping.title).toBe('Service Name')
    expect(fresha.mapping.priceInUSD).toBe('Retail Price')

    const square = buildPresetMapping(
      ['Item Name', 'Category', 'Price', 'Service Duration', 'Description'],
      'square',
    )
    expect(square.mapping.title).toBe('Item Name')
    expect(square.mapping.durationMin).toBe('Service Duration')

    const yclients = buildPresetMapping(
      ['Название', 'Категория', 'Цена', 'Длительность', 'Комментарий'],
      'yclients',
    )
    expect(yclients.mapping.title).toBe('Название')
    expect(yclients.mapping.category).toBe('Категория')
    expect(yclients.mapping.priceInUSD).toBe('Цена')
  })
})
