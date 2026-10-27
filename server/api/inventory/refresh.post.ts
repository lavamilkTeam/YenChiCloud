export default defineEventHandler(async (event) => {
  await event.context.administrator.requireAdmin(event)
  void event.context.inventory.refresh()
  setResponseHeader(event, 'Cache-Control', 'no-store')
  setResponseStatus(event, 202)
  return event.context.inventory.get()
})
