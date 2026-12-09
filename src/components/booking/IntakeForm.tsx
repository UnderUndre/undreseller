'use client'

import type { IntakeFieldDef } from '@/lib/booking/intakeValidation'

export function IntakeForm({
  fields,
  values,
  onChange,
}: {
  fields: IntakeFieldDef[]
  values: Record<string, string | number | boolean>
  onChange: (next: Record<string, string | number | boolean>) => void
}) {
  if (!fields.length) return null

  const update = (id: string, val: string | number | boolean) => {
    onChange({ ...values, [id]: val })
  }

  return (
    <fieldset className="space-y-3 rounded border border-neutral-200 p-3" data-testid="intake-form">
      <legend className="px-1 text-sm font-medium">Additional details</legend>
      {fields.map((field) => {
        const htmlId = `intake-${field.id}`
        const current = values[field.id]

        if (field.type === 'checkbox') {
          return (
            <label
              key={field.id}
              htmlFor={htmlId}
              className="flex min-h-11 items-center gap-3 text-sm cursor-pointer"
            >
              <input
                id={htmlId}
                type="checkbox"
                checked={current === true}
                onChange={(e) => update(field.id, e.target.checked)}
                required={field.required}
                className="h-5 w-5 rounded border-neutral-400"
              />
              <span>
                {field.label}
                {field.required ? ' *' : ''}
              </span>
            </label>
          )
        }

        if (field.type === 'select') {
          return (
            <div key={field.id}>
              <label htmlFor={htmlId} className="mb-1 block text-sm font-medium">
                {field.label}
                {field.required ? ' *' : ''}
              </label>
              <select
                id={htmlId}
                value={typeof current === 'string' ? current : ''}
                onChange={(e) => update(field.id, e.target.value)}
                required={field.required}
                className="min-h-11 w-full rounded border border-neutral-300 px-3 py-2 text-sm"
              >
                <option value="">Select…</option>
                {(field.options ?? []).map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          )
        }

        if (field.type === 'textarea') {
          return (
            <div key={field.id}>
              <label htmlFor={htmlId} className="mb-1 block text-sm font-medium">
                {field.label}
                {field.required ? ' *' : ''}
              </label>
              <textarea
                id={htmlId}
                rows={3}
                maxLength={field.maxLength ?? 1000}
                value={typeof current === 'string' ? current : ''}
                onChange={(e) => update(field.id, e.target.value)}
                required={field.required}
                className="w-full rounded border border-neutral-300 px-3 py-2 text-sm"
              />
            </div>
          )
        }

        return (
          <div key={field.id}>
            <label htmlFor={htmlId} className="mb-1 block text-sm font-medium">
              {field.label}
              {field.required ? ' *' : ''}
            </label>
            <input
              id={htmlId}
              type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
              maxLength={field.type === 'text' ? (field.maxLength ?? 250) : undefined}
              value={current === undefined || current === null ? '' : String(current)}
              onChange={(e) =>
                update(
                  field.id,
                  field.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value,
                )
              }
              required={field.required}
              className="min-h-11 w-full rounded border border-neutral-300 px-3 py-2 text-sm"
            />
          </div>
        )
      })}
    </fieldset>
  )
}
