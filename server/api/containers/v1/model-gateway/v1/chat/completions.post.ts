import { readModelBody } from '../../../../../../../packages/models-server/http'

export default defineEventHandler(async event => {
  event.context.containers.authorizeRuntime(getHeader(event, 'authorization'))
  const controller = new AbortController()
  const cancel = () => { if (!event.node.res.writableFinished) controller.abort() }
  event.node.res.once('close', cancel)
  try {
    const body = await readModelBody(event, 2 * 1024 * 1024)
    event.context.containers.validateModel(body)
    const response = await event.context.models.complete(body, controller.signal)
    setResponseHeader(event, 'Content-Type', response.contentType)
    setResponseHeader(event, 'Cache-Control', 'no-store')
    setResponseHeader(event, 'X-Accel-Buffering', 'no')
    setResponseHeader(event, 'X-Request-Id', response.requestId)
    return await sendStream(event, response.stream)
  } finally { event.node.res.off('close', cancel) }
})
