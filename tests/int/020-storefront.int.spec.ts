// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import en from '../../src/i18n/locales/en.json'
import ru from '../../src/i18n/locales/ru.json'
import { ReschedulePicker } from '../../src/components/booking/ReschedulePicker'
import { ForgotPasswordForm } from '../../src/components/forms/ForgotPasswordForm'
import { CreateAccountForm } from '../../src/components/forms/CreateAccountForm'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}))

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) =>
    React.createElement('a', { href }, children),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('@/providers/Auth', () => ({
  useAuth: () => ({ login: vi.fn() }),
}))

vi.mock('payload/shared', () => ({
  getSafeRedirect: () => '/account',
}))

describe('020 storefront recovery', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('distinguishes availability 429, 404, network rejection and empty 200', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes('2026-12-30')) return { ok: false, status: 429 }
      if (url.includes('2026-12-31')) return { ok: false, status: 404 }
      if (url.includes('2027-01-01')) throw new Error('network')
      return { ok: true, status: 200, json: async () => ({ slots: [] }) }
    })

    vi.stubGlobal('fetch', fetchMock)
    render(
      React.createElement(ReschedulePicker, {
        bookingId: 'booking-1',
        token: 'token',
        productId: 'service-1',
      }),
    )

    const date = screen.getByTestId('reschedule-date')
    fireEvent.change(date, { target: { value: '2026-12-30' } })
    await waitFor(() => expect(screen.getByTestId('reschedule-error')).toBeTruthy())
    expect(screen.getByTestId('reschedule-error').textContent).toContain('availabilityRateLimited')

    fireEvent.change(date, { target: { value: '2026-12-31' } })
    await waitFor(() => expect(screen.getByTestId('reschedule-error').textContent).toContain('availabilityNotFound'))

    fireEvent.change(date, { target: { value: '2027-01-01' } })
    await waitFor(() => expect(screen.getByTestId('reschedule-error').textContent).toContain('networkError'))

    fireEvent.change(date, { target: { value: '2027-01-02' } })
    await waitFor(() => expect(screen.queryByTestId('reschedule-error')).toBeNull())
  })

  it('shows a retryable password-reset network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')))
    render(React.createElement(ForgotPasswordForm))

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'customer@example.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Forgot Password' }))

    await waitFor(() =>
      expect(screen.getByText('Network error, please try again.')).toBeTruthy(),
    )
  })

  it('shows a retryable account-creation network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')))
    render(React.createElement(CreateAccountForm))

    fireEvent.input(screen.getByLabelText('Email Address'), {
      target: { value: 'customer@example.com' },
    })
    fireEvent.input(screen.getByLabelText('New password'), {
      target: { value: 'Password123!' },
    })
    fireEvent.input(screen.getByLabelText('Confirm Password'), {
      target: { value: 'Password123!' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))

    await waitFor(() =>
      expect(
        screen.getByText('There was an error with the credentials provided. Please try again.'),
      ).toBeTruthy(),
    )
  })

  it('keeps ru and en storefront recovery keys in parity', () => {
    for (const locale of [en, ru]) {
      expect(locale.booking.availabilityNotFound).toBeTypeOf('string')
      expect(locale.booking.availabilityRateLimited).toBeTypeOf('string')
      expect(locale.booking.availabilityLoadError).toBeTypeOf('string')
      expect(locale.booking.reschedule.availabilityNotFound).toBeTypeOf('string')
      expect(locale.booking.reschedulePage.invalidLink).toBeTypeOf('string')
      expect(locale.booking.cancel.invalidLink).toBeTypeOf('string')
    }
  })
})
