export interface OrderRefundInput {
  attemptId: string
  retryGeneration: number
  previousAttemptId: string | null
  origin: 'client-cancel' | 'web-cancel' | 'staff'
  orderId: number
  pi: string
  idempotencyKey: `refund-${number}:${string}`
}

export interface RefundAdmissionAccepted {
  status: 'refund_requested'
  attemptId: string
  retryGeneration: number
  previousAttemptId: string | null
  idempotencyKey: `refund-${number}:${string}`
}

export type RefundResolutionResult =
  | RefundAdmissionAccepted
  | { status: 'refund_rejected' }
  | { status: 'ALREADY_RESOLVED' }
