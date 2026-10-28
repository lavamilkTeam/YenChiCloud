import pg from 'pg'
import type { ModelEndpoint, TokenUsage, ModelUsageSummary } from '../../../shared/contracts/models.ts'
export interface StoredModel extends Omit<ModelEndpoint, 'hasKey'> { secret: string }
export interface UsageRecord { id: string; model: string; client: string; status: 'pending' | 'completed' | 'failed'; usage: TokenUsage | null }
export interface ModelStore {
  models(): Promise<StoredModel[]>
  put(model: StoredModel): Promise<void>
  begin(record: UsageRecord): Promise<void>
  finish(id: string, status: 'completed' | 'failed', usage: TokenUsage | null): Promise<void>
  usage(from: string, to: string): Promise<ModelUsageSummary[]>
  close(): Promise<void>
}
export function postgresModels(url: string): ModelStore {
  const pool = new pg.Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 5000, query_timeout: 5000 })
  pool.on('error', () => {})
  return {
    async models() {
      const result = await pool.query('SELECT id,name,base_url AS "baseUrl",upstream_model AS "upstreamModel",enabled,secret FROM manage_model_endpoints ORDER BY id')
      return result.rows
    },
    async put(m) {
      await pool.query(`INSERT INTO manage_model_endpoints (id,name,base_url,upstream_model,enabled,secret) VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,base_url=EXCLUDED.base_url,upstream_model=EXCLUDED.upstream_model,enabled=EXCLUDED.enabled,secret=EXCLUDED.secret`, [m.id,m.name,m.baseUrl,m.upstreamModel,m.enabled,m.secret])
    },
    async begin(r) { await pool.query('INSERT INTO manage_model_usage (id,model,client,status) VALUES ($1,$2,$3,$4)', [r.id,r.model,r.client,r.status]) },
    async finish(id, status, usage) {
      await pool.query(`UPDATE manage_model_usage SET status=$2,input_tokens=$3,output_tokens=$4,total_tokens=$5,finished_at=now() WHERE id=$1 AND status='pending'`, [id,status,usage?.input ?? null,usage?.output ?? null,usage?.total ?? null])
    },
    async usage(from, to) {
      const result = await pool.query(`SELECT model,client,count(*)::int AS requests,
        count(*) FILTER (WHERE status='completed')::int AS completed,
        count(*) FILTER (WHERE status='failed')::int AS failed,
        count(*) FILTER (WHERE status='pending')::int AS pending,
        count(*) FILTER (WHERE total_tokens IS NULL AND status<>'pending')::int AS unreported,
        COALESCE(sum(input_tokens),0)::text AS input,COALESCE(sum(output_tokens),0)::text AS output,COALESCE(sum(total_tokens),0)::text AS total
        FROM manage_model_usage WHERE started_at >= $1::timestamptz AND started_at < $2::timestamptz GROUP BY model,client ORDER BY model,client`, [from,to])
      return result.rows
    },
    close: () => pool.end(),
  }
}
