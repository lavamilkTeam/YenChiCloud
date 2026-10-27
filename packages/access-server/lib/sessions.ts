import pg from 'pg'

export function postgresSessions(url: string) {
  const pool = new pg.Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 5000, query_timeout: 5000 })
  pool.on('error', () => {}) // Failed idle connections are removed; request/readiness queries report unavailability.
  return {
    async put(hash: string, expires: number) {
      await pool.query('DELETE FROM manage_sessions WHERE expires_at <= now()')
      await pool.query('INSERT INTO manage_sessions (token_hash, expires_at) VALUES ($1, $2)', [hash, new Date(expires)])
    },
    async has(hash: string, now: number) {
      const result = await pool.query('SELECT 1 FROM manage_sessions WHERE token_hash=$1 AND expires_at>$2', [hash, new Date(now)])
      return result.rowCount === 1
    },
    async remove(hash: string) { await pool.query('DELETE FROM manage_sessions WHERE token_hash=$1', [hash]) },
    async close() { await pool.end() },
  }
}
