export function canonicalPaymentIntentId(value: unknown): string | null {
  const candidate =
    typeof value === 'string'
      ? value
      : value && typeof value === 'object' && 'id' in value
        ? (value as { id?: unknown }).id
        : null
  if (typeof candidate !== 'string') return null
  const id = candidate.trim()
  return id || null
}

export function requireCanonicalPaymentIntentId(value: unknown): string {
  const id = canonicalPaymentIntentId(value)
  if (!id) throw new Error('STRIPE_PAYMENT_INTENT_MISSING')
  return id
}
