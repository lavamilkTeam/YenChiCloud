export default defineEventHandler(async event => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  try { await event.context.administrator.ready(); await event.context.accounts.ready() }
  catch { throw createError({ statusCode: 503, statusMessage: 'Service is not ready' }) }
  return { status: 'ok' }
})
