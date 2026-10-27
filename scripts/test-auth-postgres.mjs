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
const accountSchema = 'accounts_test_' + randomBytes(8).toString('hex')
const accountUrl = new URL(url)
accountUrl.searchParams.set('options', '-csearch_path=' + accountSchema)
const accounts = new pg.Client({ connectionString: accountUrl.href })
let child
try {
  await client.query(await readFile(new URL('../ops/schema.sql', import.meta.url), 'utf8'))
  await client.query(`CREATE SCHEMA "${accountSchema}"`)
  await accounts.connect()
  await accounts.query(await readFile(new URL('../ops/accounts/001-initial.sql', import.meta.url), 'utf8'))
  const userId = (await accounts.query("INSERT INTO account_users(display_name) VALUES ('测试账号') RETURNING id")).rows[0].id
  const platformIds = (await accounts.query("INSERT INTO account_platforms(code,name) VALUES ('website','官网'),('future-app','后续平台') RETURNING id")).rows.map(row => row.id)
  for (const id of platformIds) await accounts.query('INSERT INTO account_memberships(user_id,platform_id) VALUES ($1,$2)', [userId, id])
  await accounts.query("INSERT INTO account_identities(user_id,provider,subject) VALUES ($1,'github','fixture-id')", [userId])
  await assert.rejects(accounts.query("INSERT INTO account_identities(user_id,provider,subject) VALUES ($1,'github','fixture-id')", [userId]), { code: '23505' })
  await assert.rejects(accounts.query('INSERT INTO account_memberships(user_id,platform_id) VALUES (gen_random_uuid(),$1)', [platformIds[0]]), { code: '23503' })
  assert.equal((await accounts.query('SELECT count(*) FROM account_memberships WHERE user_id=$1', [userId])).rows[0].count, '2')
  const salt = randomBytes(16).toString('hex'), password = randomBytes(24).toString('hex')
  const origin = 'http://127.0.0.1:3102'
  child = spawn(process.execPath, ['.output/server/index.mjs'], { stdio: ['ignore', 'ignore', 'inherit'], env: {
    ...process.env, NITRO_HOST: '127.0.0.1', NITRO_PORT: '3102', NUXT_LOCAL_ADMIN: 'false', NUXT_ADMIN_ORIGIN: origin,
    NUXT_ADMIN_USERNAME: 'admin', NUXT_ADMIN_PASSWORD_HASH: salt + ':' + scryptSync(password, salt, 64).toString('hex'),
    NUXT_DATABASE_URL: url, NUXT_INVENTORY_HOST: '', NUXT_INVENTORY_POSTGRES_URL: '',
    NUXT_ACCOUNT_DATABASE_URL: accountUrl.href,
  } })
  let ready = false
  for (let i = 0; i < 50; i++) {
    try { ready = (await fetch(origin + '/api/ready')).ok; if (ready) break } catch { /* wait for owned test process */ }
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert(ready, 'Production server and session database must become ready')
  assert.equal((await fetch(origin + '/api/inventory')).status, 401)
  assert.equal((await fetch(origin + '/api/account-database')).status, 401)
  const response = await fetch(origin + '/api/auth/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password }) })
  assert.equal(response.status, 200)
  const cookie = response.headers.get('set-cookie').split(';')[0]
  assert.equal((await fetch(origin + '/api/inventory', { headers: { Cookie: cookie } })).status, 200)
  assert.deepEqual(await (await fetch(origin + '/api/account-database', { headers: { Cookie: cookie } })).json(), { state: 'connected', database: decodeURIComponent(new URL(url).pathname.slice(1)) })
  await accounts.query('DELETE FROM account_schema')
  assert.equal((await fetch(origin + '/api/ready')).status, 503)
  assert.deepEqual(await (await fetch(origin + '/api/account-database', { headers: { Cookie: cookie } })).json(), { state: 'unavailable', database: null })
  await accounts.query('INSERT INTO account_schema(version) VALUES (1)')
  assert.equal((await fetch(origin + '/api/ready')).status, 200)
  assert.equal((await fetch(origin + '/api/inventory/refresh', { method: 'POST', headers: { Cookie: cookie, Origin: 'https://evil.test' } })).status, 403)
  assert.equal((await client.query('SELECT count(*) FROM manage_sessions WHERE token_hash=$1', [cookie.split('=')[1]])).rows[0].count, '0')
  assert.equal((await fetch(origin + '/api/auth/logout', { method: 'POST', headers: { Cookie: cookie, Origin: origin } })).status, 200)
  assert.equal((await fetch(origin + '/api/inventory', { headers: { Cookie: cookie } })).status, 401)
  assert.equal((await fetch(origin + '/api/auth/login', { method: 'POST', headers: { Origin: origin }, body: 'x'.repeat(5000) })).status, 413)
  console.log('PostgreSQL HTTP authorization, account binding, schema readiness, cross-platform identity constraints, sessions, logout, CSRF and body limit: passed')
} finally {
  if (child && child.exitCode === null) {
    child.kill('SIGTERM')
    await new Promise(resolve => child.once('exit', resolve))
  }
  await accounts.end()
  await client.query(`DROP SCHEMA IF EXISTS "${accountSchema}" CASCADE`)
  await client.end()
}
