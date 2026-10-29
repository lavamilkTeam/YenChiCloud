export type DataCategory = '账号' | '文档' | '文本' | '其他'
export interface SiteRecord { name: string; path: string; status: string; source: string }
export interface ServiceRecord { name: string; kind: string; status: string; location: string; ports: string; source: string }
export interface TableRecord { name: string; categories: DataCategory[]; columns: { name: string; type: string }[] }
export interface UserRecord { id: string; name: string; email: string; status: string; createdAt: string }
export interface UserTableRecord { name: string; status: 'ready' | 'error'; truncated: boolean; records: UserRecord[] }
export interface DatabaseRecord { name: string; engine: string; host: string; endpoint: string; location: string; source: string; tables: TableRecord[]; status: string; usersScanned?: boolean; userTables?: UserTableRecord[] }
export interface FileRecord { root: string; category: string; count: number; bytes: number; examples: string[] }
export interface InventoryData { sites: SiteRecord[]; services: ServiceRecord[]; databases: DatabaseRecord[]; files: FileRecord[]; issues: string[] }
export interface InventorySnapshot extends InventoryData {
  host: string
  state: 'unconfigured' | 'scanning' | 'ready' | 'partial' | 'error'
  scanning: boolean
  scannedAt: string | null
  attemptedAt: string | null
  nextScanAt: string | null
  stale: boolean
}
