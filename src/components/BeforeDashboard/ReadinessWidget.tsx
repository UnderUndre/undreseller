'use client'

import React, { useEffect, useState } from 'react'

import type { ReadinessReport } from '@/lib/catalog/types'

import { detectCatalogLocale, getCatalogStrings } from '@/components/admin/catalog/catalogStrings'

/**
 * Launch Readiness Checklist widget («Пусковой кран», spec 019 Phase 5).
 * Mounted inside `BeforeDashboard` on the Payload Admin home view.
 */
export const ReadinessWidget: React.FC = () => {
  const [report, setReport] = useState<ReadinessReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [locale, setLocale] = useState<'en' | 'ru'>('en')

  useEffect(() => {
    setLocale(detectCatalogLocale())
    void (async () => {
      try {
        const res = await fetch('/api/admin/catalog/readiness', { cache: 'no-store' })
        if (res.ok) {
          const data = (await res.json()) as ReadinessReport
          setReport(data)
        }
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  const t = getCatalogStrings(locale)

  const labelForId: Record<string, string> = {
    shop_timezone: t.readiness.shopTimezone,
    published_bookable_service: t.readiness.publishedBookable,
    active_resource_with_hours: t.readiness.activeResourceHours,
    valid_deposit_products: t.readiness.validDeposits,
  }

  return (
    <div className="my-5 rounded-md border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
        <div>
          <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {t.readiness.title}
          </h4>
          {report && (
            <p className="mt-0.5 text-xs tabular-nums text-zinc-500">
              {report.completedCount}/{report.totalChecks} —{' '}
              <span
                className={
                  report.ready
                    ? 'font-medium text-emerald-700 dark:text-emerald-400'
                    : 'font-medium text-amber-700 dark:text-amber-400'
                }
              >
                {report.ready ? t.readiness.readyBadge : t.readiness.blockedBadge}
              </span>
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a
            href="/admin/catalog-import"
            className="rounded bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {t.readiness.openImport}
          </a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a
            href="/book"
            className="rounded border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-900"
          >
            {t.readiness.openBooking}
          </a>
        </div>
      </div>

      {loading ? (
        <p className="pt-3 text-xs text-zinc-500">Checking catalog readiness…</p>
      ) : !report ? (
        <p className="pt-3 text-xs text-zinc-500">Readiness check unavailable.</p>
      ) : (
        <ul className="divide-y divide-zinc-200 pt-2 dark:divide-zinc-800">
          {report.checks.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-xs">
              <div>
                <span
                  className={`mr-2 font-mono font-semibold ${
                    item.passed
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {item.passed ? '[OK]' : '[TODO]'}
                </span>
                <span className="font-medium text-zinc-900 dark:text-zinc-100">
                  {labelForId[item.id] ?? item.id}
                </span>
                <span className="ml-2 text-zinc-500">— {item.detail}</span>
              </div>
              {!item.passed && (
                <a
                  href={item.fixHref}
                  className="shrink-0 text-xs font-medium text-zinc-900 underline hover:opacity-80 dark:text-zinc-100"
                >
                  Fix
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
