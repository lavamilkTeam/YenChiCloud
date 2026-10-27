import type { createInventoryService } from '../../packages/inventory-server/index'
import type { createAdministrator } from '../../packages/access-server/administrator'

declare module 'h3' {
  interface H3EventContext { inventory: ReturnType<typeof createInventoryService>; administrator: ReturnType<typeof createAdministrator> }
}
export {}
