'use client'

import React, { useState } from 'react'

import { detectCatalogLocale, getCatalogStrings } from './catalogStrings'

/**
 * Mounted in `Products.admin.components.edit.beforeDocumentControls` (spec 019 Phase 5).
 * Clones the current Product as a new draft with a unique `-copy-N` slug and navigates to it.
 */
export const CloneServiceButton: React.FC<{ id?: string | number }> = (props) => {
  const pathSegment = typeof window !== 'undefined' ? window.location.pathname.split('/').pop() : ''
  const productId =
    props.id ?? (pathSegment && /^\d+$/.test(pathSegment) ? Number(pathSegment) : undefined)

  const [cloning, setCloning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const locale = detectCatalogLocale()
  const t = getCatalogStrings(locale)

  if (!productId) return null

  async function handleClone() {
    setError(null)
    setCloning(true)
    try {
      const res = await fetch(`/api/admin/catalog/products/${productId}/clone`, {
        method: 'POST',
      })
      const data = (await res.json()) as { id?: number; message?: string; error?: string }
      if (!res.ok || !data.id) {
        setError(data.message || data.error || t.clone.error)
        return
      }
      window.location.href = `/admin/collections/products/${data.id}`
    } catch {
      setError(t.clone.error)
    } finally {
      setCloning(false)
    }
  }

  return (
    <div className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={cloning}
        onClick={() => void handleClone()}
        className="rounded border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
      >
        {cloning ? t.clone.cloning : t.clone.button}
      </button>
      {error && (
        <span role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </span>
      )}
    </div>
  )
}
