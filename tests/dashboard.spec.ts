import { expect, test } from '@playwright/test'
import type { InventorySnapshot } from '../shared/contracts/inventory'

const fixture: InventorySnapshot = {
  host: 'test-server', state: 'ready', scanning: false, stale: false,
  scannedAt: '2026-10-27T08:00:00Z', attemptedAt: '2026-10-27T08:00:00Z', nextScanAt: '2026-10-27T08:05:00Z',
  sites: [{ name: 'example.test', path: '/www/site', status: '已启用', source: '宝塔站点登记' }],
  services: [{ name: 'api', kind: 'Docker', status: '运行中', location: '/opt/app → /app', ports: '8091', source: 'node' }],
  databases: [{ name: 'localdb', engine: 'PostgreSQL', host: '127.0.0.1', endpoint: '127.0.0.1:55432', location: '/var/lib/postgresql',
    source: 'PostgreSQL 系统目录', status: '已读取结构', usersScanned: true, userTables: [{ name: 'users', status: 'ready', truncated: true, records: Array.from({ length: 17 }, (_, i) => ({ id: String(i + 1), name: `Member ${i + 1}`, email: '', status: 'active', createdAt: '2026-10-27' })) }], tables: [{ name: 'users', categories: ['账号'], columns: [{ name: 'id', type: 'text' }, { name: 'username', type: 'varchar' }] },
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

test('four sections show sites, database locations and user rows, paginate and retain results on failure', async ({ page }) => {
  let fail = false, reads = 0, scans = 0
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/inventory', route => {
    reads++
    return route.fulfill({ status: fail ? 503 : 200, json: fail ? { message: 'unavailable' } : fixture })
  })
  await page.route('**/api/inventory/refresh', route => { scans++; return route.fulfill({ status: 202, json: fixture }) })
  await page.route('**/api/account-database', route => route.fulfill({ json: { state: 'connected', database: 'account_db' } }))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '首页', exact: true })).toBeVisible()
  await expect(page.getByText('account_db', { exact: true })).toBeVisible()
  const nav = page.getByRole('navigation', { name: '管理导航' })
  await expect(nav.getByRole('link')).toHaveText(['首页', '网站', '数据库', '用户'])
  await nav.getByRole('link', { name: '网站', exact: true }).click()
  await expect(page.getByRole('cell', { name: 'example.test', exact: true })).toBeVisible()
  await nav.getByRole('link', { name: '数据库', exact: true }).click()
  await expect(page.getByRole('columnheader')).toHaveText(['名称', '数据库类型', '所在位置'])
  await expect(page.getByText('/var/lib/postgresql', { exact: true })).toBeVisible()
  await nav.getByRole('link', { name: '用户', exact: true }).click()
  await expect(page.getByRole('cell', { name: 'Member 1', exact: true })).toBeVisible()
  await expect(page.getByText('localdb / users：仅展示前 200 条用户记录')).toBeVisible()
  await page.getByRole('button', { name: '下一页' }).click()
  await expect(page.getByRole('cell', { name: 'Member 17', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Member 1', exact: true })).toHaveCount(0)
  await page.getByLabel('筛选列表').fill('Member 3')
  await expect(page.getByRole('cell', { name: 'Member 3', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '下一页' })).toBeDisabled()
  await page.getByLabel('筛选列表').fill('')
  await page.getByRole('combobox', { name: '用户来源' }).click()
  await page.getByRole('option', { name: 'localdb / users · 127.0.0.1' }).click()
  await expect(page.getByRole('cell', { name: 'Member 1', exact: true })).toBeVisible()
  await page.getByRole('combobox', { name: '用户来源' }).click()
  await page.getByRole('option', { name: '全部用户表', exact: true }).click()
  fail = true
  const prior = reads
  await expect.poll(() => reads, { timeout: 8000 }).toBeGreaterThan(prior)
  await expect(page.getByRole('alert')).toContainText('无法读取扫描结果')
  await expect(page.getByRole('cell', { name: 'Member 1', exact: true })).toBeVisible()
  fail = false
  await page.getByRole('button', { name: '立即扫描', exact: true }).click()
  await expect.poll(() => scans).toBe(1)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: '用户', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  expect(errors).toEqual([])
})

test('user table failure, empty lists and incomplete collectors are visible', async ({ page }) => {
  await page.route('**/api/inventory', route => route.fulfill({ json: { ...fixture, databases: [
    { ...fixture.databases[0], usersScanned: false, userTables: [{ name: 'users', status: 'error', truncated: false, records: [] }] },
  ] } }))
  await page.goto('/?view=users')
  await expect(page.getByText('localdb / users：用户记录读取受限')).toBeVisible()
  await expect(page.getByText('部分数据库尚未完成用户扫描，请查看扫描范围与异常。')).toBeVisible()
  await expect(page.getByText('暂无匹配记录', { exact: true })).toBeVisible()
})
