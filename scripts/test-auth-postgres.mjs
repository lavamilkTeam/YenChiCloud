import assert from 'node:assert/strict'
import { randomBytes, scryptSync } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import pg from 'pg'

const url = process.env.TEST_MANAGE_DATABASE_URL
if (!url) {
  console.log('PostgreSQL HTTP test skipped: set TEST_MANAGE_DATABASE_URL to a dedicated test database')
  process.exit(0)
}
if (!new URL(url).pathname.includes('_test')) throw new Error('A dedicated _test database is required')
const client = new pg.Client({ connectionString: url })
await client.connect()
let child
try {
  await client.query(await readFile(new URL('../ops/schema.sql', import.meta.url), 'utf8'))
  const salt = randomBytes(16).toString('hex'), password = randomBytes(24).toString('hex')
  const origin = 'http://127.0.0.1:3102'
  child = spawn(process.execPath, ['.output/server/index.mjs'], { stdio: ['ignore', 'ignore', 'inherit'], env: {
    ...process.env, NITRO_HOST: '127.0.0.1', NITRO_PORT: '3102', NUXT_LOCAL_ADMIN: 'false', NUXT_ADMIN_ORIGIN: origin,
    NUXT_ADMIN_USERNAME: 'admin', NUXT_ADMIN_PASSWORD_HASH: salt + ':' + scryptSync(password, salt, 64).toString('hex'),
    NUXT_DATABASE_URL: url, NUXT_INVENTORY_HOST: '', NUXT_INVENTORY_POSTGRES_URL: '',
  } })
  let ready = false
  for (let i = 0; i < 50; i++) {
    try { ready = (await fetch(origin + '/api/ready')).ok; if (ready) break } catch { /* wait for owned test process */ }
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert(ready, 'Production server and session database must become ready')
  assert.equal((await fetch(origin + '/api/inventory')).status, 401)
  const response = await fetch(origin + '/api/auth/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password }) })
  assert.equal(response.status, 200)
  const cookie = response.headers.get('set-cookie').split(';')[0]
  assert.equal((await fetch(origin + '/api/inventory', { headers: { Cookie: cookie } })).status, 200)
  assert.equal((await fetch(origin + '/api/inventory/refresh', { method: 'POST', headers: { Cookie: cookie, Origin: 'https://evil.test' } })).status, 403)
  assert.equal((await client.query('SELECT count(*) FROM manage_sessions WHERE token_hash=$1', [cookie.split('=')[1]])).rows[0].count, '0')
  assert.equal((await fetch(origin + '/api/auth/logout', { method: 'POST', headers: { Cookie: cookie, Origin: origin } })).status, 200)
  assert.equal((await fetch(origin + '/api/inventory', { headers: { Cookie: cookie } })).status, 401)
  assert.equal((await fetch(origin + '/api/auth/login', { method: 'POST', headers: { Origin: origin }, body: 'x'.repeat(5000) })).status, 413)
  console.log('PostgreSQL production HTTP login, authorization, session hashing, logout, CSRF and body limit: passed')
} finally {
  if (child && child.exitCode === null) {
    child.kill('SIGTERM')
    await new Promise(resolve => child.once('exit', resolve))
  }
  await client.end()
}
