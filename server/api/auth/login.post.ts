export default defineEventHandler(async event => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of event.node.req.iterator({ destroyOnReturn: false })) {
    const buffer = Buffer.from(chunk)
    bytes += buffer.length
    if (bytes > 4096) {
      event.node.req.resume()
      throw createError({ statusCode: 413, statusMessage: 'Request too large' })
    }
    chunks.push(buffer)
  }
  let body: unknown
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw createError({ statusCode: 400, statusMessage: 'Invalid JSON' }) }
  return event.context.administrator.login(event, body)
})
