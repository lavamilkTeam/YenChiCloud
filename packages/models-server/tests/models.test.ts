import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createModelGateway, type ModelStore, type StoredModel, type UsageRecord } from '../index.ts'
function fixture(fetcher?: typeof fetch) {
  const models = new Map<string, StoredModel>(), ledger = new Map<string, UsageRecord>()
  const store: ModelStore = {
    models: async () => [...models.values()], put: async m => { models.set(m.id, m) },
    begin: async r => { assert.ok(!ledger.has(r.id)); ledger.set(r.id, r) },
    finish: async (id, status, usage) => { const r = ledger.get(id)!; if (r.status === 'pending') Object.assign(r, { status, usage }) },
    usage: async () => [], close: async () => {},
  }
  const gateway = createModelGateway({ databaseUrl: '', encryptionKey: 'a'.repeat(64), gatewayToken: 'test-token-'.repeat(4) }, { store, fetch: fetcher })
  const save = () => gateway.save({ id: 'test-model', name: 'Test model', upstreamModel: 'fixture', baseUrl: 'http://provider.test/v1', enabled: true, apiKey: 'test-secret' })
  const request = (stream = false) => gateway.complete({ model: 'test-model', messages: [{ role: 'user', content: 'fixture' }], stream }, new AbortController().signal)
  return { models, ledger, gateway, save, request }
}
const tokens = { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18, prompt_tokens_details: { cached_tokens: 3 }, completion_tokens_details: { reasoning_tokens: 2 } }
test('encrypted keys are never returned; gateway tokens are separate from administrator authorization', async () => {
  const f = fixture(); const item = await f.save()
  assert.equal(item.hasKey, true); assert.ok(!JSON.stringify(item).includes('test-secret'))
  assert.ok(!f.models.get('test-model')!.secret.includes('test-secret'))
  assert.throws(() => f.gateway.authorize('Bearer test-secret'))
  f.gateway.authorize('Bearer ' + 'test-token-'.repeat(4))
  await f.gateway.save({ ...item, hasKey: undefined }).then(() => assert.fail(), () => {})
  const { hasKey: _, ...edit } = item
  await f.gateway.save({ ...edit, name: 'Edited' })
  assert.equal((await f.gateway.models())[0]!.hasKey, true)
  await f.gateway.save({ ...edit, apiKey: '' })
  assert.equal((await f.gateway.models())[0]!.hasKey, false)
})
test('JSON usage records input/output/total once, excluding token subcategories', async () => {
  let calls = 0
  const f = fixture((async (_url, init) => {
    calls++; assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer test-secret')
    assert.equal(JSON.parse(String(init?.body)).model, 'fixture')
    return Response.json({ choices: [{ message: { content: 'done' } }], usage: tokens })
  }) as typeof fetch)
  await f.save(); const result = await f.request(); await new Response(result.stream).text()
  assert.equal(calls, 1); assert.deepEqual([...f.ledger.values()][0]!.usage, { input: 11, output: 7, total: 18 })
  assert.equal([...f.ledger.values()][0]!.status, 'completed')
})
test('SSE heartbeat, split frames, tool calls and duplicate usage snapshots are preserved without double counting', async () => {
  const text = ': heartbeat\n\ndata: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"calculate","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}\n\n'
    + `data: ${JSON.stringify({ choices: [], usage: tokens })}\n\ndata: ${JSON.stringify({ choices: [], usage: tokens })}\n\ndata: [DONE]\n\n`
  const f = fixture((async (_url, init) => {
    assert.deepEqual(JSON.parse(String(init?.body)).stream_options, { include_usage: true })
    return new Response(new ReadableStream({ start(c) { for (const part of text.match(/.{1,7}|\n/g) || []) c.enqueue(new TextEncoder().encode(part)); c.close() } }), { headers: { 'Content-Type': 'text/event-stream' } })
  }) as typeof fetch)
  await f.save(); const r = await f.request(true)
  assert.equal(await new Response(r.stream).text(), text)
  assert.deepEqual([...f.ledger.values()][0]!.usage, { input: 11, output: 7, total: 18 })
})
test('missing usage is unknown, provider failure is not retried, disabled models cannot run', async () => {
  let calls = 0
  const f = fixture((async () => { calls++; return calls === 1 ? Response.json({ choices: [{ message: { content: 'done' } }] }) : new Response('secret upstream error', { status: 500 }) }) as typeof fetch)
  const model = await f.save(); await new Response((await f.request()).stream).text()
  assert.equal([...f.ledger.values()][0]!.usage, null)
  await assert.rejects(f.request(), /provider rejected/); assert.equal(calls, 2)
  assert.equal([...f.ledger.values()][1]!.status, 'failed')
  const { hasKey: _, ...edit } = model; await f.gateway.save({ ...edit, enabled: false })
  await assert.rejects(f.request(), /unavailable/); assert.equal(calls, 2)
})
test('malformed/incomplete SSE fails and cancellation finalizes its ledger entry', async () => {
  const f = fixture((async () => new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n', { headers: { 'Content-Type': 'text/event-stream' } })) as typeof fetch)
  await f.save(); await assert.rejects(new Response((await f.request(true)).stream).text())
  assert.equal([...f.ledger.values()][0]!.status, 'failed')
  const r = await f.request(true); await r.stream.cancel()
  assert.equal([...f.ledger.values()][1]!.status, 'failed')
})
test('enforces six in-flight requests and releases slots after cancellation', async () => {
  let calls = 0
  const f = fixture((async () => { calls++; return new Response(new ReadableStream(), { headers: { 'Content-Type': 'text/event-stream' } }) }) as typeof fetch)
  await f.save(); const requests = await Promise.all(Array.from({ length: 6 }, () => f.request(true)))
  await assert.rejects(f.request(true), /busy/); assert.equal(calls, 6)
  await Promise.all(requests.map(r => r.stream.cancel()))
  await (await f.request(true)).stream.cancel(); assert.equal(calls, 7)
})
