import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomBytes, scryptSync } from 'node:crypto'
import { createApp, defineEventHandler, readBody, toNodeListener } from 'h3'
import { createAdministrator } from '../administrator.ts'

test('administrator sessions require password, reject CSRF, expire and revoke on logout', async t => {
  let clock = Date.now()
  const records = new Map<string, number>()
  const store = { put: async (key: string, expiry: number) => { records.set(key, expiry) },
    has: async (key: string, now: number) => (records.get(key) || 0) > now,
    remove: async (key: string) => { records.delete(key) }, close: async () => {} }
  const salt = randomBytes(16).toString('hex')
  const password = 'test-only-not-a-production-password'
  const config = { localAdmin: false, origin: '', username: 'admin', databaseUrl: '', passwordHash: salt + ':' + scryptSync(password, salt, 64).toString('hex') }
  const auth = createAdministrator({ ...config, origin: 'http://127.0.0.1' }, { store, now: () => clock })
  // Construct the public service with the actual listening origin.
  let current = auth
  const app = createApp().use(defineEventHandler(async event => {
    if (event.path === '/login') return current.login(event, await readBody(event))
    if (event.path === '/logout') return current.logout(event)
    if (event.path === '/protected') { await current.requireAdmin(event); return { ok: true } }
    return current.session(event)
  }))
  const server = createServer(toNodeListener(app))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
  const address = server.address(); assert(address && typeof address === 'object')
  config.origin = `http://127.0.0.1:${address.port}`
  current = createAdministrator(config, { store, now: () => clock })
  const send = (path: string, body?: unknown, cookie?: string, origin = config.origin) => fetch(config.origin + path, {
    method: body ? 'POST' : 'GET', headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  assert.equal((await send('/protected')).status, 401)
  assert.equal((await send('/login', { username: 'admin', password: 'wrong' })).status, 401)
  assert.equal((await send('/login', { username: 'admin', password }, undefined, 'https://evil.test')).status, 403)
  const response = await send('/login', { username: 'admin', password })
  assert.equal(response.status, 200)
  const setCookie = response.headers.get('set-cookie')!; assert.match(setCookie, /HttpOnly/i); assert.match(setCookie, /SameSite=Strict/i)
  const cookie = setCookie.split(';')[0]!
  assert.equal((await send('/protected', undefined, cookie)).status, 200)
  assert(![...records.keys()].some(key => cookie.includes(key)))
  assert.equal((await send('/protected', {}, cookie, 'https://evil.test')).status, 403)
  assert.equal((await send('/logout', {}, cookie)).status, 200)
  assert.equal((await send('/protected', undefined, cookie)).status, 401)
  const again = await send('/login', { username: 'admin', password })
  const againCookie = again.headers.get('set-cookie')!.split(';')[0]!
  clock += 9 * 3600000
  assert.equal((await send('/protected', undefined, againCookie)).status, 401)
  for (let i = 0; i < 10; i++) assert.equal((await send('/login', { username: 'admin', password: 'bad' })).status, 401)
  assert.equal((await send('/login', { username: 'admin', password })).status, 429)
})
