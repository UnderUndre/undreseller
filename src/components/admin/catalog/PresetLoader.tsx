'use client'

import React, { useEffect, useState } from 'react'

import type { CatalogBatchReport } from '@/lib/catalog/types'

import type { CatalogLocale } from './catalogStrings'
import { getCatalogStrings } from './catalogStrings'

interface PresetItem {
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
}

interface PresetLoaderProps {
  locale: CatalogLocale
  onBatchCreated: (report: CatalogBatchReport) => void
}

export const PresetLoader: React.FC<PresetLoaderProps> = ({ locale, onBatchCreated }) => {
  const t = getCatalogStrings(locale)
  const [presets, setPresets] = useState<PresetItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/admin/catalog/presets', { cache: 'no-store' })
        if (res.ok) {
          const data = (await res.json()) as { presets: PresetItem[] }
          setPresets(data.presets ?? [])
        }
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  async function handleStagePreset(presetId: string) {
    setBusyId(presetId)
    setError(null)
    setMessage(null)
    try {
      // eslint-disable-next-line react-hooks/purity -- idempotency key minted in the click handler, not during render
      const idempotencyKey = `preset-${presetId}-${Date.now()}`
      const res = await fetch('/api/admin/catalog/presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ presetId, mode: 'apply', idempotencyKey }),
      })
      const data = (await res.json()) as CatalogBatchReport & { message?: string; error?: string }
      if (!res.ok) {
        setError(data.message || data.error || 'Failed to stage starter preset')
        return
      }
      setMessage(
        `Starter preset "${presetId}" staged as draft batch #${data.batchId}. Review and publish in the Batches tab.`,
      )
      onBatchCreated(data)
    } catch {
      setError('Network error while staging preset.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t.presets.title}</h3>
        <p className="mt-0.5 text-xs text-zinc-500">{t.presets.subtitle}</p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      )}
      {message && (
        <div
          role="status"
          className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
        >
          {message}
        </div>
      )}

      {loading ? (
        <p className="text-xs text-zinc-500">Loading starter packs…</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {presets.map((p) => (
            <div
              key={p.id}
              className="flex flex-col justify-between rounded-md border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950"
            >
              <div>
                <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {locale === 'ru' ? p.nameRu : p.nameEn}
                </h4>
                <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                  {locale === 'ru' ? p.descriptionRu : p.descriptionEn}
                </p>
                <dl className="mt-4 grid grid-cols-2 gap-2 border-t border-zinc-200 pt-3 text-xs tabular-nums dark:border-zinc-800">
                  <div>
                    <dt className="text-zinc-500">Categories</dt>
                    <dd className="font-medium text-zinc-900 dark:text-zinc-100">{p.counts.categories}</dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Resources</dt>
                    <dd className="font-medium text-zinc-900 dark:text-zinc-100">{p.counts.resources}</dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Services</dt>
                    <dd className="font-medium text-zinc-900 dark:text-zinc-100">{p.counts.products}</dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Weekly Hours</dt>
                    <dd className="font-medium text-zinc-900 dark:text-zinc-100">{p.counts.weeklyHours}</dd>
                  </div>
                </dl>
              </div>
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void handleStagePreset(p.id)}
                className="mt-5 w-full rounded bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                {busyId === p.id ? t.presets.staging : t.presets.stageDrafts}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
