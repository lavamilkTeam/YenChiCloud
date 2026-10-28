import { createError, getHeader, getRequestWebStream, type H3Event } from 'h3'

/** Bounded JSON transport for model-management and completion endpoints. */
export async function readModelBody(event: H3Event, limit: number): Promise<unknown> {
  if (!getHeader(event, 'content-type')?.startsWith('application/json')) throw createError({ statusCode: 415, statusMessage: 'JSON required' })
  if (Number(getHeader(event, 'content-length') || 0) > limit) throw createError({ statusCode: 413, statusMessage: 'Request too large' })
  const stream = getRequestWebStream(event)
  if (!stream) throw createError({ statusCode: 400, statusMessage: 'Body required' })
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []; let size = 0
  try {
    while (true) {
      const result = await reader.read()
      if (result.done) break
      size += result.value.byteLength
      if (size > limit) { await reader.cancel(); throw createError({ statusCode: 413, statusMessage: 'Request too large' }) }
      chunks.push(result.value)
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
    catch { throw createError({ statusCode: 400, statusMessage: 'Invalid JSON' }) }
  } finally { reader.releaseLock() }
}
