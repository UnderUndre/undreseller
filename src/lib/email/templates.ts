import { getServerSideURL } from '@/utilities/getURL'

/**
 * Booking email templates (spec 003 FR-305): confirmation carries the
 * scanner-safe cancel/reschedule links (GET pages — never consuming tokens);
 * the reminder carries the acknowledgement link.
 */

function baseUrl(): string {
  return getServerSideURL().replace(/\/$/, '')
}

export function confirmationEmail(params: {
  customerName: string
  bookingId: number
  startTime: string
  serviceName?: string
  cancelToken: string
  rescheduleToken: string
  /** Composite snapshot (spec 014 FR-1405) — primary-first; absent for legacy rows. */
  items?: Array<{ title: string; durationMin: number; priceInUSD: number; addOn?: boolean }> | null
}): { subject: string; html: string } {
  const root = baseUrl()
  const cancelUrl = `${root}/booking/cancel?bookingId=${params.bookingId}&token=${params.cancelToken}`
  const rescheduleUrl = `${root}/booking/reschedule?bookingId=${params.bookingId}&token=${params.rescheduleToken}`
  // 014 (fix AG-F6.2): itemized list from the SNAPSHOT — prices fixed at booking
  // time (never re-read from live products). Legacy single-item rows keep the
  // old body.
  const items = params.items ?? []
  const total = items.reduce((sum, i) => sum + (i.priceInUSD ?? 0), 0)
  const itemsHtml =
    items.length > 1
      ? `<p>Your appointment includes:</p>
<ul>${items
          .map(
            (i) =>
              `<li>${escapeHtml(i.title)} — ${i.durationMin} min · $${(i.priceInUSD ?? 0).toFixed(2)}${
                i.addOn ? ' (add-on)' : ''
              }</li>`,
          )
          .join('')}</ul>
<p><strong>Total: $${total.toFixed(2)}</strong></p>`
      : ''
  return {
    subject: `Booking confirmed${params.serviceName ? ` — ${params.serviceName}` : ''}`,
    html: `<p>Hi ${escapeHtml(params.customerName)}, your appointment is confirmed.</p>
<p>When: ${escapeHtml(new Date(params.startTime).toLocaleString())}</p>
${itemsHtml}
<p>Need to change plans? You can
<a href="${cancelUrl}">cancel</a> or
<a href="${rescheduleUrl}">reschedule</a> your booking.</p>`,
  }
}

export function reminderEmail(params: {
  customerName: string
  bookingId: number
  accessToken: string
  startTime: string
  serviceName?: string
}): { subject: string; html: string } {
  const root = baseUrl()
  const ackUrl = `${root}/booking/acknowledge?token=${params.accessToken}`
  return {
    subject: `Reminder${params.serviceName ? ` — ${params.serviceName}` : ''}`,
    html: `<p>Hi ${escapeHtml(params.customerName)}, this is a reminder of your appointment.</p>
<p>When: ${escapeHtml(new Date(params.startTime).toLocaleString())}</p>
<p><a href="${ackUrl}">Confirm you are coming</a></p>`,
  }
}

/**
 * Credit-covered booking confirmation (T036 FR-1711): sent when a booking
 * is fully paid with membership visits (amountMinor === 0). No payment links,
 * just the appointment details and visit balance info.
 */
export function creditCoveredConfirmationEmail(params: {
  customerName: string
  bookingId: number
  startTime: string
  serviceName?: string
  cancelToken: string
  rescheduleToken: string
  locale?: 'ru' | 'en'
  coveredItems: Array<{ title: string; durationMin: number }>
}): { subject: string; html: string } {
  const root = baseUrl()
  const cancelUrl = `${root}/booking/cancel?bookingId=${params.bookingId}&token=${params.cancelToken}`
  const rescheduleUrl = `${root}/booking/reschedule?bookingId=${params.bookingId}&token=${params.rescheduleToken}`
  const isRu = params.locale === 'ru'
  const itemsHtml = params.coveredItems
    .map(
      (i) =>
        `<li>${escapeHtml(i.title)} — ${i.durationMin} min</li>`,
    )
    .join('')

  if (isRu) {
    return {
      subject: `Бронь подтверждена (оплачено визитами)${params.serviceName ? ` — ${params.serviceName}` : ''}`,
      html: `<p>Здравствуйте, ${escapeHtml(params.customerName)}! Ваша бронь подтверждена и оплачена визитами из членства.</p>
<p>Когда: ${escapeHtml(new Date(params.startTime).toLocaleString('ru-RU', { timeZone: 'UTC', hour12: false }))} (UTC)</p>
<p>Услуги:</p>
<ul>${itemsHtml}</ul>
<p>При необходимости вы можете
<a href="${cancelUrl}">отменить</a> или
<a href="${rescheduleUrl}">перенести</a> бронь.</p>`,
    }
  }
  return {
    subject: `Booking confirmed (paid with visits)${params.serviceName ? ` — ${params.serviceName}` : ''}`,
    html: `<p>Hi ${escapeHtml(params.customerName)}, your booking is confirmed and paid with membership visits.</p>
<p>When: ${escapeHtml(new Date(params.startTime).toLocaleString())}</p>
<p>Services:</p>
<ul>${itemsHtml}</ul>
<p>If needed, you can
<a href="${cancelUrl}">cancel</a> or
<a href="${rescheduleUrl}">reschedule</a> your booking.</p>`,
  }
}

/**
 * OTP verification email (spec 007 T711): code + service + slot + TTL warning.
 * NOTHING else — no name, no phone, no links (NFR-704 PII; a verification
 * email has exactly one job: deliver the code).
 */
export function otpEmail(params: {
  code: string
  serviceName: string
  startTime: string
  ttlMin: number
}): { subject: string; html: string } {
  return {
    subject: `Код подтверждения брони — ${params.serviceName}`,
    html: `<p>Ваш код подтверждения:</p>
<p style="font-size:28px;letter-spacing:4px"><strong>${escapeHtml(params.code)}</strong></p>
<p>Услуга: ${escapeHtml(params.serviceName)}<br>
Время: ${escapeHtml(new Date(params.startTime).toLocaleString('ru-RU', { timeZone: 'UTC', hour12: false }))} (UTC)</p>
<p style="font-size:12px;color:#888">Код действует ${params.ttlMin} минут. Никому его не сообщайте — мы никогда не спрашиваем код по телефону.</p>`,
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
