import { readModelBody } from '../../../../packages/models-server/http'

export default defineEventHandler(async event => {
  event.context.containers.authorizeService(getHeader(event, 'authorization'))
  const input = await readModelBody(event, 4096)
  const result = await event.context.containers.ensure(input as { userId: string })
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return result
})
