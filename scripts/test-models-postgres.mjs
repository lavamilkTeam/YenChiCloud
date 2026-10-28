import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import pg from 'pg'

const url = process.env.TEST_MANAGE_DATABASE_URL
if (!url) { console.log('Model PostgreSQL HTTP test skipped: set TEST_MANAGE_DATABASE_URL to a dedicated test database'); process.exit(0) }
if (!new URL(url).pathname.includes('_test')) throw new Error('A dedicated _test database is required')
const schema = 'models_test_' + randomBytes(8).toString('hex')
const database = new URL(url); database.searchParams.set('options', '-csearch_path=' + schema)
const admin = new pg.Client({ connectionString: url }), db = new pg.Client({ connectionString: database.href })
await admin.connect(); await admin.query(`CREATE SCHEMA "${schema}"`); await db.connect()
const gatewayToken = randomBytes(32).toString('hex'), encryptionKey = randomBytes(32).toString('hex')
const origin = 'http://127.0.0.1:3120'
let child, calls = 0
const upstream = createServer(async (req, res) => {
  const chunks = []; for await (const chunk of req) chunks.push(chunk)
  const input = JSON.parse(Buffer.concat(chunks).toString())
  assert.equal(input.model, 'fixture-upstream'); assert.equal(req.headers.authorization, 'Bearer fixture-upstream-key'); calls++
  if (input.stream) {
    assert.deepEqual(input.stream_options, { include_usage: true })
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.end(': heartbeat\n\ndata: {"choices":[{"delta":{"content":"fixture"},"finish_reason":"stop"}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}\n\ndata: [DONE]\n\n')
  } else { res.setHeader('Content-Type','application/json'); res.end(JSON.stringify({ choices: [{ message: { content: 'fixture' } }] })) }
})
async function start() {
  child = spawn(process.execPath, ['.output/server/index.mjs'], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env,
    NITRO_HOST: '127.0.0.1', NITRO_PORT: '3120', NUXT_LOCAL_ADMIN: 'true', NUXT_ADMIN_ORIGIN: origin,
    NUXT_DATABASE_URL: database.href, NUXT_ACCOUNT_DATABASE_URL: '', NUXT_INVENTORY_HOST: '', NUXT_INVENTORY_POSTGRES_URL: '',
    NUXT_MODELS_GATEWAY_TOKEN: gatewayToken, NUXT_MODELS_ENCRYPTION_KEY: encryptionKey,
  } })
  for (let i = 0; i < 100; i++) { try { if ((await fetch(origin + '/api/health')).ok) return } catch { /* Wait for the owned test server. */ } await new Promise(resolve => setTimeout(resolve, 100)) }
  throw new Error('Production model gateway failed to start')
}
async function stop() { if (child && child.exitCode === null) { const done = once(child, 'exit'); child.kill('SIGTERM'); await done } }
try {
  await db.query(await readFile(new URL('../ops/models.sql', import.meta.url), 'utf8'))
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening'); await start()
  const model = { id: 'fixture', name: 'Fixture', baseUrl: `http://127.0.0.1:${upstream.address().port}/v1`, upstreamModel: 'fixture-upstream', enabled: true, apiKey: 'fixture-upstream-key' }
  const saved = await fetch(origin + '/api/models', { method: 'PUT', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(model) })
  assert.equal(saved.status, 200); assert.equal((await saved.json()).hasKey, true)
  assert.notEqual((await db.query('SELECT secret FROM manage_model_endpoints')).rows[0].secret, model.apiKey)
  const headers = { Authorization: `Bearer ${gatewayToken}`, 'Content-Type': 'application/json' }
  assert.equal((await fetch(origin + '/api/model-gateway/v1/models')).status, 401)
  assert.equal((await (await fetch(origin + '/api/model-gateway/v1/models', { headers })).json()).data[0].id, 'fixture')
  for (const stream of [true, false]) {
    const response = await fetch(origin + '/api/model-gateway/v1/chat/completions', { method: 'POST', headers, body: JSON.stringify({ model: 'fixture', messages: [{ role: 'user', content: 'fixture' }], stream }) })
    assert.equal(response.status, 200); await response.text()
  }
  assert.equal(calls, 2)
  const rows = (await db.query('SELECT status,total_tokens FROM manage_model_usage ORDER BY started_at')).rows
  assert.equal(rows.length, 2); assert.deepEqual(rows.map(r => r.status), ['completed', 'completed']); assert.equal(rows[0].total_tokens, '15'); assert.equal(rows[1].total_tokens, null)
  await stop(); await start()
  const to = new Date(Date.now() + 60000).toISOString(), from = new Date(Date.now() - 86400000).toISOString()
  const usage = await (await fetch(origin + '/api/models/usage?' + new URLSearchParams({ from, to }))).json()
  assert.equal(usage.rows[0].requests, 2); assert.equal(usage.rows[0].unreported, 1); assert.equal(usage.rows[0].total, '15')
  console.log('Model PostgreSQL HTTP configuration, encrypted credentials, SSE/JSON token ledger and restart persistence: passed')
} finally { await stop(); upstream.closeAllConnections(); await new Promise(resolve => upstream.close(resolve)); await db.end(); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end() }
