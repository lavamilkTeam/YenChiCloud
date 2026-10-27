import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { createApp, defineEventHandler, toNodeListener } from 'h3'
import { requireLocalAdministrator } from '../index.ts'

test('local administrator gate denies disabled, foreign and proxy-origin requests', async t => {
  let enabled = true, origin = ''
  const app = createApp().use(defineEventHandler(event => {
    requireLocalAdministrator(event, { enabled, origin })
    return { ok: true }
  }))
  const server = createServer(toNodeListener(app))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
  const address = server.address()
  assert(address && typeof address === 'object')
  origin = `http://127.0.0.1:${address.port}`
  assert.equal((await fetch(origin)).status, 200)
  const status = (headers: Record<string, string>) => new Promise<number | undefined>((resolve, reject) => {
    const req = request(origin, { headers }, response => { response.resume(); resolve(response.statusCode) })
    req.on('error', reject); req.end()
  })
  for (const headers of [{ Origin: 'https://evil.test' }, { Host: 'evil.test' }, { 'X-Forwarded-For': '127.0.0.1' },
    { 'X-Forwarded-Host': new URL(origin).host }, { Forwarded: 'for=127.0.0.1' }]) {
    assert.equal(await status(headers), 403, JSON.stringify(headers))
  }
  enabled = false
  assert.equal((await fetch(origin)).status, 403)
})
