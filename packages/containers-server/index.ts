import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { createError } from 'h3'
import type { EnsureContainerRequest, EnsureContainerResponse } from '../../shared/contracts/containers.ts'
import { createDockerEngine, type DockerEngine } from './lib/docker.ts'

interface Config {
  socketPath: string
  image: string
  network: string
  managerUrl: string
  model: string
  serviceToken: string
  runtimeSecret: string
  memoryBytes: number
  nanoCpus: number
  pids: number
}

interface Dependencies { docker?: DockerEngine }

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const identityFor = (userId: string) => createHash('sha256').update(userId.toLowerCase()).digest('hex')
const equal = (left: string, right: string) => timingSafeEqual(createHash('sha256').update(left).digest(), createHash('sha256').update(right).digest())
const failure = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })

export function createContainerService(config: Config, deps: Dependencies = {}) {
  const docker = deps.docker || createDockerEngine(config.socketPath)
  const pending = new Map<string, Promise<EnsureContainerResponse>>()
  const tokenFor = (identity: string) => `${identity}.${createHmac('sha256', config.runtimeSecret).update(`lmbox-runtime-v1:${identity}`).digest('base64url')}`

  function ready() {
    let manager: URL
    try { manager = new URL(config.managerUrl) } catch { throw failure(503, 'Container service is not configured') }
    if (config.serviceToken.length < 32 || config.runtimeSecret.length < 32 || !config.image || !config.model
      || !config.network || ['host', 'bridge', 'none'].includes(config.network)
      || !['http:', 'https:'].includes(manager.protocol) || manager.username || manager.password || manager.search || manager.hash
      || !Number.isSafeInteger(config.memoryBytes) || config.memoryBytes < 268435456
      || !Number.isSafeInteger(config.nanoCpus) || config.nanoCpus < 100000000
      || !Number.isSafeInteger(config.pids) || config.pids < 32 || config.pids > 4096) throw failure(503, 'Container service is not configured')
    return manager.href.replace(/\/+$/, '')
  }

  async function ensureOne(userId: string): Promise<EnsureContainerResponse> {
    const managerUrl = ready()
    const identity = identityFor(userId)
    const suffix = identity.slice(0, 24)
    const name = `lmbox-user-${suffix}`
    const volume = `lmbox-data-${suffix}`
    const labels = { 'club.lavamilk.lmbox.managed': 'v1', 'club.lavamilk.lmbox.user': identity }
    const runtimeToken = tokenFor(identity)
    try {
      let container = await docker.inspect(name)
      if (!container) {
        await docker.create(name, {
          Image: config.image,
          Cmd: ['node', '/opt/lmbox/server/runtime.mjs'],
          WorkingDir: '/data',
          User: '10001:10001',
          Env: [
            'HOST=0.0.0.0', 'PORT=3102', 'LMBOX_WEB_DATA=/data',
            `LMBOX_RUNTIME_TOKEN=${runtimeToken}`,
            `LMBOX_AGENT_BASE_URL=${managerUrl}/api/containers/v1/model-gateway/v1`,
            `LMBOX_AGENT_API_KEY=${runtimeToken}`,
            `LMBOX_AGENT_MODEL=${config.model}`,
            'LMBOX_AGENT_TIMEOUT_MS=200000',
          ],
          Labels: labels,
          ExposedPorts: { '3102/tcp': {} },
          HostConfig: {
            Binds: [`${volume}:/data`],
            NetworkMode: config.network,
            ReadonlyRootfs: true,
            Privileged: false,
            CapDrop: ['ALL'],
            SecurityOpt: ['no-new-privileges:true'],
            PidsLimit: config.pids,
            Memory: config.memoryBytes,
            NanoCpus: config.nanoCpus,
            Tmpfs: { '/tmp': 'rw,noexec,nosuid,size=67108864,mode=1777' },
            ExtraHosts: ['host.docker.internal:host-gateway'],
            RestartPolicy: { Name: 'unless-stopped' },
          },
          NetworkingConfig: { EndpointsConfig: { [config.network]: {} } },
        })
        container = await docker.inspect(name)
      }
      if (!container || container.Config?.Labels?.['club.lavamilk.lmbox.managed'] !== 'v1'
        || container.Config.Labels['club.lavamilk.lmbox.user'] !== identity) throw new Error('Container ownership mismatch')
      if (!container.State.Running) await docker.start(name)
      return { status: 'ready', runtimeUrl: `http://${name}:3102`, runtimeToken }
    } catch (cause) {
      if (cause && typeof cause === 'object' && 'statusCode' in cause) throw cause
      throw failure(503, 'User container is unavailable')
    }
  }

  function ensure(input: EnsureContainerRequest): Promise<EnsureContainerResponse> {
    if (!input || typeof input.userId !== 'string' || !uuid.test(input.userId)) return Promise.reject(failure(400, 'Invalid user ID'))
    const userId = input.userId.toLowerCase()
    const active = pending.get(userId)
    if (active) return active
    const task = ensureOne(userId).finally(() => { pending.delete(userId) })
    pending.set(userId, task)
    return task
  }

  function authorizeService(header: string | undefined) {
    if (config.serviceToken.length < 32 || !header || !equal(header, `Bearer ${config.serviceToken}`)) throw failure(401, 'Container service authentication required')
  }

  function authorizeRuntime(header: string | undefined) {
    if (config.runtimeSecret.length < 32 || !header?.startsWith('Bearer ')) throw failure(401, 'Runtime authentication required')
    const token = header.slice(7)
    const match = /^([0-9a-f]{64})\.([A-Za-z0-9_-]{43})$/.exec(token)
    if (!match || !equal(token, tokenFor(match[1]!))) throw failure(401, 'Runtime authentication required')
  }

  function validateModel(input: unknown) {
    if (!input || typeof input !== 'object' || (input as { model?: unknown }).model !== config.model) throw failure(404, 'Model is unavailable')
  }

  return { ensure, authorizeService, authorizeRuntime, validateModel }
}
