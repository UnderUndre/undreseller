import { expect, test } from '@playwright/test'

test.describe('019 Catalog Import & Onboarding Admin Surface', () => {
  test('unauthenticated requests to catalog admin endpoints return 401', async ({ request }) => {
    const schemaRes = await request.get('/api/admin/catalog/schema')
    expect(schemaRes.status()).toBe(401)

    const readinessRes = await request.get('/api/admin/catalog/readiness')
    expect(readinessRes.status()).toBe(401)

    const publishRes = await request.post('/api/admin/catalog/batches/1/publish', {
      headers: { Authorization: 'Bearer fake-api-key' },
      data: {},
    })
    expect(publishRes.status()).toBe(403)
    const body = (await publishRes.json()) as { error?: string }
    expect(body.error).toBe('SESSION_REQUIRED_FOR_PUBLISH')
  })

  test('redirects unauthenticated browser visits to /admin/catalog-import to admin login', async ({
    page,
  }) => {
    await page.goto('/admin/catalog-import')
    await expect(page).toHaveURL(/\/admin\/(login|create-first-user)/)
  })
})
