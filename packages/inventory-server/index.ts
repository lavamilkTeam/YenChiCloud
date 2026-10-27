import type { InventoryData, InventorySnapshot } from '../../shared/contracts/inventory.ts'
import { normalize } from './lib/normalize.ts'
import { collectSsh } from './lib/ssh.ts'
import { collectPostgres } from './lib/postgres.ts'

interface Config { host: string; user: string; port: number; postgresUrl?: string; intervalMs?: number }
interface Dependencies { script: () => Promise<string>; remote?: () => Promise<unknown>; postgres?: () => Promise<unknown>; now?: () => number }

export function createInventoryService(config: Config, deps: Dependencies) {
  const now = deps.now || Date.now
  const interval = Math.max(30000, config.intervalMs || 300000)
  const empty = (): InventoryData => ({ sites: [], services: [], databases: [], files: [], issues: [] })
  let snapshot: InventorySnapshot = { ...empty(), host: config.host, state: 'unconfigured', scanning: false, scannedAt: null, attemptedAt: null, nextScanAt: null, stale: false }
  let pending: Promise<void> | null = null
  let lastAttempt = -Infinity
  let lastRemote: InventoryData | null = null, lastPostgres: InventoryData | null = null

  async function scan() {
    if (!config.host && !config.postgresUrl) return
    snapshot = { ...snapshot, scanning: true, state: snapshot.scannedAt ? snapshot.state : 'scanning', attemptedAt: new Date(now()).toISOString() }
    const issues: string[] = []
    let succeeded = false, stale = false
    if (config.host) {
      try {
        lastRemote = normalize(await (deps.remote ? deps.remote() : collectSsh(config, await deps.script())))
        for (const database of lastRemote.databases) database.host = config.host
        succeeded = true
      } catch { issues.push('宝塔服务器扫描失败，请检查 SSH 连接与读取权限'); stale = !!lastRemote }
    }
    if (config.postgresUrl) {
      try { lastPostgres = normalize(await (deps.postgres ? deps.postgres() : collectPostgres(config.postgresUrl))); succeeded = true }
      catch { issues.push('本地 PostgreSQL 结构读取失败，请检查数据库连接'); stale = stale || !!lastPostgres }
    }
    const data = empty()
    for (const part of [lastRemote, lastPostgres]) {
      if (!part) continue
      data.sites.push(...part.sites); data.services.push(...part.services); data.databases.push(...part.databases)
      data.files.push(...part.files); data.issues.push(...part.issues)
    }
    data.issues.push(...issues)
    snapshot = { ...snapshot, ...data, state: !succeeded ? 'error' : data.issues.length ? 'partial' : 'ready', scanning: false,
      stale, scannedAt: succeeded ? new Date(now()).toISOString() : snapshot.scannedAt, nextScanAt: new Date(now() + interval).toISOString() }
  }

  function refresh() {
    if (pending) return pending
    if (now() - lastAttempt < 30000) return Promise.resolve()
    lastAttempt = now()
    pending = scan().finally(() => { pending = null })
    return pending
  }
  return { get: () => structuredClone(snapshot), refresh, interval }
}
