import type { createAccountDatabase } from '../../packages/accounts-server/index'

declare module 'h3' {
  interface H3EventContext { accounts: ReturnType<typeof createAccountDatabase> }
}
export {}
