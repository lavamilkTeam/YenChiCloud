import { expect, test } from '@playwright/test'
import type { InventorySnapshot } from '../shared/contracts/inventory'

const fixture: InventorySnapshot = {
  host: 'test-server', state: 'ready', scanning: false, stale: false,
  scannedAt: '2026-10-27T08:00:00Z', attemptedAt: '2026-10-27T08:00:00Z', nextScanAt: '2026-10-27T08:05:00Z',
  sites: [{ name: 'example.test', path: '/www/site', status: '已启用', source: '宝塔站点登记' }],
  services: [{ name: 'api', kind: 'Docker', status: '运行中', location: '/opt/app → /app', ports: '8091', source: 'node' }],
  databases: [{ name: 'localdb', engine: 'PostgreSQL', host: '127.0.0.1', endpoint: '127.0.0.1:55432', location: '/var/lib/postgresql',
    source: 'PostgreSQL 系统目录', status: '已读取结构', tables: [{ name: 'users', categories: ['账号'], columns: [{ name: 'username', type: 'varchar' }] },
      { name: 'documents', categories: ['文档', '文本'], columns: [{ name: 'body', type: 'text' }] }] }],
  files: [{ root: '/www/site', category: '文档', count: 4, bytes: 4096, examples: ['/www/site/guide.pdf'] }], issues: [],
}

test('health and inventory HTTP routes enforce the local administrator boundary', async ({ request }) => {
  const health = await request.get('/api/health')
  expect(await health.json()).toEqual({ status: 'ok', service: 'lavamilk-manage' })
  const inventory = await request.get('/api/inventory')
  expect(inventory.status()).toBe(200)
  expect(inventory.headers()['cache-control']).toBe('no-store')
  expect((await inventory.json()).state).toBe('unconfigured')
  expect(await (await request.get('/api/account-database')).json()).toEqual({ state: 'unconfigured', database: null })
  for (const path of ['/api/inventory', '/api/inventory/refresh', '/api/account-database']) {
    const response = await request.fetch(path, { method: path.endsWith('refresh') ? 'POST' : 'GET', headers: { Origin: 'https://evil.test' } })
    expect(response.status()).toBe(403)
  }
  expect((await request.get('/api/inventory', { headers: { 'X-Forwarded-For': '127.0.0.1' } })).status()).toBe(403)
})

test('overview shows locations and categories, polls, refreshes and retains data on network failure', async ({ page }) => {
  let fail = false, reads = 0, scans = 0
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/inventory', route => {
    reads++
    return route.fulfill({ status: fail ? 503 : 200, json: fail ? { message: 'unavailable' } : fixture })
  })
  await page.route('**/api/inventory/refresh', route => { scans++; return route.fulfill({ status: 202, json: fixture }) })
  await page.route('**/api/account-database', route => route.fulfill({ json: { state: 'connected', database: 'lavamilk_account' } }))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '概览', exact: true })).toBeVisible()
  await expect(page.getByText('lavamilk_account', { exact: true })).toBeVisible()
  await expect(page.getByText('已连接', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'localdb', exact: true })).toBeVisible()
  await expect(page.getByText('/var/lib/postgresql', { exact: true })).toBeVisible()
  const tabs = page.getByRole('group', { name: '资源类型' })
  await tabs.getByRole('button', { name: '数据分类', exact: true }).click()
  await expect(page.getByRole('heading', { name: '数据类型（按结构识别）' })).toBeVisible()
  await page.getByRole('button', { name: '账号 · 1', exact: true }).click()
  await expect(page.getByText('users', { exact: true })).toBeVisible()
  await expect(page.getByText('documents', { exact: true })).toHaveCount(0)
  await page.getByText('1 个字段', { exact: true }).click()
  await expect(page.getByText('username · varchar', { exact: true })).toBeVisible()
  await tabs.getByRole('button', { name: '文件类型', exact: true }).click()
  await expect(page.getByText('/www/site/guide.pdf', { exact: true })).toBeVisible()
  await tabs.getByRole('button', { name: '数据库', exact: true }).click()
  fail = true
  await expect.poll(() => reads, { timeout: 8000 }).toBeGreaterThan(1)
  await expect(page.getByRole('alert')).toContainText('无法读取扫描结果')
  await expect(page.getByRole('heading', { name: 'localdb', exact: true })).toBeVisible()
  fail = false
  await page.getByRole('button', { name: '立即扫描', exact: true }).click()
  await expect.poll(() => scans).toBe(1)
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  expect(errors).toEqual([])
})
