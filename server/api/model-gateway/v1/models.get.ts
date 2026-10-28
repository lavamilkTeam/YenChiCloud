export default defineEventHandler(async event => {
  event.context.models.authorize(getHeader(event, 'authorization'))
  setResponseHeader(event, 'Cache-Control', 'no-store')
  try { return await event.context.models.available() }
  catch { throw createError({ statusCode: 503, statusMessage: 'Model gateway unavailable' }) }
})
