'use client'

import React from 'react'

export interface ConsentCheckboxProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  hint?: string
}

/**
 * Explicit opt-in messaging consent checkbox (spec 018 T010 / EAA >=24x24 target).
 * Unchecked by default; never pre-selected.
 */
export function ConsentCheckbox({ checked, onChange, label, hint }: ConsentCheckboxProps) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-neutral-200 p-3 text-sm">
      <input
        type="checkbox"
        data-testid="messaging-consent-checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-6 w-6 min-h-6 min-w-6 shrink-0 rounded border-neutral-400 accent-primary focus:outline-2 focus:outline-offset-2 focus:outline-primary"
      />
      <span className="flex flex-col gap-0.5">
        <span className="font-medium text-neutral-900 dark:text-neutral-100">{label}</span>
        {hint ? <span className="text-xs text-neutral-500">{hint}</span> : null}
      </span>
    </label>
  )
}
