# Remediation Contracts — 020

Draft acceptance contracts, not claims about current implementation.

## Booking and customer

- Booking/rescheduling succeeds only if no *other* reservation's protected
  interval intersects the requested protected interval under the shop's local
  calendar date. Concurrent contenders cannot both commit a conflict.
- Customer association uses server-verified identity; missing or unverified
  identity retains guest behavior. Never accept a client-selected account ID.
- Existing response status/body contracts remain unchanged unless an owner
  explicitly approves a separate compatibility change.

## Wallet and evidence

- An existing and a reissued pass may each authenticate for registration and
  update; a revoked pass may not. Issuance must not store plaintext tokens.
  Protocol detail and same-serial semantics require verification.
- Every authorized protected evidence read either durably records its required
  audit event or is denied; malformed/unauthorized requests reveal no evidence.

## Email outcomes and operator channel

| Outcome | Internal behavior | Retry |
|---|---|---|
| Provider accepts | Record acceptance, not proof of inbox delivery | No automatic duplicate send |
| Definitive failure | Record visible failure; retry according to existing safe policy | Only when known not accepted |
| Unknown, including lost response | Persist hold and admin-visible state | Never automatically or manually resend until reconciled or verified idempotency makes it safe |

An unresolvable unknown may remain on hold indefinitely. Record a failure or
unknown in the existing admin-only log within 60 seconds after classification
when DB is available; `adminOnly` currently means OWNER, not every OPERATOR.
With staff Telegram configured also enqueue an outbox alert. Neither proves
operator receipt. Persist errors are surfaced internally. Establish a durable
claim before network dispatch; crashes and expired in-flight claims remain
unknown and cannot release a resend.
No raw address or access token appears in logs or alerts.

During migration, the existing OWNER-only log is expanded to represent
`dispatching` and `unknown` without mislabeling either as `sent` or `failed`.
While reads remain on that log, a compatible sender atomically writes the
operation and linked log record before dispatch and atomically updates both
on each outcome. A failed or uncertain post-dispatch commit holds the claim
until the durable pair is inspected; it never grants a resend. N-1 senders
must be drained before this bridge is enabled, and readers must be verified
compatible with the additive states before they can appear.

For order-access requests, absent order, delivery failure and unknown outcome
return the same server-action result, `{ success: true }`, as the currently
implemented absent-order path; internal outcomes are distinct. This does not
assert timing indistinguishability. Do not test by sending to real recipients
or using production credentials.

## Storefront and performance

Successful empty availability is distinct from non-2xx or network failure;
the latter shows a recoverable error. Registration and reset network rejection
must restore retry. Cancellation and rescheduling messages support `ru` and
`en`. Performance is the exact synthetic HTTP profile in NFR-020-04.

Existing availability examples from `src/app/api/availability/route.ts`:
missing service/date → HTTP 400; nonexistent service → 404
`{ error: 'SERVICE_NOT_FOUND' }`; rate limit → 429 with
`{ error: 'RATE_LIMITED', retryAfterSec }` and `Retry-After`. A successful
response includes `service`, `date`, `resourceId`, `timeZone`, and `slots`.
These examples are baseline contracts to verify, not a complete API schema.

## Booking-management HTTP baseline

The following are static observations from the current routes, not evidence of
runtime behavior or a waiver to change compatibility. Bodies below are JSON.
The payload of `BookingError` responses is `{ error: code, message }` with
the status supplied by that error; unknown exceptions return 500
`{ error: 'INTERNAL' }`.

| Route / request | Current response |
|---|---|
| `GET /api/availability` with no service/items or missing/malformed date | 400 `{ error: 'service (or items) and date (YYYY-MM-DD) are required' }` |
| `GET /api/availability` with unknown service | 404 `{ error: 'SERVICE_NOT_FOUND' }` |
| `GET /api/availability` with more than six nonempty `items` | 422 `{ error: 'COMPOSITE_TOO_LONG', message: 'Basket is limited to 6 positions' }` |
| `GET /api/availability` throttled | 429 `{ error: 'RATE_LIMITED', retryAfterSec }`, `Retry-After` header |
| `GET /api/booking/{id}/cancel?token=...` | missing token: 400 `cancelToken required`; absent booking: 404 `BOOKING_NOT_FOUND`; invalid token: 403 `INVALID_TOKEN`; success: `{ valid, status, startTime, cutoffPassed, paymentMode }` |
| `POST /api/booking/{id}/cancel` with `{ cancelToken }` | invalid JSON: 400 `INVALID_JSON`; missing token: 400 `cancelToken required`; success: `{ status, scheduleVersion, refund }`; rate limit: 429 |
| `GET /api/booking/{id}/reschedule?token=...` | missing token: 400 `rescheduleToken required`; absent booking: 404 `BOOKING_NOT_FOUND`; released booking: 422 `BOOKING_NOT_ACTIVE`; invalid token: 403 `INVALID_TOKEN`; success: `{ valid, status, startTime, productId }` |
| `POST /api/booking/{id}/reschedule` with `{ rescheduleToken, newStart, resourceId? }` | invalid JSON: 400 `INVALID_JSON`; missing token/start: 400 `{ error: 'VALIDATION_FAILED', required: ['rescheduleToken', 'newStart'] }`; rate limit: 429; success: service result |
| `POST /api/booking/{id}/reschedule-token` with `{ cancelToken }` | invalid JSON: 400 `INVALID_JSON`; missing token: 400 `VALIDATION_FAILED`; invalid token: 403 `INVALID_TOKEN`; released booking: 422 `BOOKING_NOT_ACTIVE`; success: 200 `{ reservationId, rescheduleToken }`, `Cache-Control: no-store` |

The availability rate limiter runs before query validation, and its cache
runs before product lookup and composite validation. Contract tests must
isolate rate-limit state and cache keys, otherwise an unrelated 429 or cached
200 is not evidence for the desired branch. `date` is currently checked for
the shape `YYYY-MM-DD`, not proven to be a valid calendar date.

## Evidence and operator access baseline

`src/access/roles.ts` ranks OWNER > OPERATOR > PERFORMER > customer.
`adminOnly` requires OWNER. With normal access checks, both the email delivery
log and `consent-retention-exemptions` collection therefore deny all those
lower roles and anonymous users. Internal `overrideAccess: true` is privileged
server behavior, not a customer permission.

`GET /api/admin/dispute-evidence/{reservationId}` authenticates before input
validation: anonymous and non-OWNER requests return 403 `{ error: 'FORBIDDEN' }`;
OWNER plus a nonpositive/noninteger ID returns 400 `INVALID_RESERVATION_ID`;
an absent record returns 404 `NOT_FOUND`; a found record returns 200 with
`Cache-Control: no-store`. The successful body and nested `consentSnapshot`
are defined by `DisputeEvidenceRecord` in `src/lib/payments/disputeEvidence.ts`.
The helper writes `dispute_evidence.read` even for a missing record; an audit
write failure must prevent any protected successful response. The current
`reason` query value is free text and is written to audit metadata; it must
not be assumed safe from personal data. T012 must define and test a compatible
sanitized reason policy before logging, without weakening authorization.

## Locale acceptance baseline

`booking.networkError` and `booking.noSlotsAvailable` exist in both
`src/i18n/locales/ru.json` and `en.json`. Cancellation and rescheduling
pages/components currently render English literals, so those strings are not
existing Russian translations. T023 must introduce paired `ru` and `en`
keys for link validation, headings/instructions, refund variants, intercept,
confirmation, slot loading/empty/error, token errors and success. Tests compare
rendered text to the corresponding locale dictionary values (including
interpolations), assert neither a raw key nor English literal in Russian
flows, and format dates with the selected locale. New wording remains a
translation/design deliverable, not an already existing API contract.

### Proposed deterministic message contract

The following pairs are proposed target values for T023, not current
translations. The implementation may group keys differently but the tests
must assert these strings or update this contract through normal review.
`{date}` and `{error}` are interpolated as text, never HTML.

| State / placeholder | `ru` | `en` |
|---|---|---|
| Invalid link parameters | Некорректная ссылка: нужны номер брони и токен. | Invalid link: booking ID and token are required. |
| Booking absent | Бронь не найдена. | Booking not found. |
| Invalid cancellation link | Ссылка отмены недействительна. | This cancellation link is invalid. |
| Invalid reschedule link | Ссылка переноса недействительна или уже использована. | This reschedule link is invalid or has already been used. |
| Already cancelled | Эта бронь уже отменена. | This booking is already cancelled. |
| Cancel title | Отмена брони | Cancel booking |
| Reschedule title | Перенос брони | Reschedule booking |
| Change-time alternative | Хотите другое время? Вы можете перенести запись вместо отмены. | Need a different time? You can reschedule instead of cancelling. |
| Confirm cancellation | Подтвердить отмену | Confirm cancellation |
| Return | Назад | Back |
| New date | Новая дата: | New date: |
| Loading slots | Загружаем слоты… | Loading slots… |
| No slots | На эту дату слотов нет. | No available slots on this date. |
| Availability error | Не удалось загрузить доступное время. Попробуйте ещё раз. | Could not load availability. Please try again. |
| Network error | Сетевая ошибка, попробуйте ещё раз. | Network error, please try again. |
| Slot taken | Слот только что заняли — выберите другой. | Slot just taken — pick another. |
| Cancellation succeeded | Бронь отменена. | Booking cancelled. |
| Automatic refund | Бронь отменена. Возврат уже оформляется. | Booking cancelled. Your refund is on its way. |
| Manual refund | Бронь отменена. Запрос на возврат отправлен сотрудникам (срок — 24 часа). | Booking cancelled. A refund request was sent to the staff (24h SLA). |
| Rescheduled | Запись перенесена на {date}. | Moved to {date}. |
| Generic failure | Не удалось: {error} | Failed: {error} |

Preserve the currently documented 24-hour staff-review wording; it is not
proof that the operational SLA is met. Link validation, loading, retry,
confirmation and token-consuming POST behavior must be checked in both
locales; date formatting uses the selected locale and agreed shop timezone.

## Wallet protocol baseline and target

The current download endpoint is
`GET /api/wallet/{platform}/{serialNumber}?reservationId={id}&accessToken={token}`.
Its baseline responses include 400 `UNSUPPORTED_PLATFORM`, 401 `UNAUTHORIZED`,
404 `NOT_FOUND`, and on Apple success a 200 `application/vnd.apple.pkpass`
response with `Cache-Control: no-store`. The current code does not establish
that a non-`latest` path serial belongs to the authorized reservation: the
remediation must validate that association and must not expose another pass.
Do not change existing legitimate-caller responses without a reviewed contract.

The authenticated update endpoint is
`GET /api/wallet/v1/passes/{passTypeId}/{serialNumber}` with the ApplePass
authorization header. A successful response must contain the same pass type,
serial and verified authentication token as that pass, with the token present
only in request/response memory, not persisted or logged. A valid pass bundle
also requires Apple's signed-manifest and required-asset contract; see
[research](../research.md). Invalid or revoked credentials never receive a
bundle. The current authentication query does not check status, so revocation
is a target requirement rather than an observed property.

For
`POST /api/wallet/v1/devices/{deviceId}/registrations/{passTypeId}/{serialNumber}`
the baseline returns 401 on invalid credentials, 400 on malformed/missing
`pushToken`, and 201 for a successful registration; DELETE returns 401 for
invalid credentials and 200 on successful removal. Verify Apple-required
responses, pass-type validation, idempotent repeats, multiple device/pass
relationships and revocation before freezing compatibility behavior. These
baseline descriptions are static observations, not protocol conformance tests.
