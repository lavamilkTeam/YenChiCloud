export default defineEventHandler(async event => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  await event.context.administrator.requireAdmin(event)
  return event.context.accounts.status()
})
