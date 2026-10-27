import { createAdministrator } from '../../packages/access-server/administrator'

export default defineNitroPlugin(nitroApp => {
  const config = useRuntimeConfig()
  const administrator = createAdministrator({ localAdmin: String(config.localAdmin) === 'true', origin: config.adminOrigin,
    username: config.adminUsername, passwordHash: config.adminPasswordHash, databaseUrl: config.databaseUrl, developmentProxy: import.meta.dev })
  nitroApp.hooks.hook('request', event => { event.context.administrator = administrator })
  nitroApp.hooks.hook('close', () => administrator.close())
})
