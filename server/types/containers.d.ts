import type { createContainerService } from '../../packages/containers-server/index'
declare module 'h3' { interface H3EventContext { containers: ReturnType<typeof createContainerService> } }
export {}
