import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createError } from 'h3'
import type { ModelEndpoint, ModelUsageReport } from '../../shared/contracts/models.ts'
import { postgresModels, type ModelStore, type StoredModel } from './lib/store.ts'
import { UsageObserver } from './lib/usage.ts'
export type { ModelStore, StoredModel, UsageRecord } from './lib/store.ts'

interface Config { databaseUrl: string; encryptionKey: string; gatewayToken: string }
const error = (code: number, message: string) => createError({ statusCode: code, statusMessage: message })
export function createModelGateway(config: Config, deps: { store?: ModelStore; fetch?: typeof fetch } = {}) {
  const store = deps.store || (config.databaseUrl ? postgresModels(config.databaseUrl) : null)
  const fetcher = deps.fetch || fetch
  const encryptionKey = /^[a-fA-F0-9]{64}$/.test(config.encryptionKey) ? Buffer.from(config.encryptionKey, 'hex') : null
  let active = 0
  const running = new Set<AbortController>()
  function ready() { if (!store || !encryptionKey) throw error(503, 'Model management is not configured'); return store }
  function encrypt(text: string) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey!, iv)
    const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
    return [iv, cipher.getAuthTag(), data].map(v => v.toString('base64')).join('.')
  }
  function decrypt(text: string) {
    const [iv, tag, data] = text.split('.').map(v => Buffer.from(v, 'base64'))
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey!, iv!)
    decipher.setAuthTag(tag!); return Buffer.concat([decipher.update(data!), decipher.final()]).toString('utf8')
  }
  function authorize(header: string | undefined) {
    if (config.gatewayToken.length < 32 || !header || !timingSafeEqual(createHash('sha256').update(header).digest(), createHash('sha256').update(`Bearer ${config.gatewayToken}`).digest())) throw error(401, 'Gateway authentication required')
  }
  const publicModel = (m: StoredModel): ModelEndpoint => ({ id: m.id, name: m.name, baseUrl: m.baseUrl, upstreamModel: m.upstreamModel, enabled: m.enabled, hasKey: !!m.secret })
  async function models() { return (await ready().models()).map(publicModel) }
  async function save(input: unknown) {
    const db = ready()
    const m = input as Record<string, unknown> | null
    if (!m || typeof m !== 'object' || Array.isArray(m) || Object.keys(m).some(k => !['id','name','baseUrl','upstreamModel','enabled','apiKey'].includes(k))
      || typeof m.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(m.id) || typeof m.name !== 'string' || !m.name.trim() || m.name.length > 120
      || typeof m.baseUrl !== 'string' || typeof m.upstreamModel !== 'string' || !m.upstreamModel.trim() || m.upstreamModel.length > 200 || typeof m.enabled !== 'boolean'
      || m.apiKey !== undefined && (typeof m.apiKey !== 'string' || m.apiKey.length > 4096 || /[\r\n]/.test(m.apiKey))) throw error(400, 'Invalid model configuration')
    let url: URL
    try { url = new URL(m.baseUrl) } catch { throw error(400, 'Invalid provider URL') }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.href.length > 2048) throw error(400, 'Invalid provider URL')
    // Only administrators can configure private upstream destinations; clients select an ID.
    const previous = (await db.models()).find(item => item.id === m.id)
    const secret = m.apiKey === undefined ? previous?.secret || '' : m.apiKey ? encrypt(m.apiKey as string) : ''
    const result: StoredModel = { id: m.id, name: m.name.trim(), baseUrl: url.href.replace(/\/+$/, ''), upstreamModel: m.upstreamModel.trim(), enabled: m.enabled, secret }
    await db.put(result); return publicModel(result)
  }
  async function usage(from: string, to: string): Promise<ModelUsageReport> {
    const start = Date.parse(from), end = Date.parse(to)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end || end - start > 366 * 86400000) throw error(400, 'Select a date range of at most 366 days')
    return { from: new Date(start).toISOString(), to: new Date(end).toISOString(), rows: await ready().usage(new Date(start).toISOString(), new Date(end).toISOString()) }
  }
  async function complete(body: unknown, signal: AbortSignal) {
    const db = ready(), input = body as Record<string, unknown> | null
    if (!input || typeof input.model !== 'string' || !Array.isArray(input.messages) || !input.messages.length || input.messages.length > 256
      || input.stream !== undefined && typeof input.stream !== 'boolean' || Buffer.byteLength(JSON.stringify(input)) > 2 * 1024 * 1024) throw error(400, 'Invalid chat request')
    if (active >= 6) throw error(429, 'Model gateway is busy')
    active++
    const controller = new AbortController(); running.add(controller)
    const cancel = () => controller.abort(); signal.addEventListener('abort', cancel, { once: true })
    const timer = setTimeout(cancel, 200000)
    let id: string | undefined, reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    const observer = new UsageObserver(false)
    let observed = observer, released = false
    function release() { if (released) return; released = true; clearTimeout(timer); signal.removeEventListener('abort', cancel); running.delete(controller); active-- }
    async function failed() { try { if (id) await db.finish(id, 'failed', observed.usage) } finally { controller.abort(); await reader?.cancel().catch(() => {}); release() } }
    try {
      if (signal.aborted) throw new Error('Cancelled')
      const model = (await db.models()).find(m => m.id === input.model && m.enabled)
      if (!model) throw error(404, 'Model is unavailable')
      id = randomUUID()
      await db.begin({ id, model: model.id, client: 'lmbox-web', status: 'pending', usage: null })
      const outbound: Record<string, unknown> = { model: model.upstreamModel }
      for (const key of ['messages','tools','tool_choice','parallel_tool_calls','stream','temperature','top_p','max_tokens','max_completion_tokens','reasoning_effort','stop','response_format']) if (input[key] !== undefined) outbound[key] = input[key]
      if (input.stream === true) outbound.stream_options = { include_usage: true }
      const response = await fetcher(`${model.baseUrl}/chat/completions`, { method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', ...(model.secret ? { Authorization: `Bearer ${decrypt(model.secret)}` } : {}) }, body: JSON.stringify(outbound) })
      if (!response.ok || !response.body) { await response.body?.cancel(); throw error(502, 'Model provider rejected the request') }
      const streaming = response.headers.get('content-type')?.includes('text/event-stream') === true
      if (!streaming && !response.headers.get('content-type')?.includes('application/json')) { await response.body.cancel(); throw error(502, 'Invalid provider response type') }
      observed = new UsageObserver(streaming); reader = response.body.getReader()
      let bytes = 0
      const stream = new ReadableStream<Uint8Array>({
        async pull(sink) {
          try {
            const next = await reader!.read()
            if (next.done) { observed.finish(); await db.finish(id!, 'completed', observed.usage); release(); sink.close(); return }
            bytes += next.value.length
            if (bytes > 8 * 1024 * 1024) throw new Error('Provider response too large')
            observed.push(next.value); sink.enqueue(next.value)
          } catch { try { await failed() } finally { sink.error(new Error('Model response interrupted')) } }
        },
        async cancel() { await failed() },
      })
      return { stream, contentType: streaming ? 'text/event-stream' : 'application/json', requestId: id }
    } catch (cause) {
      await failed()
      if (cause && typeof cause === 'object' && 'statusCode' in cause) throw cause
      throw error(502, 'Model request failed')
    }
  }
  return { models, save, usage, complete, authorize,
    async available() { return { object: 'list', data: (await models()).filter(m => m.enabled).map(m => ({ id: m.id, object: 'model', owned_by: 'lmbox' })) } },
    async close() { for (const controller of running) controller.abort(); await store?.close() },
  }
}
