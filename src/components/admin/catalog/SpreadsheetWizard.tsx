'use client'

import React, { useState } from 'react'

import { slugifyCatalogTitle } from '@/lib/catalog/slugify'
import type { CatalogBatchReport, CatalogImportPlan, PriceUnitMode } from '@/lib/catalog/types'

import {
  buildPresetMapping,
  ColumnMapper,
  EMPTY_MAPPING,
  type ColumnMappingState,
  type ColumnPresetId,
} from './ColumnMapper'
import type { CatalogLocale } from './catalogStrings'
import { getCatalogStrings } from './catalogStrings'

interface SpreadsheetWizardProps {
  locale: CatalogLocale
  onBatchCreated: (report: CatalogBatchReport) => void
}

function parseSimpleCsvClient(text: string): { headers: string[]; rows: Array<Record<string, string>> } {
  const cleaned = text.replace(/^\uFEFF/, '')
  const rowsRaw: string[][] = []
  let current: string[] = []
  let cell = ''
  let inQuotes = false

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i]
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cell += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      current.push(cell.trim())
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && cleaned[i + 1] === '\n') i++
      current.push(cell.trim())
      if (current.some((c) => c.length > 0)) rowsRaw.push(current)
      current = []
      cell = ''
    } else {
      cell += ch
    }
  }
  if (cell.length > 0 || current.length > 0) {
    current.push(cell.trim())
    if (current.some((c) => c.length > 0)) rowsRaw.push(current)
  }

  if (rowsRaw.length === 0) return { headers: [], rows: [] }
  const headers = rowsRaw[0].map((h, idx) => h || `Column ${idx + 1}`)
  const rows = rowsRaw.slice(1).map((cols) => {
    const obj: Record<string, string> = {}
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? ''
    })
    return obj
  })
  return { headers, rows }
}

function toBool(v: string | undefined, fallback: boolean): boolean {
  if (!v) return fallback
  const low = v.trim().toLowerCase()
  if (low === 'true' || low === '1' || low === 'yes' || low === 'да') return true
  if (low === 'false' || low === '0' || low === 'no' || low === 'нет') return false
  return fallback
}

function toInt(v: string | undefined): number | undefined {
  if (!v || !v.trim()) return undefined
  // Support "45 min" or "1h 30m"
  const hm = /^(\d+)\s*h(?:\s*(\d+)\s*m)?$/i.exec(v.trim())
  if (hm) {
    return Number.parseInt(hm[1], 10) * 60 + (hm[2] ? Number.parseInt(hm[2], 10) : 0)
  }
  const num = Number.parseFloat(v.replace(/[^0-9.-]/g, ''))
  return Number.isFinite(num) ? Math.round(num) : undefined
}

export const SpreadsheetWizard: React.FC<SpreadsheetWizardProps> = ({
  locale,
  onBatchCreated,
}) => {
  const t = getCatalogStrings(locale)
  const [fileName, setFileName] = useState<string | null>(null)
  const [sourceKind, setSourceKind] = useState<'csv' | 'xlsx' | 'jsonl'>('xlsx')
  const [rawJsonlText, setRawJsonlText] = useState<string | null>(null)
  const [headers, setHeaders] = useState<string[]>([])
  const [rows, setRows] = useState<Array<Record<string, string>>>([])
  const [preset, setPreset] = useState<ColumnPresetId>('template')
  const [priceUnit, setPriceUnit] = useState<PriceUnitMode>('major_usd')
  const [mapping, setMapping] = useState<ColumnMappingState>(EMPTY_MAPPING)

  const [planning, setPlanning] = useState(false)
  const [applying, setApplying] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [report, setReport] = useState<CatalogBatchReport | null>(null)

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setErrorMsg(null)
    setReport(null)
    const file = e.target.files?.[0]
    if (!file) return

    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('File exceeds 5 MB limit. Split into smaller batches.')
      return
    }

    setFileName(file.name)
    const lower = file.name.toLowerCase()

    try {
      if (lower.endsWith('.jsonl') || lower.endsWith('.ndjson') || lower.endsWith('.json')) {
        const text = await file.text()
        setSourceKind('jsonl')
        setRawJsonlText(text)
        setHeaders([])
        setRows([])
        return
      }

      if (lower.endsWith('.xlsx')) {
        const { parseXlsxInBrowser } = await import('./browserXlsxParser')
        const matrix = await parseXlsxInBrowser(file)
        if (!matrix || matrix.length < 2) {
          setErrorMsg('Spreadsheet must contain a header row and at least one data row.')
          return
        }
        const parsedHeaders = matrix[0].map((cell, idx) =>
          cell !== null && cell !== undefined && String(cell).trim()
            ? String(cell).trim()
            : `Column ${idx + 1}`,
        )
        const parsedRows = matrix.slice(1).reduce<Array<Record<string, string>>>((acc, r) => {
          const obj: Record<string, string> = {}
          let hasAny = false
          parsedHeaders.forEach((h, idx) => {
            const val = r[idx]
            const str = val === null || val === undefined ? '' : String(val).trim()
            if (str) hasAny = true
            obj[h] = str
          })
          if (hasAny) acc.push(obj)
          return acc
        }, [])
        setSourceKind('xlsx')
        setRawJsonlText(null)
        setHeaders(parsedHeaders)
        setRows(parsedRows)
        const auto = buildPresetMapping(parsedHeaders, 'template')
        setPreset('template')
        setPriceUnit(auto.recommendedPriceUnit)
        setMapping(auto.mapping)
        return
      }

      // Default CSV
      const text = await file.text()
      const parsed = parseSimpleCsvClient(text)
      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        setErrorMsg('CSV file contains no data rows.')
        return
      }
      setSourceKind('csv')
      setRawJsonlText(null)
      setHeaders(parsed.headers)
      setRows(parsed.rows)
      const auto = buildPresetMapping(parsed.headers, 'template')
      setPreset('template')
      setPriceUnit(auto.recommendedPriceUnit)
      setMapping(auto.mapping)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse file')
    }
  }

  function handlePresetChange(nextPreset: ColumnPresetId) {
    setPreset(nextPreset)
    if (nextPreset !== 'custom') {
      const built = buildPresetMapping(headers, nextPreset)
      setMapping(built.mapping)
      setPriceUnit(built.recommendedPriceUnit)
    }
  }

  function buildMappedPlan(): CatalogImportPlan {
    const categoriesMap = new Map<string, { title: string; slug: string }>()
    const products: NonNullable<CatalogImportPlan['entities']['products']> = []

    for (const row of rows) {
      const title = mapping.title ? (row[mapping.title] ?? '').trim() : ''
      if (!title) continue

      const catSlugs: string[] = []
      const catRaw = mapping.category ? (row[mapping.category] ?? '').trim() : ''
      if (catRaw) {
        for (const part of catRaw.split(/[;|]/)) {
          const cTitle = part.trim()
          if (!cTitle) continue
          const cSlug = slugifyCatalogTitle(cTitle)
          if (cSlug) {
            catSlugs.push(cSlug)
            if (!categoriesMap.has(cSlug)) categoriesMap.set(cSlug, { title: cTitle, slug: cSlug })
          }
        }
      }

      products.push({
        title,
        slug: mapping.slug && row[mapping.slug]?.trim() ? row[mapping.slug].trim() : undefined,
        categorySlugs: catSlugs.length > 0 ? catSlugs : undefined,
        priceInUSD: mapping.priceInUSD ? row[mapping.priceInUSD] : undefined,
        priceUnit,
        bookable: mapping.bookable ? toBool(row[mapping.bookable], true) : true,
        addOn: mapping.addOn ? toBool(row[mapping.addOn], false) : false,
        durationMin: mapping.durationMin ? toInt(row[mapping.durationMin]) : 45,
        bufferBeforeMin: mapping.bufferBeforeMin ? toInt(row[mapping.bufferBeforeMin]) : 0,
        bufferAfterMin: mapping.bufferAfterMin ? toInt(row[mapping.bufferAfterMin]) : 0,
        paymentMode: mapping.paymentMode ? row[mapping.paymentMode] || 'NONE' : 'NONE',
        depositAmount:
          mapping.depositAmount && row[mapping.depositAmount]?.trim()
            ? row[mapping.depositAmount]
            : undefined,
        cancellationCutoffHours: mapping.cancellationCutoffHours
          ? toInt(row[mapping.cancellationCutoffHours])
          : 3,
        descriptionMarkdown: mapping.descriptionMarkdown ? row[mapping.descriptionMarkdown] : undefined,
      })
    }

    return {
      schemaVersion: 1,
      source: sourceKind === 'xlsx' ? 'xlsx' : 'csv',
      priceUnit,
      entities: {
        ...(categoriesMap.size > 0 ? { categories: Array.from(categoriesMap.values()) } : {}),
        products,
      },
    }
  }

  async function handleDryRun() {
    setErrorMsg(null)
    setPlanning(true)
    try {
      const res =
        sourceKind === 'jsonl' && rawJsonlText !== null
          ? await fetch('/api/admin/catalog/plan', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-ndjson',
                'X-Catalog-Source': 'jsonl',
              },
              body: rawJsonlText,
            })
          : await fetch('/api/admin/catalog/plan', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Catalog-Source': sourceKind,
              },
              body: JSON.stringify(buildMappedPlan()),
            })

      const data = (await res.json()) as CatalogBatchReport & { error?: string; message?: string }
      if (!res.ok) {
        setErrorMsg(data.message || data.error || 'Dry-run validation failed')
        return
      }
      setReport(data)
      onBatchCreated(data)
    } catch {
      setErrorMsg('Network error during dry-run validation.')
    } finally {
      setPlanning(false)
    }
  }

  async function handleApplyDrafts() {
    if (!report) return
    setErrorMsg(null)
    setApplying(true)
    try {
      const idempotencyKey = `ui-${report.batchId}-${Date.now()}`
      const res = await fetch(`/api/admin/catalog/batches/${report.batchId}/apply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({ idempotencyKey }),
      })
      const data = (await res.json()) as CatalogBatchReport & { error?: string; message?: string }
      if (!res.ok) {
        setErrorMsg(data.message || data.error || 'Failed to apply batch')
        return
      }
      setReport(data)
      onBatchCreated(data)
    } catch {
      setErrorMsg('Network error applying batch.')
    } finally {
      setApplying(false)
    }
  }

  function handleReset() {
    setFileName(null)
    setRawJsonlText(null)
    setHeaders([])
    setRows([])
    setMapping(EMPTY_MAPPING)
    setReport(null)
    setErrorMsg(null)
  }

  return (
    <div className="space-y-6">
      <div className="rounded-md border border-dashed border-zinc-300 bg-white p-6 dark:border-zinc-700 dark:bg-zinc-950">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <label
              htmlFor="catalog-file-upload"
              className="block text-sm font-medium text-zinc-900 dark:text-zinc-100"
            >
              {t.wizard.uploadLabel}
            </label>
            <p className="mt-1 text-xs text-zinc-500">{t.wizard.uploadHint}</p>
          </div>
          <div className="flex items-center gap-2">
            <input
              id="catalog-file-upload"
              type="file"
              accept=".xlsx,.csv,.jsonl,.ndjson,.json"
              onChange={(e) => void handleFileChange(e)}
              className="text-xs text-zinc-700 file:mr-3 file:rounded file:border file:border-zinc-300 file:bg-zinc-100 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-zinc-900 hover:file:bg-zinc-200 dark:text-zinc-300 dark:file:border-zinc-700 dark:file:bg-zinc-800 dark:file:text-zinc-100"
            />
            {fileName && (
              <button
                type="button"
                onClick={handleReset}
                className="rounded border border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
              >
                {t.wizard.reset}
              </button>
            )}
          </div>
        </div>
        {fileName && (
          <p className="mt-3 text-xs text-zinc-600 dark:text-zinc-400">
            Loaded: <span className="font-mono font-medium text-zinc-900 dark:text-zinc-100">{fileName}</span>
            {rows.length > 0 && ` (${rows.length} rows parsed in browser)`}
          </p>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {errorMsg}
        </div>
      )}

      {headers.length > 0 && rows.length > 0 && (
        <ColumnMapper
          headers={headers}
          previewRows={rows}
          preset={preset}
          priceUnit={priceUnit}
          mapping={mapping}
          onPresetChange={handlePresetChange}
          onPriceUnitChange={setPriceUnit}
          onMappingChange={(next) => {
            setPreset('custom')
            setMapping(next)
          }}
          labels={{
            presetLabel: t.wizard.presetLabel,
            priceUnitLabel: t.wizard.priceUnitLabel,
            priceUnitMajor: t.wizard.priceUnitMajor,
            priceUnitMinor: t.wizard.priceUnitMinor,
            previewTitle: t.wizard.previewTitle,
          }}
        />
      )}

      {(rows.length > 0 || rawJsonlText !== null) && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={planning || (sourceKind !== 'jsonl' && !mapping.title)}
            onClick={() => void handleDryRun()}
            className="rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            {planning ? t.wizard.planning : t.wizard.runDryRun}
          </button>

          {report && report.status === 'planned' && report.errors.length === 0 && (
            <button
              type="button"
              disabled={applying}
              onClick={() => void handleApplyDrafts()}
              className="rounded bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {applying ? t.wizard.applying : t.wizard.applyDrafts}
            </button>
          )}
        </div>
      )}

      {report && (
        <div className="space-y-4 rounded-md border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
            <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Batch #{report.batchId} — {report.status}
            </h4>
            <div className="flex flex-wrap gap-4 text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
              <span>Create: <strong className="text-emerald-700 dark:text-emerald-400">{report.summary.create}</strong></span>
              <span>Update: <strong className="text-blue-700 dark:text-blue-400">{report.summary.update}</strong></span>
              <span>No-op: <strong>{report.summary.noop}</strong></span>
              <span>Errors: <strong className="text-red-700 dark:text-red-400">{report.errors.length}</strong></span>
            </div>
          </div>

          {report.warnings.length > 0 && (
            <div className="rounded border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-900/50 dark:bg-amber-950/30">
              <p className="mb-1.5 text-xs font-semibold text-amber-900 dark:text-amber-300">
                {t.batch.warningsTitle} ({report.warnings.length})
              </p>
              <ul className="space-y-1 text-xs text-amber-800 dark:text-amber-200">
                {report.warnings.slice(0, 15).map((w, idx) => (
                  <li key={idx}>
                    <span className="font-mono">{w.code}</span> [{w.entity}/{w.key}]: {w.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {report.errors.length > 0 && (
            <div className="rounded border border-red-200 bg-red-50/70 p-3 dark:border-red-900/50 dark:bg-red-950/30">
              <p className="mb-1.5 text-xs font-semibold text-red-900 dark:text-red-300">
                {t.batch.errorsTitle} ({report.errors.length})
              </p>
              <ul className="space-y-1 text-xs text-red-800 dark:text-red-200">
                {report.errors.slice(0, 25).map((err, idx) => (
                  <li key={idx}>
                    <span className="font-mono">{err.code}</span> [{err.entity} row {err.rowIndex + 1} / {err.key}]: {err.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
