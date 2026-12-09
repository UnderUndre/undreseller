import type { Metadata } from 'next'
import React from 'react'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return {
    title: locale === 'ru' ? 'Заявление о доступности (WCAG 2.2 AA)' : 'Accessibility Statement (WCAG 2.2 AA)',
    description:
      locale === 'ru'
        ? 'Сведения о соответствии стандарту доступности WCAG 2.2 AA / EAA и политике отмены.'
        : 'Accessibility compliance details under WCAG 2.2 AA / European Accessibility Act.',
  }
}

/**
 * EAA / WCAG 2.2 AA Accessibility Statement page (spec 018 FR-018-04, T008).
 */
export default async function AccessibilityStatementPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  const isRu = locale === 'ru'

  return (
    <main className="container mx-auto max-w-3xl space-y-8 px-4 py-12">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">
          {isRu ? 'Заявление о доступности' : 'Accessibility Statement'}
        </h1>
        <p className="text-sm text-neutral-500">
          {isRu
            ? 'Стандарт соответствия: WCAG 2.2 уровень AA · Европейский акт о доступности (EAA)'
            : 'Conformance target: WCAG 2.2 Level AA · European Accessibility Act (EAA)'}
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">
          {isRu ? 'Принятые меры доступности' : 'Measures to support accessibility'}
        </h2>
        <ul className="list-disc space-y-2 pl-6 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
          <li>
            {isRu
              ? 'Поля одноразового кода (OTP) поддерживают вставку из буфера обмена и автозаполнение (autocomplete="one-time-code", WCAG SC 3.3.8).'
              : 'One-time verification code (OTP) inputs allow pasting and password-manager / SMS / email autofill (autocomplete="one-time-code", WCAG SC 3.3.8).'}
          </li>
          <li>
            {isRu
              ? 'Все интерактивные элементы управления при бронировании и оплате имеют минимальный размер цели не менее 24×24 CSS px, включая состояние фокуса и при открытой экранной клавиатуре (WCAG SC 2.5.8).'
              : 'Interactive controls across booking and checkout maintain a minimum target size of at least 24×24 CSS px in focused states and with the virtual keyboard open (WCAG SC 2.5.8).'}
          </li>
          <li>
            {isRu
              ? 'Полная навигация с клавиатуры, семантическая разметка форм и видимые индикаторы фокуса.'
              : 'Full keyboard navigation, semantic form landmarks, status announcements, and visible focus indicators.'}
          </li>
        </ul>
      </section>

      <section id="cancellation-policy" className="space-y-3 rounded-lg border border-neutral-200 p-5">
        <h2 className="text-xl font-semibold">
          {isRu ? 'Политика отмены и защита от платёжных споров' : 'Cancellation Policy & Payment Dispute Evidence'}
        </h2>
        <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
          {isRu
            ? 'Актуальное окно бесплатной отмены отображается на каждом экране бронирования и фиксируется в момент записи. Персональные данные бронирований анонимизируются через 90 дней, при этом минимальный псевдонимизированный набор данных (идентификатор плательщика и солёные хеши IP/email) хранится 370 дней на основании законного интереса (ст. 6(1)(f) GDPR) исключительно для защиты от платёжных споров, после чего автоматически удаляется.'
            : 'The applicable free-cancellation window is shown during booking and recorded as a policy snapshot. Raw booking personal data is anonymized after 90 days; a minimal pseudonymous dispute-evidence record (payment customer identifier and salted IP/email hashes) is retained for 370 days under GDPR Art. 6(1)(f) legitimate interest for chargeback defence and automatically purged thereafter.'}
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">
          {isRu ? 'Обратная связь' : 'Feedback'}
        </h2>
        <p className="text-sm text-neutral-700 dark:text-neutral-300">
          {isRu
            ? 'Если вы столкнулись с барьером доступности на любой странице бронирования или оплаты, свяжитесь с поддержкой через контактные данные в нижней части сайта.'
            : 'If you encounter an accessibility barrier on any booking or checkout page, please contact support via the contact channels listed in the site footer.'}
        </p>
      </section>
    </main>
  )
}
