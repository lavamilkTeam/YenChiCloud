import { userFields } from './user-fields.ts'
import type { DataCategory, InventoryData, TableRecord, UserTableRecord } from '../../../shared/contracts/inventory.ts'

type Row = Record<string, unknown>
const row = (value: unknown): Row => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}
const rows = (value: unknown, max = 1000): Row[] => Array.isArray(value) ? value.slice(0, max).map(row) : []
const text = (value: unknown) => typeof value === 'string' ? value.replace(/\p{Cc}/gu, ' ').slice(0, 1000) : ''
const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0

function table(value: Row): TableRecord {
  const name = text(value.name)
  const columns = rows(value.columns, 500).map(c => ({ name: text(c.name), type: text(c.type) }))
  const names = `${name} ${columns.map(c => c.name).join(' ')}`.toLowerCase()
  const categories: DataCategory[] = []
  if (/(^|[^a-z])(users?|accounts?|profiles?|sessions?|oauth|auth|email|password|username)([^a-z]|$)/.test(names)) categories.push('账号')
  if (/(^|[^a-z])(docs?|documents?|articles?|pages?|posts?|markdown)([^a-z]|$)/.test(names)) categories.push('文档')
  if (/(^|[^a-z])(messages?|content|body|texts?|comments?|chat)([^a-z]|$)/.test(names)) categories.push('文本')
  return { name, columns, categories: categories.length ? categories : ['其他'] }
}

function userTables(database: Row): UserTableRecord[] {
  const tables = rows(database.tables)
  return rows(database.userTables, 10).filter(value => {
    const schema = tables.find(t => t.name === value.name)
    return schema && userFields(text(schema.name), rows(schema.columns, 500).map(c => text(c.name)))
  }).map(value => ({
    name: text(value.name), status: value.status === 'ready' ? 'ready' : 'error', truncated: value.truncated === true,
    records: value.status === 'ready' ? rows(value.records, 200).map(r => ({
      id: text(r.id).slice(0, 160), name: text(r.name).slice(0, 160), email: text(r.email).slice(0, 160),
      status: text(r.status).slice(0, 160), createdAt: text(r.createdAt).slice(0, 160),
    })) : [],
  }))
}

// Allow-list the response. Never forward raw docker inspect, panel rows or arbitrary DB columns.
export function normalize(value: unknown): InventoryData {
  const data = row(value)
  if (!Array.isArray(data.sites) || !Array.isArray(data.services) || !Array.isArray(data.databases) || !Array.isArray(data.files) || !Array.isArray(data.issues)) throw new Error('Invalid inventory response')
  return {
    sites: rows(data.sites).map(r => ({ name: text(r.name), path: text(r.path), status: text(r.status), source: text(r.source) })),
    services: rows(data.services).map(r => ({ name: text(r.name), kind: text(r.kind), status: text(r.status), location: text(r.location), ports: text(r.ports), source: text(r.source) })),
    databases: rows(data.databases).map(r => ({ name: text(r.name), engine: text(r.engine), host: text(r.host), endpoint: text(r.endpoint), location: text(r.location), source: text(r.source), status: text(r.status), tables: rows(r.tables).map(table), usersScanned: r.usersScanned === true, userTables: userTables(r) })),
    files: rows(data.files).map(r => ({ root: text(r.root), category: text(r.category), count: count(r.count), bytes: count(r.bytes), examples: Array.isArray(r.examples) ? r.examples.slice(0, 3).map(text) : [] })),
    issues: Array.isArray(data.issues) ? data.issues.slice(0, 100).map(text) : [],
  }
}
