import type { createModelGateway } from '../../packages/models-server/index'
declare module 'h3' { interface H3EventContext { models: ReturnType<typeof createModelGateway> } }
export {}
