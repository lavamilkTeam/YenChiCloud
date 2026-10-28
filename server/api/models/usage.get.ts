export default defineEventHandler(async event => {
  await event.context.administrator.requireAdmin(event)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const query = getQuery(event)
  try { return await event.context.models.usage(String(query.from || ''), String(query.to || '')) }
  catch (error) {
    if (error && typeof error === 'object' && 'statusCode' in error) throw error
    throw createError({ statusCode: 503, statusMessage: 'Usage storage unavailable' })
  }
})
