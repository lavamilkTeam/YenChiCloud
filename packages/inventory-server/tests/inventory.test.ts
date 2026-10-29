import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createInventoryService } from '../index.ts'

const empty = () => ({ sites: [], services: [], databases: [], files: [], issues: [] })
const config = { host: 'server.test', user: 'root', port: 22 }

test('classifies schema metadata and never forwards extra secret properties', async () => {
  const service = createInventoryService(config, { script: async () => '', remote: async () => ({ ...empty(),
    password: 'must-not-leak',
    databases: [{ name: 'app', engine: 'MySQL', host: '服务器', password: 'must-not-leak',
      tables: [{ name: 'community_users', password: 'must-not-leak', columns: [{ name: 'username', type: 'varchar', value: 'must-not-leak' }] },
        { name: 'documents', columns: [{ name: 'body', type: 'text' }] }, { name: 'opaque', columns: [] }] }],
  }) })
  await service.refresh()
  const snapshot = service.get()
  assert.equal(snapshot.state, 'ready')
  assert.equal(snapshot.databases[0]?.host, 'server.test')
  assert.deepEqual(snapshot.databases[0]?.tables.map(t => t.categories), [['账号'], ['文档', '文本'], ['其他']])
  assert(!JSON.stringify(snapshot).includes('must-not-leak'))
})

test('coalesces refresh requests, throttles repeats and retains prior result on failure', async () => {
  let now = 100000, calls = 0, fail = false
  let release: () => void = () => {}
  const service = createInventoryService(config, { now: () => now, script: async () => '', remote: async () => {
    calls++
    if (fail) throw new Error('secret-error-detail')
    await new Promise<void>(resolve => { release = resolve })
    return { ...empty(), sites: [{ name: 'example', path: '/www/site' }] }
  } })
  const first = service.refresh(), second = service.refresh()
  assert.equal(first, second)
  assert.equal(service.get().scanning, true)
  release(); await first
  assert.equal(service.get().sites.length, 1)
  const completed = service.get().scannedAt
  await service.refresh(); assert.equal(calls, 1)
  now += 31000; fail = true
  await service.refresh()
  assert.equal(calls, 2)
  assert.equal(service.get().state, 'error')
  assert.equal(service.get().stale, true)
  assert.equal(service.get().sites.length, 1)
  assert.equal(service.get().scannedAt, completed)
  assert(!JSON.stringify(service.get()).includes('secret-error-detail'))
})

test('isolates remote and local source failures and reports incomplete coverage', async () => {
  const service = createInventoryService({ ...config, postgresUrl: 'postgresql://private' }, {
    script: async () => '', remote: async () => { throw new Error('ssh') },
    postgres: async () => ({ ...empty(), databases: [{ name: 'local', host: '127.0.0.1', tables: [] }] }),
  })
  await service.refresh()
  assert.equal(service.get().state, 'partial')
  assert.equal(service.get().databases[0]?.name, 'local')
  assert.equal(service.get().issues.length, 1)
  const incomplete = createInventoryService(config, { script: async () => '', remote: async () => ({ ...empty(), issues: ['数量上限'] }) })
  await incomplete.refresh(); assert.equal(incomplete.get().state, 'partial')
})

test('unconfigured collectors never connect; malformed response fails closed', async () => {
  const absent = createInventoryService({ ...config, host: '' }, { script: async () => { throw new Error('must not read') } })
  await absent.refresh(); assert.equal(absent.get().state, 'unconfigured')
  const bad = createInventoryService(config, { script: async () => '', remote: async () => ({ password: 'secret' }) })
  await bad.refresh(); assert.equal(bad.get().state, 'error')
  assert.equal(bad.get().databases.length, 0)
})


test('user identities are bounded and allow-listed, with sessions and unknown account tables excluded', async () => {
  const columns = ['id', 'username', 'email', 'password_hash'].map(name => ({ name, type: 'text' }))
  const service = createInventoryService(config, { script: async () => '', remote: async () => ({ ...empty(),
    databases: [{ name: 'accounts', usersScanned: true, tables: [
      { name: 'public.account_users', columns }, { name: 'sessions', columns }, { name: 'accounts', columns: [{ name: 'token', type: 'text' }] },
    ], userTables: [
      { name: 'public.account_users', status: 'ready', truncated: true, records: Array.from({ length: 210 }, (_, id) => ({ id: String(id), name: 'a'.repeat(200), email: 'person@example.test', password_hash: 'must-not-leak', token: 'must-not-leak' })) },
      { name: 'sessions', status: 'ready', records: [{ id: 'must-not-leak' }] },
      { name: 'accounts', status: 'ready', records: [{ id: 'must-not-leak' }] },
    ] }],
  }) })
  await service.refresh()
  const db = service.get().databases[0]!
  assert.equal(db.usersScanned, true)
  assert.equal(db.userTables?.length, 1)
  assert.equal(db.userTables?.[0]?.truncated, true)
  assert.equal(db.userTables?.[0]?.records.length, 200)
  assert.equal(db.userTables?.[0]?.records[0]?.name.length, 160)
  assert(!JSON.stringify(service.get()).includes('must-not-leak'))
})
