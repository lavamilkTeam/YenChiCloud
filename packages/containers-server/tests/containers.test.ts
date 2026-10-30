import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createContainerService } from '../index.ts'

const userId = '123e4567-e89b-42d3-a456-426614174000'
const otherUserId = '123e4567-e89b-42d3-a456-426614174001'
const config = {
  socketPath: '/unused/docker.sock', image: 'lmbox-runtime:test', network: 'lmbox-users',
  managerUrl: 'http://host.docker.internal:3100', model: 'default-agent',
  serviceToken: 'service-token-'.repeat(4), runtimeSecret: 'runtime-secret-'.repeat(4),
  memoryBytes: 1073741824, nanoCpus: 1000000000, pids: 256,
}

interface FakeBody {
  Labels: Record<string, string>
  User: string
  HostConfig: { Privileged: boolean; ReadonlyRootfs: boolean; CapDrop: string[]; NetworkMode: string; Binds: string[] }
}
interface FakeContainer {
  Id: string
  State: { Running: boolean }
  Config: { Labels: Record<string, string> }
  body?: FakeBody
}
const errorShape = (error: unknown) => error as { statusCode?: number; statusMessage?: string }

function fixture() {
  const containers = new Map<string, FakeContainer>()
  let creates = 0, starts = 0, inspections = 0
  const docker = {
    async inspect(name: string) { inspections++; return containers.get(name) || null },
    async create(name: string, input: unknown) {
      creates++
      const body = input as FakeBody
      containers.set(name, { Id: name, State: { Running: false }, Config: { Labels: body.Labels }, body })
    },
    async start(name: string) { starts++; containers.get(name)!.State.Running = true },
  }
  return { service: createContainerService(config, { docker }), containers, docker, counts: () => ({ creates, starts, inspections }) }
}

test('creates an isolated non-root container and reuses or restarts only its owned runtime', async () => {
  const f = fixture()
  const first = await f.service.ensure({ userId })
  const name = new URL(first.runtimeUrl).hostname
  const container = f.containers.get(name)!
  const body = container.body!
  assert.equal(first.status, 'ready')
  assert.match(first.runtimeToken, /^[0-9a-f]{64}\.[A-Za-z0-9_-]{43}$/)
  assert.equal(body.User, '10001:10001')
  assert.equal(body.HostConfig.Privileged, false)
  assert.equal(body.HostConfig.ReadonlyRootfs, true)
  assert.deepEqual(body.HostConfig.CapDrop, ['ALL'])
  assert.equal(body.HostConfig.NetworkMode, 'lmbox-users')
  assert.match(body.HostConfig.Binds[0]!, /^lmbox-data-[0-9a-f]{24}:\/data$/)
  assert.ok(!JSON.stringify(body).includes(config.serviceToken))
  assert.ok(!JSON.stringify(body).includes('/var/run/docker.sock'))

  assert.deepEqual(await f.service.ensure({ userId }), first)
  assert.deepEqual(f.counts(), { creates: 1, starts: 1, inspections: 3 })
  container.State.Running = false
  await f.service.ensure({ userId })
  assert.deepEqual(f.counts(), { creates: 1, starts: 2, inspections: 4 })
  f.service.authorizeRuntime(`Bearer ${first.runtimeToken}`)
  f.service.authorizeService(`Bearer ${config.serviceToken}`)
  assert.throws(() => f.service.authorizeRuntime(`Bearer ${config.serviceToken}`), /Runtime authentication/)
})

test('coalesces concurrent creation and derives different names for different users', async () => {
  const f = fixture()
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const original = f.docker.inspect
  f.docker.inspect = async name => { await gate; return original(name) }
  const one = f.service.ensure({ userId })
  const two = f.service.ensure({ userId })
  assert.strictEqual(one, two)
  release()
  await Promise.all([one, two])
  assert.equal(f.counts().creates, 1)
  const other = await f.service.ensure({ userId: otherUserId })
  assert.notEqual(other.runtimeUrl, (await f.service.ensure({ userId })).runtimeUrl)
  assert.notEqual(other.runtimeToken, (await f.service.ensure({ userId })).runtimeToken)
})

test('rejects invalid identities, foreign containers and raw Docker failures without disclosure', async () => {
  const f = fixture()
  await assert.rejects(f.service.ensure({ userId: 'browser-supplied-name' }), (error: unknown) => errorShape(error).statusCode === 400)
  assert.equal(f.counts().inspections, 0)
  f.docker.inspect = async () => { throw new Error('socket /private/path and sensitive daemon detail') }
  await assert.rejects(f.service.ensure({ userId }), (error: unknown) => {
    const value = errorShape(error)
    return value.statusCode === 503 && value.statusMessage === 'User container is unavailable' && !String(error).includes('sensitive')
  })

  const foreign = fixture()
  const name = 'lmbox-user-foreign'
  foreign.containers.set(name, { Id: name, State: { Running: false }, Config: { Labels: {} } })
  foreign.docker.inspect = async () => foreign.containers.get(name) || null
  await assert.rejects(foreign.service.ensure({ userId }), (error: unknown) => errorShape(error).statusCode === 503)
  assert.equal(foreign.counts().starts, 0)
})

test('only the assigned model is accepted and incomplete configuration fails closed', async () => {
  const f = fixture()
  f.service.validateModel({ model: 'default-agent' })
  assert.throws(() => f.service.validateModel({ model: 'another-model' }), /Model is unavailable/)
  const unconfigured = createContainerService({ ...config, serviceToken: '' }, { docker: f.docker })
  await assert.rejects(unconfigured.ensure({ userId }), (error: unknown) => errorShape(error).statusCode === 503)
  assert.throws(() => unconfigured.authorizeService('Bearer anything'), /authentication required/)
})
