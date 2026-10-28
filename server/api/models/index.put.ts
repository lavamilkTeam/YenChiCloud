import { readModelBody } from '../../../packages/models-server/http'
export default defineEventHandler(async event => {
  await event.context.administrator.requireAdmin(event)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  try { return await event.context.models.save(await readModelBody(event, 16384)) }
  catch (error) {
    if (error && typeof error === 'object' && 'statusCode' in error) throw error
    throw createError({ statusCode: 503, statusMessage: 'Model storage unavailable' })
  }
})
