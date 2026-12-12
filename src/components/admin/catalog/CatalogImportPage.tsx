import type { AdminViewServerProps } from 'payload'
import { DefaultTemplate } from '@payloadcms/next/templates'
import { redirect } from 'next/navigation'
import React from 'react'

import { hasMinimumRole } from '@/access/roles'

import { CatalogImportView } from './CatalogImportView'

/**
 * Custom Payload Admin View registered at `/admin/catalog-import` (spec 019).
 * Redirects unauthenticated or non-OWNER users to `/admin/login` before
 * rendering the admin template.
 */
export const CatalogImportPage: React.FC<AdminViewServerProps> = ({
  initPageResult,
  params,
  searchParams,
}) => {
  const user = initPageResult.req.user as { roles?: string[] | null } | null | undefined
  if (!user || !hasMinimumRole(user.roles, 'OWNER')) {
    redirect('/admin/login?redirect=/admin/catalog-import')
  }

  return (
    <DefaultTemplate
      i18n={initPageResult.req.i18n}
      locale={initPageResult.locale}
      params={params}
      payload={initPageResult.req.payload}
      permissions={initPageResult.permissions}
      searchParams={searchParams}
      user={initPageResult.req.user || undefined}
      visibleEntities={initPageResult.visibleEntities}
    >
      <CatalogImportView />
    </DefaultTemplate>
  )
}
