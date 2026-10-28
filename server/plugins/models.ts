import { createModelGateway } from '../../packages/models-server/index'
export default defineNitroPlugin(app => {
  const config = useRuntimeConfig()
  const models = createModelGateway({ databaseUrl: config.databaseUrl, encryptionKey: config.models.encryptionKey, gatewayToken: config.models.gatewayToken })
  app.hooks.hook('request', event => { event.context.models = models })
  app.hooks.hook('close', () => models.close())
})
