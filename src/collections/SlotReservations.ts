import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'
import { RESERVATION_STATUS_OPTIONS } from '@/lib/kernel/reservationStatus'

/**
 * Booking skeleton collection (spec 001-reinit US5b, FR-106; research D3).
 *
 * Security posture (antigravity F3/F4):
 * - Fail-closed access: OWNER-only CRUD (`adminOnly`). No anonymous REST/GraphQL
 *   surface until the public booking API lands in 002.
 * - `status` is `admin: { readOnly: true }` — FSM transitions happen exclusively
 *   through the domain service (002+), never through a hand-picked admin dropdown.
 *
 * Double-booking defense (GiST EXCLUDE + advisory locks) is a PG-level 002 task —
 * the legacy design survives any ORM (business plan v2.5.0 §2.5).
 */

/** Pure field validator: endTime must be strictly after startTime. */
export function validateEndTimeAfterStart(
  value: unknown,
  { data }: { data?: { startTime?: unknown } | null }
): true | string {
  const start = data?.startTime
  if (!value || !start) return true
  const endMs = new Date(value as string | number | Date).getTime()
  const startMs = new Date(start as string | number | Date).getTime()
  if (Number.isNaN(endMs) || Number.isNaN(startMs)) return true
  return endMs > startMs || 'endTime must be after startTime'
}

/** Pure field validator: scheduleVersion is a CAS guard and must be >= 1. */
export function validateScheduleVersion(value: unknown): true | string {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1) return true
  return 'scheduleVersion must be an integer >= 1'
}

export const SlotReservations: CollectionConfig = {
  slug: 'slot-reservations',
  access: {
    create: adminOnly,
    delete: adminOnly,
    read: adminOnly,
    update: adminOnly,
  },
  admin: {
    group: 'Bookings',
    defaultColumns: ['order', 'resourceId', 'startTime', 'endTime', 'status', 'scheduleVersion'],
    useAsTitle: 'id',
  },
  fields: [
    {
      name: 'order',
      type: 'relationship',
      relationTo: 'orders',
      admin: { description: 'Linked order (nullable until the booking FSM wiring lands in 002).' },
    },
    {
      name: 'resourceId',
      type: 'text',
      admin: { description: 'Booking resource (master/room) — resource model arrives in 002.' },
    },
    {
      name: 'itemId',
      type: 'text',
      admin: { description: 'Optional service/item reference (legacy SlotReservation parity).' },
    },
    {
      name: 'startTime',
      type: 'date',
      required: true,
    },
    {
      name: 'endTime',
      type: 'date',
      required: true,
      validate: validateEndTimeAfterStart,
    },
    {
      name: 'settlementJson',
      type: 'json',
      // 017 (FR-1702, T005): read-only settlement snapshot — written ONLY by the
      // domain service inside the booking transaction; admin/API mutations are
      // fail-closed (STRIDE Tampering).
      access: {
        create: () => false,
        update: () => false,
      },
      admin: { readOnly: true, description: 'Settlement decision snapshot (016 US3; append via domain service only).' },
    },
    {
      name: 'totalDurationMin',
      type: 'number',
      required: true,
      min: 1,
    },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'HELD',
      // Options come from the kernel const (single source of truth, zcode F3 guard):
      // the collection enum can never drift from the FSM↔DB mapping.
      options: RESERVATION_STATUS_OPTIONS,
      // Airtight F4/SEC-2 (fix-review 2026-11-07): readOnly hides the field in the
      // admin UI, but REST/GraphQL still accepts it — block client writes at the
      // field level entirely. The 002+ domain service writes through the Local API
      // (overrideAccess: true), which bypasses field access.
      access: {
        create: () => false,
        update: () => false,
      },
      admin: {
        readOnly: true,
        description:
          'FSM-controlled (bookingFsm kernel). Manual changes disabled — transitions only via the domain service (002+).',
      },
    },
    {
      name: 'scheduleVersion',
      type: 'number',
      required: true,
      defaultValue: 1,
      validate: validateScheduleVersion,
      admin: { description: 'CAS guard for staff actions / reminders (legacy canon).' },
    },
    {
      name: 'holdExpiresAt',
      type: 'date',
    },
    {
      name: 'holdFrozenAt',
      type: 'date',
    },
    {
      name: 'bufferBeforeMin',
      type: 'number',
      defaultValue: 0,
      min: 0,
    },
    {
      name: 'bufferAfterMin',
      type: 'number',
      defaultValue: 0,
      min: 0,
    },
    {
      name: 'customerName',
      type: 'text',
      required: true,
      maxLength: 200,
    },
    {
      name: 'customerPhone',
      type: 'text',
      required: true,
      maxLength: 50,
    },
    {
      name: 'idempotencyKey',
      type: 'text',
      unique: true,
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: 'Client-supplied idempotency key (spec 002 FR-206); unique per booking',
      },
    },
    {
      name: 'cancelTokenHash',
      type: 'text',
      admin: {
        position: 'sidebar',
        readOnly: true,
        condition: () => false,
        description: 'sha256 of the one-time customer cancel token — never exposed',
      },
    },
    {
      name: 'rescheduleTokenHash',
      type: 'text',
      admin: {
        position: 'sidebar',
        readOnly: true,
        condition: () => false,
        description: 'HMAC digest of the one-time reschedule nonce (spec 003 FR-306); consumed on use',
      },
    },
    {
      name: 'reminderSentAt',
      type: 'date',
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: 'CAS claim of the reminder sweep (spec 003 US3) — exactly-once send',
      },
    },
    {
      name: 'customerNotes',
      type: 'text',
      maxLength: 2000,
      admin: {
        description: 'Optional customer booking notes (spec 013 FR-1301/1302, max 2000 chars)',
      },
    },
    {
      name: 'aiTriageStatus',
      type: 'select',
      defaultValue: 'skipped',
      options: ['pending', 'processing', 'done', 'skipped', 'failed'],
      access: {
        create: () => false,
        update: () => false,
      },
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: 'Local AI triage job lifecycle (spec 013 FR-1301/1306)',
      },
    },
    {
      name: 'aiTriageJson',
      type: 'json',
      access: {
        create: () => false,
        update: () => false,
      },
      admin: {
        readOnly: true,
        description: 'Structured AI extraction & deterministic delegation decision (spec 013)',
      },
    },
    {
      name: 'itemsJson',
      type: 'json',
      // Spec 014 FR-1401: the itemized snapshot is written ONLY by bookingService
      // inside the booking transaction (raw SQL path) — never by a client or the
      // admin UI. Store-data only (titles/prices of the shop), zero customer PII.
      access: {
        create: () => false,
        update: () => false,
      },
      admin: {
        readOnly: true,
        description:
          'Composite basket snapshot at booking time [{productId,title,durationMin,priceInUSD,depositAmount,addOn}] (spec 014). NULL = legacy single-item row (read via itemId).',
      },
    },
    // Spec 018 additions (nullable expand columns; NULL on historical rows)
    {
      name: 'consentSnapshotId',
      type: 'number',
      access: {
        create: () => false,
        update: () => false,
      },
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: 'FK to booking_consent_snapshots (spec 018 FR-018-02)',
      },
    },
    {
      name: 'intakeResponses',
      type: 'json',
      access: {
        create: () => false,
        update: () => false,
      },
      admin: {
        readOnly: true,
        description: 'Customer intake form responses (spec 018 FR-018-12); nulled by gdprPurge at 90d',
      },
    },
    {
      name: 'rebookPromptSentAt',
      type: 'date',
      access: {
        create: () => false,
        update: () => false,
      },
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: 'Last rebooking prompt timestamp (spec 018 FR-018-05)',
      },
    },
    {
      name: 'visitClosedAt',
      type: 'date',
      access: {
        create: () => false,
        update: () => false,
      },
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: 'Materialised Completed Visit timestamp set by visitCloseSweep (spec 018 T009)',
      },
    },
    {
      name: 'reviewRequestSentAt',
      type: 'date',
      access: {
        create: () => false,
        update: () => false,
      },
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: 'Review request sent timestamp — max 1 per reservation (spec 018 FR-018-17)',
      },
    },
  ],
  timestamps: true,
}
