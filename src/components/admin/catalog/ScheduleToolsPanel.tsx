'use client'

import React, { useEffect, useState } from 'react'

import type { CatalogBatchReport } from '@/lib/catalog/types'

import type { CatalogLocale } from './catalogStrings'
import { getCatalogStrings } from './catalogStrings'

interface ResourceRow {
  id: number
  name: string
  active: boolean
}

interface TemplateOption {
  id: 'mon_fri_9_18' | 'mon_sat_10_20' | 'tue_sun_10_19' | 'daily_9_21'
  labelEn: string
  labelRu: string
}

interface ScheduleToolsPanelProps {
  locale: CatalogLocale
  onBatchCreated: (report: CatalogBatchReport) => void
}

export const ScheduleToolsPanel: React.FC<ScheduleToolsPanelProps> = ({
  locale,
  onBatchCreated,
}) => {
  const t = getCatalogStrings(locale)
  const [resources, setResources] = useState<ResourceRow[]>([])
  const [templates, setTemplates] = useState<TemplateOption[]>([])
  const [loading, setLoading] = useState(true)

  const [sourceResId, setSourceResId] = useState<number>(0)
  const [selectedTargets, setSelectedTargets] = useState<number[]>([])
  const [templateId, setTemplateId] = useState<TemplateOption['id']>('mon_sat_10_20')
  const [holidayDatesText, setHolidayDatesText] = useState('2027-01-01\n2027-12-25')

  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/admin/catalog/schedule', { cache: 'no-store' })
        if (res.ok) {
          const data = (await res.json()) as {
            resources: ResourceRow[]
            templates: TemplateOption[]
          }
          setResources(data.resources ?? [])
          setTemplates(data.templates ?? [])
          if (data.resources?.[0]) setSourceResId(data.resources[0].id)
        }
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  function toggleTarget(id: number) {
    setSelectedTargets((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  async function submitScheduleAction(body: Record<string, unknown>) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch('/api/admin/catalog/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = (await res.json()) as CatalogBatchReport & { message?: string; error?: string }
      if (!res.ok) {
        setError(data.message || data.error || 'Failed to plan schedule update')
        return
      }
      setNotice(
        `Schedule update planned as Batch #${data.batchId} (${data.summary.create} create, ${data.summary.update} update). Apply in the Batches tab.`,
      )
      onBatchCreated(data)
    } catch {
      setError('Network error planning schedule update.')
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <p className="text-xs text-zinc-500">Loading resources…</p>

  if (resources.length === 0) {
    return (
      <div className="rounded-md border border-zinc-200 bg-white p-6 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950">
        No resources exist yet. Load a Starter Preset or create a Resource first.
      </div>
    )
  }

  return (
    <div className="space-y-6">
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

      {/* Target Resources selector shared across schedule operations */}
      <div className="rounded-md border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
        <p className="mb-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
          {t.schedule.targetResources}
        </p>
        <div className="flex flex-wrap gap-3">
          {resources.map((r) => (
            <label
              key={r.id}
              className="inline-flex items-center gap-1.5 rounded border border-zinc-200 px-2.5 py-1.5 text-xs dark:border-zinc-700"
            >
              <input
                type="checkbox"
                checked={selectedTargets.includes(r.id)}
                onChange={() => toggleTarget(r.id)}
              />
              <span>{r.name}</span>
              <span className="text-zinc-400">({r.active ? 'active' : 'inactive'})</span>
            </label>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Copy WeeklyHours */}
        <div className="flex flex-col justify-between rounded-md border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="space-y-3">
            <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {t.schedule.copyTitle}
            </h4>
            <div>
              <label
                htmlFor="schedule-source-res"
                className="mb-1 block text-xs text-zinc-600 dark:text-zinc-400"
              >
                {t.schedule.sourceResource}
              </label>
              <select
                id="schedule-source-res"
                value={sourceResId}
                onChange={(e) => setSourceResId(Number(e.target.value))}
                className="w-full rounded border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                {resources.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            type="button"
            disabled={busy || selectedTargets.length === 0 || !sourceResId}
            onClick={() =>
              void submitScheduleAction({
                action: 'copy_hours',
                sourceResourceId: sourceResId,
                targetResourceIds: selectedTargets,
              })
            }
            className="mt-4 w-full rounded bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {t.schedule.runPlan}
          </button>
        </div>

        {/* Apply Weekday Template */}
        <div className="flex flex-col justify-between rounded-md border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="space-y-3">
            <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {t.schedule.templateTitle}
            </h4>
            <select
              aria-label="Weekday template"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value as TemplateOption['id'])}
              className="w-full rounded border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
            >
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {locale === 'ru' ? tpl.labelRu : tpl.labelEn}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={busy || selectedTargets.length === 0}
            onClick={() =>
              void submitScheduleAction({
                action: 'apply_template',
                resourceIds: selectedTargets,
                templateId,
              })
            }
            className="mt-4 w-full rounded bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {t.schedule.runPlan}
          </button>
        </div>

        {/* Holiday Exceptions */}
        <div className="flex flex-col justify-between rounded-md border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="space-y-2">
            <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {t.schedule.holidaysTitle}
            </h4>
            <textarea
              rows={4}
              aria-label="Holiday dates YYYY-MM-DD"
              value={holidayDatesText}
              onChange={(e) => setHolidayDatesText(e.target.value)}
              placeholder="2027-01-01"
              className="w-full rounded border border-zinc-300 bg-white p-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
            />
          </div>
          <button
            type="button"
            disabled={busy || selectedTargets.length === 0}
            onClick={() => {
              const dates = holidayDatesText
                .split(/[\r\n,]+/)
                .map((d) => d.trim())
                .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
              if (dates.length === 0) {
                setError('Enter at least one valid YYYY-MM-DD holiday date.')
                return
              }
              void submitScheduleAction({
                action: 'import_holidays',
                resourceIds: selectedTargets,
                holidays: dates.map((date) => ({ date, isClosed: true })),
              })
            }}
            className="mt-4 w-full rounded bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {t.schedule.runPlan}
          </button>
        </div>
      </div>
    </div>
  )
}
