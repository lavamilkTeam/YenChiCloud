import { readModelBody } from '../../../../../packages/models-server/http'
export default defineEventHandler(async event => {
  event.context.models.authorize(getHeader(event, 'authorization'))
  const controller = new AbortController()
  const cancel = () => { if (!event.node.res.writableFinished) controller.abort() }
  event.node.res.once('close', cancel)
  try {
    const response = await event.context.models.complete(await readModelBody(event, 2 * 1024 * 1024), controller.signal)
    setResponseHeader(event, 'Content-Type', response.contentType)
    setResponseHeader(event, 'Cache-Control', 'no-store')
    setResponseHeader(event, 'X-Accel-Buffering', 'no')
    setResponseHeader(event, 'X-Request-Id', response.requestId)
    return await sendStream(event, response.stream)
  } finally { event.node.res.off('close', cancel) }
})
