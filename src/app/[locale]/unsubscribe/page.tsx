import React from 'react'

import { UnsubscribeConfirm } from '@/components/booking/UnsubscribeConfirm'

export default async function UnsubscribePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ token?: string }>
}) {
  const { locale } = await params
  const { token = '' } = await searchParams
  const isRu = locale === 'ru'

  return (
    <main className="container mx-auto max-w-xl py-16 px-4">
      <h1 className="mb-4 text-2xl font-bold">
        {isRu ? 'Управление уведомлениями' : 'Manage messaging preferences'}
      </h1>
      <p className="mb-6 text-sm text-neutral-600 dark:text-neutral-400">
        {isRu
          ? 'Вы можете в любой момент отказаться от напоминаний о повторной записи и запросов отзывов.'
          : 'You can opt out of rebooking reminders and post-visit review requests at any time.'}
      </p>
      <UnsubscribeConfirm token={token} isRu={isRu} />
    </main>
  )
}
