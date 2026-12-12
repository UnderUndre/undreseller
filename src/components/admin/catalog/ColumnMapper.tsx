'use client'

import React from 'react'

import type { PriceUnitMode } from '@/lib/catalog/types'

export type ColumnPresetId = 'template' | 'fresha' | 'square' | 'yclients' | 'custom'

export interface ColumnMappingState {
  title: string
  slug: string
  category: string
  priceInUSD: string
  bookable: string
  addOn: string
  durationMin: string
  bufferBeforeMin: string
  bufferAfterMin: string
  paymentMode: string
  depositAmount: string
  cancellationCutoffHours: string
  descriptionMarkdown: string
}

export const EMPTY_MAPPING: ColumnMappingState = {
  title: '',
  slug: '',
  category: '',
  priceInUSD: '',
  bookable: '',
  addOn: '',
  durationMin: '',
  bufferBeforeMin: '',
  bufferAfterMin: '',
  paymentMode: '',
  depositAmount: '',
  cancellationCutoffHours: '',
  descriptionMarkdown: '',
}

const TARGET_FIELDS: Array<{ key: keyof ColumnMappingState; label: string; required?: boolean }> = [
  { key: 'title', label: 'Service Title', required: true },
  { key: 'slug', label: 'Slug (optional)' },
  { key: 'category', label: 'Category' },
  { key: 'priceInUSD', label: 'Price (USD)' },
  { key: 'durationMin', label: 'Duration (min)' },
  { key: 'bookable', label: 'Bookable (true/false)' },
  { key: 'addOn', label: 'Add-on (true/false)' },
  { key: 'paymentMode', label: 'Payment Mode' },
  { key: 'depositAmount', label: 'Deposit (USD)' },
  { key: 'bufferBeforeMin', label: 'Buffer Before (min)' },
  { key: 'bufferAfterMin', label: 'Buffer After (min)' },
  { key: 'cancellationCutoffHours', label: 'Cancel Cutoff (hours)' },
  { key: 'descriptionMarkdown', label: 'Description' },
]

function findHeader(headers: string[], candidates: string[]): string {
  const lowered = new Map(headers.map((h) => [h.trim().toLowerCase(), h]))
  for (const c of candidates) {
    const found = lowered.get(c.toLowerCase())
    if (found) return found
  }
  return ''
}

/** Detect and apply column preset mapping from spreadsheet headers. */
export function buildPresetMapping(
  headers: string[],
  preset: ColumnPresetId,
): { mapping: ColumnMappingState; recommendedPriceUnit: PriceUnitMode } {
  if (preset === 'fresha') {
    return {
      recommendedPriceUnit: 'major_usd',
      mapping: {
        ...EMPTY_MAPPING,
        title: findHeader(headers, ['Service Name', 'Name', 'Treatment Name', 'title']),
        category: findHeader(headers, ['Category Name', 'Category', 'category']),
        priceInUSD: findHeader(headers, ['Retail Price', 'Price', 'priceInUSD']),
        durationMin: findHeader(headers, ['Duration (min)', 'Duration', 'durationMin']),
        descriptionMarkdown: findHeader(headers, ['Description', 'descriptionMarkdown']),
      },
    }
  }

  if (preset === 'square') {
    return {
      recommendedPriceUnit: 'major_usd',
      mapping: {
        ...EMPTY_MAPPING,
        title: findHeader(headers, ['Item Name', 'Service Name', 'Variation Name', 'title']),
        category: findHeader(headers, ['Category', 'Reporting Category', 'category']),
        priceInUSD: findHeader(headers, ['Price', 'Amount', 'priceInUSD']),
        durationMin: findHeader(headers, ['Service Duration', 'Duration', 'durationMin']),
        descriptionMarkdown: findHeader(headers, ['Description', 'descriptionMarkdown']),
      },
    }
  }

  if (preset === 'yclients') {
    return {
      recommendedPriceUnit: 'major_usd',
      mapping: {
        ...EMPTY_MAPPING,
        title: findHeader(headers, ['Название', 'Услуга', 'Наименование', 'Title', 'title']),
        category: findHeader(headers, ['Категория', 'Раздел', 'Category', 'category']),
        priceInUSD: findHeader(headers, ['Цена', 'Стоимость', 'Цена от', 'Price', 'priceInUSD']),
        durationMin: findHeader(headers, ['Длительность', 'Длительность (мин)', 'Duration', 'durationMin']),
        descriptionMarkdown: findHeader(headers, ['Комментарий', 'Описание', 'Description', 'descriptionMarkdown']),
      },
    }
  }

  // Canonical template / auto-detect
  return {
    recommendedPriceUnit: 'major_usd',
    mapping: {
      title: findHeader(headers, ['title', 'Title', 'Service Name', 'Item Name', 'Название', 'Name']),
      slug: findHeader(headers, ['slug', 'Slug']),
      category: findHeader(headers, ['category', 'categories', 'Category', 'Категория']),
      priceInUSD: findHeader(headers, ['priceInUSD', 'price', 'Price', 'Retail Price', 'Цена']),
      bookable: findHeader(headers, ['bookable', 'Bookable']),
      addOn: findHeader(headers, ['addOn', 'add_on', 'AddOn']),
      durationMin: findHeader(headers, ['durationMin', 'duration', 'Duration', 'Длительность']),
      bufferBeforeMin: findHeader(headers, ['bufferBeforeMin', 'Buffer Before']),
      bufferAfterMin: findHeader(headers, ['bufferAfterMin', 'Buffer After']),
      paymentMode: findHeader(headers, ['paymentMode', 'payment_mode', 'Payment Mode']),
      depositAmount: findHeader(headers, ['depositAmount', 'deposit', 'Deposit']),
      cancellationCutoffHours: findHeader(headers, ['cancellationCutoffHours', 'cutoffHours']),
      descriptionMarkdown: findHeader(headers, [
        'descriptionMarkdown',
        'description',
        'Description',
        'Описание',
      ]),
    },
  }
}

interface ColumnMapperProps {
  headers: string[]
  previewRows: Array<Record<string, string>>
  preset: ColumnPresetId
  priceUnit: PriceUnitMode
  mapping: ColumnMappingState
  onPresetChange: (preset: ColumnPresetId) => void
  onPriceUnitChange: (unit: PriceUnitMode) => void
  onMappingChange: (next: ColumnMappingState) => void
  labels: {
    presetLabel: string
    priceUnitLabel: string
    priceUnitMajor: string
    priceUnitMinor: string
    previewTitle: string
  }
}

export const ColumnMapper: React.FC<ColumnMapperProps> = ({
  headers,
  previewRows,
  preset,
  priceUnit,
  mapping,
  onPresetChange,
  onPriceUnitChange,
  onMappingChange,
  labels,
}) => {
  const sample = previewRows.slice(0, 10)

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 rounded-md border border-zinc-200 bg-zinc-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-900/40 md:grid-cols-2">
        <div>
          <label
            htmlFor="catalog-preset-select"
            className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
          >
            {labels.presetLabel}
          </label>
          <select
            id="catalog-preset-select"
            value={preset}
            onChange={(e) => onPresetChange(e.target.value as ColumnPresetId)}
            className="w-full rounded border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            <option value="template">Undreseller Template (Auto)</option>
            <option value="fresha">Fresha Export</option>
            <option value="square">Square Catalog Export</option>
            <option value="yclients">YCLIENTS Export (RU)</option>
            <option value="custom">Custom Mapping</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="catalog-price-unit-select"
            className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
          >
            {labels.priceUnitLabel}
          </label>
          <select
            id="catalog-price-unit-select"
            value={priceUnit}
            onChange={(e) => onPriceUnitChange(e.target.value as PriceUnitMode)}
            className="w-full rounded border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            <option value="major_usd">{labels.priceUnitMajor}</option>
            <option value="minor_cents">{labels.priceUnitMinor}</option>
          </select>
          {preset === 'square' && (
            <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
              Square CSV exports use dollars ($45.00), while Square API JSON uses integer cents (4500).
              Verify the unit above before running Dry-Run.
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {TARGET_FIELDS.map((field) => (
          <div key={field.key} className="flex flex-col gap-1">
            <label
              htmlFor={`map-${field.key}`}
              className="text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              {field.label}
              {field.required && <span className="ml-0.5 text-red-600">*</span>}
            </label>
            <select
              id={`map-${field.key}`}
              value={mapping[field.key]}
              onChange={(e) =>
                onMappingChange({
                  ...mapping,
                  [field.key]: e.target.value,
                })
              }
              className="rounded border border-zinc-300 bg-white px-2.5 py-1.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            >
              <option value="">— Not mapped —</option>
              {headers.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>

      <div className="rounded-md border border-zinc-200 dark:border-zinc-800">
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2.5 dark:border-zinc-800">
          <h4 className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            {labels.previewTitle}
          </h4>
          <span className="text-xs tabular-nums text-zinc-500">
            Showing {sample.length} of {previewRows.length} rows
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
                <th className="px-3 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">Title</th>
                <th className="px-3 py-2 font-medium">Category</th>
                <th className="px-3 py-2 font-medium text-right">Price</th>
                <th className="px-3 py-2 font-medium text-right">Duration</th>
                <th className="px-3 py-2 font-medium">Payment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {sample.map((row, idx) => (
                <tr key={idx} className="bg-white dark:bg-zinc-950">
                  <td className="px-3 py-2 tabular-nums text-zinc-500">{idx + 1}</td>
                  <td className="px-3 py-2 font-medium text-zinc-900 dark:text-zinc-100">
                    {mapping.title ? row[mapping.title] : '—'}
                  </td>
                  <td className="px-3 py-2 text-zinc-600 dark:text-zinc-400">
                    {mapping.category ? row[mapping.category] : '—'}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-zinc-900 dark:text-zinc-100">
                    {mapping.priceInUSD ? row[mapping.priceInUSD] : '—'}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-zinc-600 dark:text-zinc-400">
                    {mapping.durationMin ? row[mapping.durationMin] : '—'}
                  </td>
                  <td className="px-3 py-2 text-zinc-600 dark:text-zinc-400">
                    {mapping.paymentMode ? row[mapping.paymentMode] || 'NONE' : 'NONE'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
