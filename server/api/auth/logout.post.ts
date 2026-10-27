export default defineEventHandler(event => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return event.context.administrator.logout(event)
})
