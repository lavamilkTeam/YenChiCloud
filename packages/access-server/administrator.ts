import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { createError, deleteCookie, getCookie, getHeader, setCookie, type H3Event } from 'h3'
import { requireLocalAdministrator } from './index.ts'
import { postgresSessions } from './lib/sessions.ts'

const derive = promisify(scrypt)
const cookie = 'manage_session'
interface Store {
  put(hash: string, expires: number): Promise<void>
  has(hash: string, now: number): Promise<boolean>
  remove(hash: string): Promise<void>
  close(): Promise<void>
}
interface Config { localAdmin: boolean; origin: string; username: string; passwordHash: string; databaseUrl: string; developmentProxy?: boolean }

export function createAdministrator(config: Config, deps: { store?: Store; now?: () => number } = {}) {
  const now = deps.now || Date.now
  const store = deps.store || (config.databaseUrl ? postgresSessions(config.databaseUrl) : null)
  const attempts = new Map<string, { count: number; until: number }>()
  const hash = (token: string) => createHash('sha256').update(token).digest('hex')
  const enabled = !!store && /^[0-9a-f]{32}:[0-9a-f]{128}$/.test(config.passwordHash)
  const secure = new URL(config.origin).protocol === 'https:'

  function checkOrigin(event: H3Event, mutation = false) {
    const allowed = new URL(config.origin)
    if (getHeader(event, 'host') !== allowed.host || getHeader(event, 'sec-fetch-site') === 'cross-site'
      || (getHeader(event, 'origin') && getHeader(event, 'origin') !== allowed.origin)
      || (mutation && getHeader(event, 'origin') !== allowed.origin)) {
      throw createError({ statusCode: 403, statusMessage: 'Invalid origin' })
    }
  }
  function local(event: H3Event) {
    if (!config.localAdmin) return false
    requireLocalAdministrator(event, { enabled: true, origin: config.origin, developmentProxy: config.developmentProxy })
    return true
  }
  async function session(event: H3Event) {
    if (local(event)) return { authenticated: true, username: '本机管理员', local: true }
    checkOrigin(event)
    const token = getCookie(event, cookie)
    const authenticated = !!(enabled && token && /^[a-f0-9]{64}$/.test(token) && await store!.has(hash(token), now()))
    return { authenticated, username: authenticated ? config.username : '', local: false }
  }
  async function requireAdmin(event: H3Event) {
    if (!(await session(event)).authenticated) throw createError({ statusCode: 401, statusMessage: 'Administrator login required' })
    if (event.method !== 'GET' && !config.localAdmin) checkOrigin(event, true)
  }
  async function login(event: H3Event, input: unknown) {
    checkOrigin(event, true)
    if (!enabled) throw createError({ statusCode: 503, statusMessage: 'Administrator login is not configured' })
    const address = event.node.req.socket.remoteAddress || 'unknown'
    // Only a loopback reverse proxy may identify the original client.
    const ip = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address) ? getHeader(event, 'x-real-ip') || address : address
    for (const [key, value] of attempts) if (value.until <= now()) attempts.delete(key)
    if (attempts.size >= 2048 && !attempts.has(ip)) throw createError({ statusCode: 429, statusMessage: 'Try again later' })
    for (const key of [ip, '*']) {
      const record = attempts.get(key) || { count: 0, until: now() + 15 * 60000 }
      record.count++; attempts.set(key, record)
      if (record.count > (key === '*' ? 100 : 10)) throw createError({ statusCode: 429, statusMessage: 'Try again later' })
    }
    const body = input as { username?: unknown; password?: unknown } | null
    if (!body || typeof body.username !== 'string' || typeof body.password !== 'string' || body.password.length > 1024) {
      throw createError({ statusCode: 400, statusMessage: 'Invalid login request' })
    }
    const [salt, expected] = config.passwordHash.split(':') as [string, string]
    const actual = await derive(body.password, salt, 64) as Buffer
    if (!timingSafeEqual(actual, Buffer.from(expected, 'hex')) || body.username !== config.username) {
      throw createError({ statusCode: 401, statusMessage: 'Invalid username or password' })
    }
    const previous = getCookie(event, cookie)
    if (previous) await store!.remove(hash(previous))
    const token = randomBytes(32).toString('hex')
    await store!.put(hash(token), now() + 8 * 3600000)
    setCookie(event, cookie, token, { httpOnly: true, secure, sameSite: 'strict', path: '/', maxAge: 8 * 3600 })
    attempts.delete(ip)
    return { authenticated: true, username: config.username, local: false }
  }
  async function logout(event: H3Event) {
    checkOrigin(event, true)
    const token = getCookie(event, cookie)
    if (token && store) await store.remove(hash(token))
    deleteCookie(event, cookie, { path: '/', httpOnly: true, secure, sameSite: 'strict' })
    return { authenticated: false }
  }
  async function ready() {
    if (config.localAdmin) return
    if (!enabled) throw new Error('Administrator is not configured')
    await store!.has('0'.repeat(64), now())
  }
  return { session, login, logout, requireAdmin, ready, close: async () => { await store?.close() }, enabled: enabled || config.localAdmin }
}
