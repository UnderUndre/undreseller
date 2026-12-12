'use client'

import React, { useEffect, useState } from 'react'

import type { CatalogBatchReport, CatalogImportPlan } from '@/lib/catalog/types'

import type { CatalogLocale } from './catalogStrings'
import { getCatalogStrings } from './catalogStrings'

interface EditableProductRow {
  id: number
  title: string
  slug: string
  priceInUSD: number | null
  bookable: boolean
  addOn: boolean
  durationMin: number | null
  bufferBeforeMin: number
  bufferAfterMin: number
  paymentMode: string
  depositAmount: number | null
  cancellationCutoffHours: number
  status: string
}

interface BulkPriceEditorProps {
  locale: CatalogLocale
  onBatchCreated: (report: CatalogBatchReport) => void
}

export const BulkPriceEditor: React.FC<BulkPriceEditorProps> = ({
  locale,
  onBatchCreated,
}) => {
  const t = getCatalogStrings(locale)
  const [rows, setRows] = useState<EditableProductRow[]>([])
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [loading, setLoading] = useState(true)
  const [percentDelta, setPercentDelta] = useState('10')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/admin/catalog/schedule', { cache: 'no-store' })
        if (res.ok) {
          const data = (await res.json()) as { products: EditableProductRow[] }
          setRows(data.products ?? [])
        }
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  function toggleRow(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  function updateRowField<K extends keyof EditableProductRow>(
    id: number,
    field: K,
    value: EditableProductRow[K],
  ) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [field]: value } : r)))
    if (!selectedIds.includes(id)) {
      setSelectedIds((prev) => [...prev, id])
    }
  }

  function applyPercentAdjustment() {
    const pct = Number.parseFloat(percentDelta)
    if (!Number.isFinite(pct) || selectedIds.length === 0) return
    const multiplier = 1 + pct / 100
    setRows((prev) =>
      prev.map((r) => {
        if (!selectedIds.includes(r.id) || r.priceInUSD === null) return r
        const nextPrice = Math.max(0, Math.round(r.priceInUSD * multiplier))
        return { ...r, priceInUSD: nextPrice }
      }),
    )
  }

  async function handleStageBulkChanges() {
    if (selectedIds.length === 0) return
    setBusy(true)
    setError(null)
    setNotice(null)

    const targetRows = rows.filter((r) => selectedIds.includes(r.id))
    const plan: CatalogImportPlan = {
      schemaVersion: 1,
      source: 'bulk_edit',
      priceUnit: 'minor_cents',
      entities: {
        products: targetRows.map((r) => ({
          title: r.title,
          slug: r.slug,
          priceInUSD: r.priceInUSD,
          priceUnit: 'minor_cents',
          bookable: r.bookable,
          addOn: r.addOn,
          durationMin: r.durationMin,
          bufferBeforeMin: r.bufferBeforeMin,
          bufferAfterMin: r.bufferAfterMin,
          paymentMode: r.paymentMode,
          depositAmount: r.paymentMode === 'DEPOSIT' ? r.depositAmount : undefined,
          cancellationCutoffHours: r.cancellationCutoffHours,
        })),
      },
    }

    try {
      const res = await fetch('/api/admin/catalog/plan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Catalog-Source': 'bulk_edit',
        },
        body: JSON.stringify(plan),
      })
      const data = (await res.json()) as CatalogBatchReport & { message?: string; error?: string }
      if (!res.ok) {
        setError(data.message || data.error || 'Bulk edit planning failed')
        return
      }
      setNotice(
        `Bulk edit planned as Batch #${data.batchId} (${data.summary.update} updates, ${data.errors.length} errors). Apply & publish in the Batches tab.`,
      )
      onBatchCreated(data)
    } catch {
      setError('Network error while staging bulk edit.')
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <p className="text-xs text-zinc-500">Loading services…</p>

  if (rows.length === 0) {
    return (
      <div className="rounded-md border border-zinc-200 bg-white p-6 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950">
        No services in catalog yet.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t.bulk.title}</h3>
          <p className="mt-0.5 text-xs text-zinc-500">{t.bulk.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400">
            {t.bulk.priceAdjustPercent}
            <input
              type="number"
              value={percentDelta}
              onChange={(e) => setPercentDelta(e.target.value)}
              className="w-16 rounded border border-zinc-300 bg-white px-2 py-1 text-right text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
            />
            %
          </label>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={applyPercentAdjustment}
            className="rounded border border-zinc-300 px-2.5 py-1 text-xs font-medium hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
          >
            {t.bulk.applyAdjustment}
          </button>
          <button
            type="button"
            disabled={busy || selectedIds.length === 0}
            onClick={() => void handleStageBulkChanges()}
            className="rounded bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {t.bulk.stageChanges} ({selectedIds.length})
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
        >
          {notice}
        </div>
      )}

      <div className="overflow-x-auto rounded-md border border-zinc-200 dark:border-zinc-800">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
              <th className="px-3 py-2">
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={selectedIds.length === rows.length && rows.length > 0}
                  onChange={(e) =>
                    setSelectedIds(e.target.checked ? rows.map((r) => r.id) : [])
                  }
                />
              </th>
              <th className="px-3 py-2 font-medium">Service</th>
              <th className="px-3 py-2 font-medium text-right">Price (USD)</th>
              <th className="px-3 py-2 font-medium text-right">Duration (min)</th>
              <th className="px-3 py-2 font-medium text-right">Buffer After</th>
              <th className="px-3 py-2 font-medium">Payment Mode</th>
              <th className="px-3 py-2 font-medium text-right">Deposit (USD)</th>
              <th className="px-3 py-2 font-medium text-right">Cutoff (h)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 bg-white dark:divide-zinc-800 dark:bg-zinc-950">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label={`Select ${r.title}`}
                    checked={selectedIds.includes(r.id)}
                    onChange={() => toggleRow(r.id)}
                  />
                </td>
                <td className="px-3 py-2">
                  <div className="font-medium text-zinc-900 dark:text-zinc-100">{r.title}</div>
                  <div className="font-mono text-[11px] text-zinc-500">{r.slug}</div>
                </td>
                <td className="px-3 py-2 text-right">
                  <input
                    type="number"
                    step="0.50"
                    min="0"
                    value={r.priceInUSD !== null ? (r.priceInUSD / 100).toFixed(2) : ''}
                    onChange={(e) => {
                      const val = Number.parseFloat(e.target.value)
                      updateRowField(r.id, 'priceInUSD', Number.isFinite(val) ? Math.round(val * 100) : null)
                    }}
                    className="w-20 rounded border border-zinc-300 bg-white px-2 py-1 text-right tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </td>
                <td className="px-3 py-2 text-right">
                  <input
                    type="number"
                    min="0"
                    max="1440"
                    value={r.durationMin ?? ''}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10)
                      updateRowField(r.id, 'durationMin', Number.isFinite(val) ? val : null)
                    }}
                    className="w-16 rounded border border-zinc-300 bg-white px-2 py-1 text-right tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </td>
                <td className="px-3 py-2 text-right">
                  <input
                    type="number"
                    min="0"
                    max="240"
                    value={r.bufferAfterMin}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10)
                      updateRowField(r.id, 'bufferAfterMin', Number.isFinite(val) ? val : 0)
                    }}
                    className="w-16 rounded border border-zinc-300 bg-white px-2 py-1 text-right tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </td>
                <td className="px-3 py-2">
                  <select
                    value={r.paymentMode}
                    onChange={(e) => updateRowField(r.id, 'paymentMode', e.target.value)}
                    className="rounded border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                  >
                    <option value="NONE">NONE</option>
                    <option value="FULL_PREPAYMENT">FULL_PREPAYMENT</option>
                    <option value="DEPOSIT">DEPOSIT</option>
                  </select>
                </td>
                <td className="px-3 py-2 text-right">
                  <input
                    type="number"
                    step="0.50"
                    min="0"
                    disabled={r.paymentMode !== 'DEPOSIT'}
                    value={r.depositAmount !== null ? (r.depositAmount / 100).toFixed(2) : ''}
                    onChange={(e) => {
                      const val = Number.parseFloat(e.target.value)
                      updateRowField(
                        r.id,
                        'depositAmount',
                        Number.isFinite(val) ? Math.round(val * 100) : null,
                      )
                    }}
                    className="w-20 rounded border border-zinc-300 bg-white px-2 py-1 text-right tabular-nums disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </td>
                <td className="px-3 py-2 text-right">
                  <input
                    type="number"
                    min="0"
                    max="168"
                    value={r.cancellationCutoffHours}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10)
                      updateRowField(r.id, 'cancellationCutoffHours', Number.isFinite(val) ? val : 3)
                    }}
                    className="w-16 rounded border border-zinc-300 bg-white px-2 py-1 text-right tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
