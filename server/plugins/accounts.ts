import { createAccountDatabase } from '../../packages/accounts-server/index'

export default defineNitroPlugin(nitroApp => {
  const accounts = createAccountDatabase(useRuntimeConfig().accountDatabaseUrl)
  nitroApp.hooks.hook('request', event => { event.context.accounts = accounts })
  nitroApp.hooks.hook('close', () => accounts.close())
})
