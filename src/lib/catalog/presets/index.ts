import type { CatalogImportPlan } from '../types'
import { barbershopPresetPlan } from './barbershop'
import { beautySalonPresetPlan } from './beautySalon'

export interface CatalogPresetMeta {
  id: 'barbershop' | 'beauty-salon'
  nameEn: string
  nameRu: string
  descriptionEn: string
  descriptionRu: string
  counts: {
    categories: number
    resources: number
    products: number
    weeklyHours: number
  }
  plan: CatalogImportPlan
}

const PRESETS: readonly CatalogPresetMeta[] = [
  {
    id: 'barbershop',
    nameEn: 'Barbershop Starter',
    nameRu: 'Барбершоп — стартовый набор',
    descriptionEn:
      '3 categories, 2 barber chairs, 5 bookable services (including deposit & add-on), and 6-day schedules.',
    descriptionRu:
      '3 категории, 2 кресла барберов, 5 услуг (включая депозит и доп. услугу) и расписание на 6 дней.',
    counts: {
      categories: barbershopPresetPlan.entities.categories?.length ?? 0,
      resources: barbershopPresetPlan.entities.resources?.length ?? 0,
      products: barbershopPresetPlan.entities.products?.length ?? 0,
      weeklyHours: barbershopPresetPlan.entities['weekly-hours']?.length ?? 0,
    },
    plan: barbershopPresetPlan,
  },
  {
    id: 'beauty-salon',
    nameEn: 'Beauty Salon Starter',
    nameRu: 'Салон красоты — стартовый набор',
    descriptionEn:
      '3 categories, 2 specialists, 5 services (hair, manicure, brows, keratin add-on), and weekly hours.',
    descriptionRu:
      '3 категории, 2 мастера, 5 услуг (волосы, маникюр, брови, уход-дополнение) и расписание.',
    counts: {
      categories: beautySalonPresetPlan.entities.categories?.length ?? 0,
      resources: beautySalonPresetPlan.entities.resources?.length ?? 0,
      products: beautySalonPresetPlan.entities.products?.length ?? 0,
      weeklyHours: beautySalonPresetPlan.entities['weekly-hours']?.length ?? 0,
    },
    plan: beautySalonPresetPlan,
  },
] as const

export function listCatalogPresets(): Array<Omit<CatalogPresetMeta, 'plan'>> {
  return PRESETS.map(({ plan: _plan, ...meta }) => meta)
}

export function getCatalogPreset(id: string): CatalogPresetMeta | null {
  return PRESETS.find((p) => p.id === id) ?? null
}
