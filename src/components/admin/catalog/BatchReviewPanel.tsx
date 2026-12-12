'use client'

import React, { useCallback, useEffect, useState } from 'react'

import type { CatalogBatchReport, PartialRollbackWarning } from '@/lib/catalog/types'

import type { CatalogLocale } from './catalogStrings'
import { getCatalogStrings } from './catalogStrings'

interface BatchReviewPanelProps {
  locale: CatalogLocale
  refreshToken: number
  onCatalogMutated?: () => void
}

export const BatchReviewPanel: React.FC<BatchReviewPanelProps> = ({
  locale,
  refreshToken,
  onCatalogMutated,
}) => {
  const t = getCatalogStrings(locale)
  const [batches, setBatches] = useState<CatalogBatchReport[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null)
  const [busyBatchId, setBusyBatchId] = useState<number | null>(null)
  const [confirmRollbackId, setConfirmRollbackId] = useState<number | null>(null)
  const [activateResources, setActivateResources] = useState(true)
  const [activateMemberships, setActivateMemberships] = useState(false)

  const loadBatches = useCallback(async () => {
    setErrorMsg(null)
    try {
      const res = await fetch('/api/admin/catalog/batches?limit=30', { cache: 'no-store' })
      if (!res.ok) {
        setErrorMsg('Could not load batch history.')
        return
      }
      const data = (await res.json()) as { docs: CatalogBatchReport[] }
      setBatches(data.docs ?? [])
    } catch {
      setErrorMsg('Network error loading batch history.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBatches()
  }, [loadBatches, refreshToken])

  // Poll while any batch is applying or rolling_back
  useEffect(() => {
    const hasInFlight = batches.some(
      (b) => b.status === 'applying' || b.status === 'rolling_back',
    )
    if (!hasInFlight) return
    const timer = setInterval(() => {
      void loadBatches()
    }, 2500)
    return () => clearInterval(timer)
  }, [batches, loadBatches])

  async function handleApply(batchId: number) {
    setBusyBatchId(batchId)
    setErrorMsg(null)
    setNoticeMsg(null)
    try {
      const idempotencyKey = `ui-apply-${batchId}-${Date.now()}`
      const res = await fetch(`/api/admin/catalog/batches/${batchId}/apply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({ idempotencyKey }),
      })
      const data = (await res.json()) as { message?: string; error?: string }
      if (!res.ok) {
        setErrorMsg(data.message || data.error || 'Apply failed')
        return
      }
      setNoticeMsg(`Batch #${batchId} staged as drafts.`)
      await loadBatches()
      onCatalogMutated?.()
    } finally {
      setBusyBatchId(null)
    }
  }

  async function handlePublish(batchId: number) {
    setBusyBatchId(batchId)
    setErrorMsg(null)
    setNoticeMsg(null)
    try {
      const res = await fetch(`/api/admin/catalog/batches/${batchId}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activateResources,
          activateMembershipPlans: activateMemberships,
        }),
      })
      const data = (await res.json()) as {
        publishedProducts?: number
        activatedResources?: number
        message?: string
        error?: string
      }
      if (!res.ok) {
        setErrorMsg(data.message || data.error || 'Publish failed')
        return
      }
      setNoticeMsg(
        `Batch #${batchId} published: ${data.publishedProducts ?? 0} service(s), ${data.activatedResources ?? 0} resource(s) activated.`,
      )
      await loadBatches()
      onCatalogMutated?.()
    } finally {
      setBusyBatchId(null)
    }
  }

  async function handleRollback(batchId: number) {
    setBusyBatchId(batchId)
    setErrorMsg(null)
    setNoticeMsg(null)
    try {
      const res = await fetch(`/api/admin/catalog/batches/${batchId}/rollback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Owner initiated rollback from Admin UI' }),
      })
      const data = (await res.json()) as {
        revertedCount?: number
        partialRollbackWarnings?: PartialRollbackWarning[]
        message?: string
        error?: string
      }
      if (!res.ok) {
        setErrorMsg(data.message || data.error || 'Rollback failed')
        return
      }
      const warnSuffix =
        data.partialRollbackWarnings && data.partialRollbackWarnings.length > 0
          ? ` (${data.partialRollbackWarnings.length} referenced item(s) drafted/deactivated instead of deleted)`
          : ''
      setNoticeMsg(`Batch #${batchId} rolled back: ${data.revertedCount ?? 0} item(s) reverted.${warnSuffix}`)
      setConfirmRollbackId(null)
      await loadBatches()
      onCatalogMutated?.()
    } finally {
      setBusyBatchId(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          {t.batch.historyTitle}
        </h3>
        <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-700 dark:text-zinc-300">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={activateResources}
              onChange={(e) => setActivateResources(e.target.checked)}
            />
            {t.batch.activateResources}
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={activateMemberships}
              onChange={(e) => setActivateMemberships(e.target.checked)}
            />
            {t.batch.activateMemberships}
          </label>
          <button
            type="button"
            onClick={() => void loadBatches()}
            className="rounded border border-zinc-300 px-2.5 py-1 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
          >
            {t.batch.refresh}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {errorMsg}
        </div>
      )}

      {noticeMsg && (
        <div
          role="status"
          className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
        >
          {noticeMsg}
        </div>
      )}

      {loading ? (
        <p className="text-xs text-zinc-500">Loading batches…</p>
      ) : batches.length === 0 ? (
        <div className="rounded-md border border-zinc-200 bg-white p-6 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950">
          {t.batch.emptyHistory}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-zinc-200 dark:border-zinc-800">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
                <th className="px-3 py-2.5 font-medium">ID</th>
                <th className="px-3 py-2.5 font-medium">Source</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium text-right">Rows</th>
                <th className="px-3 py-2.5 font-medium text-right">Created / Updated / Errors</th>
                <th className="px-3 py-2.5 font-medium">Warnings</th>
                <th className="px-3 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 bg-white dark:divide-zinc-800 dark:bg-zinc-950">
              {batches.map((b) => {
                const isBusy = busyBatchId === b.batchId
                const canApply = b.status === 'planned' && b.errors.length === 0
                const canPublish = b.status === 'applied' || b.status === 'partial'
                const canRollback =
                  b.status === 'applied' || b.status === 'partial' || b.status === 'published'
                const conflictCount = b.warnings.filter(
                  (w) => w.code === 'EXISTING_RESERVATIONS_CONFLICT',
                ).length

                return (
                  <tr key={b.batchId}>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                      #{b.batchId}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-zinc-600 dark:text-zinc-400">
                      {b.source}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-zinc-900 dark:text-zinc-100">
                      {b.status}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-zinc-700 dark:text-zinc-300">
                      {b.processedRows}/{b.totalRows}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      <span className="text-emerald-700 dark:text-emerald-400">+{b.createdCount}</span>
                      {' / '}
                      <span className="text-blue-700 dark:text-blue-400">~{b.updatedCount}</span>
                      {' / '}
                      <span className={b.failedCount > 0 ? 'text-red-700 dark:text-red-400' : 'text-zinc-500'}>
                        !{b.failedCount}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-zinc-600 dark:text-zinc-400">
                      {conflictCount > 0 ? (
                        <span className="font-medium text-amber-700 dark:text-amber-400">
                          {conflictCount} reservation conflict(s)
                        </span>
                      ) : b.warnings.length > 0 ? (
                        `${b.warnings.length} note(s)`
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="flex justify-end gap-2">
                        {canApply && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleApply(b.batchId)}
                            className="rounded bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
                          >
                            Apply
                          </button>
                        )}
                        {canPublish && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handlePublish(b.batchId)}
                            className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                          >
                            {isBusy ? t.batch.publishing : t.batch.publishAll}
                          </button>
                        )}
                        {canRollback &&
                          (confirmRollbackId === b.batchId ? (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleRollback(b.batchId)}
                                className="rounded bg-red-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-50"
                              >
                                {isBusy ? t.batch.rollingBack : t.batch.confirmRollback}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRollbackId(null)}
                                className="rounded border border-zinc-300 px-2 py-1 text-xs dark:border-zinc-700"
                              >
                                {t.batch.cancel}
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmRollbackId(b.batchId)}
                              className="rounded border border-red-300 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950/30"
                            >
                              {t.batch.rollback}
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
