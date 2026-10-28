export default defineEventHandler(async event => {
  await event.context.administrator.requireAdmin(event)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  try { return await event.context.models.models() }
  catch { throw createError({ statusCode: 503, statusMessage: 'Model storage unavailable' }) }
})
