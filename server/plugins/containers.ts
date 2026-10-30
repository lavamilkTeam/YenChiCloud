import { createContainerService } from '../../packages/containers-server/index'

export default defineNitroPlugin(app => {
  const config = useRuntimeConfig()
  const containers = createContainerService(config.containers)
  app.hooks.hook('request', event => { event.context.containers = containers })
})
