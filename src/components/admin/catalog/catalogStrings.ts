import enLocale from '@/i18n/locales/en.json'
import ruLocale from '@/i18n/locales/ru.json'

export type CatalogLocale = 'en' | 'ru'

type CatalogDict = {
  title: string
  subtitle: string
  downloadTemplate: string
  exportJsonl: string
  exportCsv: string
  tabs: {
    import: string
    batches: string
    presets: string
    schedule: string
    bulk: string
  }
  wizard: {
    uploadLabel: string
    uploadHint: string
    presetLabel: string
    priceUnitLabel: string
    priceUnitMajor: string
    priceUnitMinor: string
    previewTitle: string
    runDryRun: string
    planning: string
    applyDrafts: string
    applying: string
    reset: string
    noFileYet: string
  }
  batch: {
    historyTitle: string
    emptyHistory: string
    refresh: string
    publishAll: string
    publishing: string
    activateResources: string
    activateMemberships: string
    rollback: string
    rollingBack: string
    confirmRollback: string
    cancel: string
    warningsTitle: string
    errorsTitle: string
  }
  presets: {
    title: string
    subtitle: string
    stageDrafts: string
    staging: string
  }
  schedule: {
    copyTitle: string
    templateTitle: string
    holidaysTitle: string
    sourceResource: string
    targetResources: string
    runPlan: string
  }
  bulk: {
    title: string
    subtitle: string
    priceAdjustPercent: string
    applyAdjustment: string
    stageChanges: string
  }
  readiness: {
    title: string
    readyBadge: string
    blockedBadge: string
    openImport: string
    openBooking: string
    shopTimezone: string
    publishedBookable: string
    activeResourceHours: string
    validDeposits: string
  }
  clone: {
    button: string
    cloning: string
    error: string
  }
}

export function detectCatalogLocale(): CatalogLocale {
  if (typeof document !== 'undefined') {
    const htmlLang = document.documentElement.lang?.toLowerCase() ?? ''
    if (htmlLang.startsWith('ru')) return 'ru'
  }
  if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('ru')) {
    return 'ru'
  }
  return 'en'
}

export function getCatalogStrings(locale: CatalogLocale): CatalogDict {
  const dict = locale === 'ru' ? ruLocale : enLocale
  return (dict as unknown as { catalogImport: CatalogDict }).catalogImport
}
