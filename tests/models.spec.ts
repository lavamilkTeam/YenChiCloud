import { test, expect } from '@playwright/test'

test('model configuration and token totals stay usable on desktop and mobile', async ({ page }) => {
  const models = [{ id: 'fixture', name: 'Fixture model', baseUrl: 'http://provider.test/v1', upstreamModel: 'fixture-upstream', enabled: true, hasKey: true }]
  await page.route('**/api/models', async route => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON()
      expect(body.apiKey).toBe('fixture-secret')
      expect(body.id).toBe('fixture')
      return route.fulfill({ json: { ...models[0], name: body.name } })
    }
    return route.fulfill({ json: models })
  })
  await page.route('**/api/models/usage?*', route => route.fulfill({ json: { from: '2026-01-01', to: '2026-01-02', rows: [{ model: 'fixture', client: 'lmbox-web', requests: 3, completed: 2, failed: 1, pending: 0, unreported: 1, input: '40', output: '12', total: '52' }] } }))
  await page.goto('/models')
  await expect(page.getByRole('heading', { name: '模型 API', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '编辑 fixture' }).click()
  await expect(page.getByLabel('模型 ID', { exact: true })).toBeDisabled()
  await expect(page.getByLabel('API Key', { exact: true })).toHaveValue('')
  await page.getByLabel('API Key', { exact: true }).fill('fixture-secret')
  await page.getByRole('button', { name: '保存模型' }).click()
  await expect(page.getByLabel('API Key', { exact: true })).toHaveValue('')
  await expect(page.getByRole('cell', { name: '52', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('model APIs require administrator or service credentials before touching storage', async ({ request }) => {
  expect((await request.get('/api/models', { headers: { origin: 'https://foreign.test' } })).status()).toBe(403)
  expect((await request.put('/api/models', { headers: { origin: 'https://foreign.test' }, data: {} })).status()).toBe(403)
  expect((await request.get('/api/model-gateway/v1/models')).status()).toBe(401)
  expect((await request.post('/api/model-gateway/v1/chat/completions', { data: {} })).status()).toBe(401)
})
