import pg from 'pg'

export function postgresAccounts(url: string) {
  const pool = new pg.Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 5000, query_timeout: 5000 })
  pool.on('error', () => {})
  return {
    async verify(): Promise<string> {
      const client = await pool.connect()
      try {
        await client.query('BEGIN READ ONLY')
        await client.query("SET LOCAL statement_timeout='5s'")
        const result = await client.query('SELECT current_database() AS database, version FROM account_schema')
        if (result.rowCount !== 1 || result.rows[0].version !== 1) throw new Error('Unsupported account schema')
        // Validate the installed contract and access privileges without loading account records.
        await client.query(`SELECT u.id, u.display_name, u.status, u.created_at, u.updated_at,
          i.id, i.user_id, i.provider, i.subject, i.created_at,
          p.id, p.code, p.name, p.status, p.created_at,
          m.user_id, m.platform_id, m.status, m.joined_at
          FROM account_users u, account_identities i, account_platforms p, account_memberships m LIMIT 0`)
        await client.query('COMMIT')
        return result.rows[0].database
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {})
        throw error
      } finally { client.release() }
    },
    close: () => pool.end(),
  }
}
