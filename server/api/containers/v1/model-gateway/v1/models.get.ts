export default defineEventHandler(async event => {
  event.context.containers.authorizeRuntime(getHeader(event, 'authorization'))
  setResponseHeader(event, 'Cache-Control', 'no-store')
  try {
    const models = await event.context.models.available()
    return { ...models, data: models.data.filter((model: { id: string }) => {
      try { event.context.containers.validateModel(model); return true }
      catch { return false }
    }) }
  } catch { throw createError({ statusCode: 503, statusMessage: 'Model gateway unavailable' }) }
})
