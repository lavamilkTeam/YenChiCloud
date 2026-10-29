import pg from 'pg'
import { userFields } from './user-fields.ts'
import type { InventoryData, UserTableRecord } from '../../../shared/contracts/inventory.ts'

export async function collectPostgres(url: string): Promise<unknown> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000, query_timeout: 5000 })
  const data: InventoryData = { sites: [], services: [], databases: [], files: [], issues: [] }
  try {
    await client.connect()
    await client.query('BEGIN READ ONLY')
    await client.query("SET LOCAL statement_timeout='5s'")
    const info = (await client.query("SELECT current_database() AS name, current_setting('data_directory') AS location")).rows[0]
    const columns = (await client.query(`SELECT table_schema,table_name,column_name,data_type FROM information_schema.columns
      WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY table_schema,table_name,ordinal_position LIMIT 10001`)).rows
    const tables = new Map<string, { name: string; columns: { name: string; type: string }[] }>()
    for (const column of columns.slice(0, 10000)) {
      const name = `${column.table_schema}.${column.table_name}`
      if (!tables.has(name)) tables.set(name, { name, columns: [] })
      tables.get(name)!.columns.push({ name: column.column_name, type: column.data_type })
    }
    const userTables: UserTableRecord[] = []
    const issues: string[] = columns.length > 10000 ? ['本地 PostgreSQL 字段数达到扫描上限，结果不完整'] : []
    const quote = (value: string) => '"' + value.replaceAll('"', '""') + '"'
    for (const table of tables.values()) {
      const fields = userFields(table.name, table.columns.map(c => c.name))
      if (!fields) continue
      if (userTables.length >= 10) { issues.push('本地 PostgreSQL 用户表超过 10 个，用户扫描不完整'); break }
      const entry: UserTableRecord = { name: table.name, status: 'error', truncated: false, records: [] }
      userTables.push(entry)
      await client.query('SAVEPOINT user_scan')
      try {
        // The catalog supplies identifiers, never request parameters. Quoting preserves SQL boundaries.
        const catalog = columns.find(c => `${c.table_schema}.${c.table_name}` === table.name)!
        const projection = Object.entries(fields).map(([key, column]) => `left(${quote(column)}::text,160) AS ${quote(key)}`).join(',')
        const records = (await client.query(`SELECT ${projection} FROM ${quote(catalog.table_schema)}.${quote(catalog.table_name)} ORDER BY ${quote(fields.id!)} LIMIT 201`)).rows
        entry.records = records.slice(0, 200)
        entry.status = 'ready'; entry.truncated = records.length > 200
      } catch {
        await client.query('ROLLBACK TO SAVEPOINT user_scan')
        issues.push(table.name + ' 的用户记录读取受限')
      } finally { await client.query('RELEASE SAVEPOINT user_scan') }
    }
    const parsed = new URL(url)
    await client.query('COMMIT')
    return { ...data, databases: [{ name: info.name, engine: 'PostgreSQL', host: parsed.hostname,
      endpoint: `${parsed.hostname}:${parsed.port || '5432'}`, location: `数据库进程内路径：${info.location}`,
      source: 'PostgreSQL 系统目录', status: '已读取结构', tables: [...tables.values()], usersScanned: true, userTables }],
    issues }
  } finally { await client.end() }
}
