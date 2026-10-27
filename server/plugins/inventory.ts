import { createInventoryService } from '../../packages/inventory-server/index'

export default defineNitroPlugin((nitroApp) => {
  const config = useRuntimeConfig()
  const service = createInventoryService({ host: config.inventory.host, user: config.inventory.user,
    port: Number(config.inventory.port), postgresUrl: config.inventory.postgresUrl }, {
    script: async () => {
      const source = await useStorage('assets:inventory').getItemRaw('scan.py')
      if (!source) throw new Error('Inventory collector is missing')
      return typeof source === 'string' ? source : Buffer.from(source).toString('utf8')
    },
  })
  nitroApp.hooks.hook('request', event => { event.context.inventory = service })
  // No remote connections unless the administrator explicitly enabled local mode.
  if (!(String(config.localAdmin) === 'true' || (config.adminPasswordHash && config.databaseUrl))) return
  void service.refresh()
  const timer = setInterval(() => { void service.refresh() }, service.interval)
  timer.unref()
  nitroApp.hooks.hook('close', () => { clearInterval(timer) })
})
