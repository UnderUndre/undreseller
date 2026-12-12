'use client'

import React, { useEffect, useState } from 'react'

import { BatchReviewPanel } from './BatchReviewPanel'
import { BulkPriceEditor } from './BulkPriceEditor'
import { detectCatalogLocale, getCatalogStrings, type CatalogLocale } from './catalogStrings'
import { PresetLoader } from './PresetLoader'
import { ScheduleToolsPanel } from './ScheduleToolsPanel'
import { SpreadsheetWizard } from './SpreadsheetWizard'

type TabId = 'import' | 'batches' | 'presets' | 'schedule' | 'bulk'

export const CatalogImportView: React.FC = () => {
  const [locale, setLocale] = useState<CatalogLocale>('en')
  const [activeTab, setActiveTab] = useState<TabId>('import')
  const [refreshToken, setRefreshToken] = useState(0)

  useEffect(() => {
    setLocale(detectCatalogLocale())
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab') as TabId | null
      if (tabParam && ['import', 'batches', 'presets', 'schedule', 'bulk'].includes(tabParam)) {
        setActiveTab(tabParam)
      }
    }
  }, [])

  const t = getCatalogStrings(locale)

  function handleBatchCreated() {
    setRefreshToken((n) => n + 1)
  }

  const tabs: Array<{ id: TabId; label: string }> = [
    { id: 'import', label: t.tabs.import },
    { id: 'batches', label: t.tabs.batches },
    { id: 'presets', label: t.tabs.presets },
    { id: 'schedule', label: t.tabs.schedule },
    { id: 'bulk', label: t.tabs.bulk },
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6">
      <header className="flex flex-col gap-4 border-b border-zinc-200 pb-5 dark:border-zinc-800 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            {t.title}
          </h1>
          <p className="mt-1 text-xs text-zinc-500">{t.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/admin/catalog/template.xlsx"
            className="rounded border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            {t.downloadTemplate}
          </a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- file download endpoint, not a page */}
          <a
            href="/api/admin/catalog/export?format=jsonl"
            className="rounded border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            {t.exportJsonl}
          </a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- file download endpoint, not a page */}
          <a
            href="/api/admin/catalog/export?format=csv"
            className="rounded border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            {t.exportCsv}
          </a>
          <button
            type="button"
            onClick={() => setLocale((prev) => (prev === 'ru' ? 'en' : 'ru'))}
            className="rounded border border-zinc-300 px-2.5 py-1.5 font-mono text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            {locale.toUpperCase()}
          </button>
        </div>
      </header>

      <nav
        aria-label="Catalog onboarding sections"
        className="flex flex-wrap gap-1 border-b border-zinc-200 dark:border-zinc-800"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                active
                  ? 'border-zinc-900 text-zinc-900 dark:border-zinc-100 dark:text-zinc-100'
                  : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </nav>

      <section>
        {activeTab === 'import' && (
          <SpreadsheetWizard
            locale={locale}
            onBatchCreated={() => {
              handleBatchCreated()
            }}
          />
        )}
        {activeTab === 'batches' && (
          <BatchReviewPanel locale={locale} refreshToken={refreshToken} />
        )}
        {activeTab === 'presets' && (
          <PresetLoader
            locale={locale}
            onBatchCreated={() => {
              handleBatchCreated()
              setActiveTab('batches')
            }}
          />
        )}
        {activeTab === 'schedule' && (
          <ScheduleToolsPanel
            locale={locale}
            onBatchCreated={() => {
              handleBatchCreated()
              setActiveTab('batches')
            }}
          />
        )}
        {activeTab === 'bulk' && (
          <BulkPriceEditor
            locale={locale}
            onBatchCreated={() => {
              handleBatchCreated()
              setActiveTab('batches')
            }}
          />
        )}
      </section>
    </div>
  )
}
