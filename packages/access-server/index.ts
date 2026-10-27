import { createError, getHeader, type H3Event } from 'h3'

export interface LocalAdminPolicy { enabled: boolean; origin: string; developmentProxy?: boolean }

// Explicit local-administrator mode. No forwarded headers or ordinary site session
// can grant administrator access. Deployment requires a separate identity policy.
export function requireLocalAdministrator(event: H3Event, policy: LocalAdminPolicy) {
  if (!policy.enabled) throw createError({ statusCode: 403, statusMessage: 'Local administrator access is disabled' })
  const allowed = new URL(policy.origin)
  const socket = event.node.req.socket
  // Nuxt dev proxies over a Unix socket. Only that transport may supply the
  // original loopback address; production never trusts forwarded headers.
  const unixProxy = policy.developmentProxy === true && !socket.remoteAddress && !socket.localAddress
    && Object.keys(socket.address?.() || {}).length === 0 && socket.readable && socket.writable && !socket.remotePort
  const address = unixProxy ? getHeader(event, 'x-forwarded-for') : socket.remoteAddress
  const origin = getHeader(event, 'origin')
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address || '')
    || allowed.hostname !== '127.0.0.1'
    || getHeader(event, 'host') !== allowed.host
    || (origin && origin !== allowed.origin)
    || getHeader(event, 'sec-fetch-site') === 'cross-site'
    || getHeader(event, 'forwarded') || (!unixProxy && getHeader(event, 'x-forwarded-for')) || getHeader(event, 'x-forwarded-host')) {
    throw createError({ statusCode: 403, statusMessage: 'Local administrator access required' })
  }
}
