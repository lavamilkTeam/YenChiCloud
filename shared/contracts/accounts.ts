export interface AccountDatabaseStatus {
  state: 'unconfigured' | 'connected' | 'unavailable'
  database: string | null
}
