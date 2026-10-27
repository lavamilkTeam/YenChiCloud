import type { AccountDatabaseStatus } from '../../shared/contracts/accounts.ts'
import { postgresAccounts } from './lib/postgres.ts'

interface Store { verify(): Promise<string>; close(): Promise<void> }

export function createAccountDatabase(url: string, dependencies: { store?: Store } = {}) {
  const store = url ? dependencies.store || postgresAccounts(url) : null
  async function ready() { if (store) await store.verify() }
  async function status(): Promise<AccountDatabaseStatus> {
    if (!store) return { state: 'unconfigured', database: null }
    try { return { state: 'connected', database: await store.verify() } }
    catch { return { state: 'unavailable', database: null } }
  }
  return { ready, status, close: async () => { await store?.close() } }
}
