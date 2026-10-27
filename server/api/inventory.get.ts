export default defineEventHandler(async (event) => {
  await event.context.administrator.requireAdmin(event)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return event.context.inventory.get()
})
