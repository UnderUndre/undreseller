import type { GatewayRefund, PaymentGateway } from '@/lib/payments/stripeGateway'

export type RefundProviderStatus = 'succeeded' | 'pending' | 'requires_action' | 'failed' | 'canceled'
export type RefundFinality = 'terminal-success' | 'nonterminal' | 'definite-failure' | 'unknown'

export interface RefundObservation {
  status: string | null
  identityMatched: boolean
  amountMinor: number | null
  chargeAmountMinor: number | null
  currency: string | null
  chargeCurrency: string | null
}

export function classifyRefundObservation(observation: RefundObservation): RefundFinality {
  if (!observation.identityMatched) return 'unknown'
  if (observation.status === 'pending' || observation.status === 'requires_action') return 'nonterminal'
  if (observation.status === 'failed' || observation.status === 'canceled') return 'definite-failure'
  if (observation.status !== 'succeeded') return 'unknown'
  if (
    !Number.isSafeInteger(observation.amountMinor) ||
    !Number.isSafeInteger(observation.chargeAmountMinor) ||
    Number(observation.amountMinor) !== Number(observation.chargeAmountMinor) ||
    Number(observation.chargeAmountMinor) <= 0 ||
    !observation.currency ||
    !observation.chargeCurrency ||
    observation.currency.toLowerCase() !== observation.chargeCurrency.toLowerCase()
  ) return 'unknown'
  return 'terminal-success'
}

export interface RefundReconciliation {
  pagesExhausted: true
  refunds: GatewayRefund[]
  matched: GatewayRefund | null
  finality: RefundFinality
  noEffectiveRefundOrPending: boolean
}

export async function reconcileRefund(
  gateway: PaymentGateway,
  input: { pi: string; attemptId: string; idempotencyKey: string; chargeAmountMinor: number; currency: string },
): Promise<RefundReconciliation> {
  if (!gateway.listRefunds) {
    return { pagesExhausted: true, refunds: [], matched: null, finality: 'unknown', noEffectiveRefundOrPending: false }
  }
  const refunds: GatewayRefund[] = []
  let startingAfter: string | undefined
  while (true) {
    const page = await gateway.listRefunds({ paymentIntentId: input.pi, limit: 100, startingAfter })
    refunds.push(...page.data)
    if (!page.hasMore || page.data.length === 0) break
    startingAfter = page.data[page.data.length - 1]!.id
  }
  const matched = refunds.find((refund) =>
    refund.paymentIntentId === input.pi &&
    refund.metadata.idempotencyKey === input.idempotencyKey &&
    refund.metadata.attemptId === input.attemptId,
  ) ?? null
  const foreignEffective = refunds.some((refund) =>
    refund.status === 'succeeded' || refund.status === 'pending' || refund.status === 'requires_action',
  )
  const finality = matched
    ? classifyRefundObservation({
        status: matched.status,
        identityMatched: true,
        amountMinor: matched.amount,
        chargeAmountMinor: input.chargeAmountMinor,
        currency: matched.currency,
        chargeCurrency: input.currency,
      })
    : foreignEffective
      ? 'unknown'
      : 'definite-failure'
  return {
    pagesExhausted: true,
    refunds,
    matched,
    finality,
    noEffectiveRefundOrPending: refunds.every((refund) => refund.status === 'failed' || refund.status === 'canceled'),
  }
}
