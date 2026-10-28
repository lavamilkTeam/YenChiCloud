export interface ModelEndpoint {
  id: string; name: string; baseUrl: string; upstreamModel: string; enabled: boolean; hasKey: boolean
}
export interface TokenUsage { input: number; output: number; total: number }
export interface ModelUsageSummary {
  model: string; client: string; requests: number; completed: number; failed: number; pending: number; unreported: number
  input: string; output: string; total: string
}
export interface ModelUsageReport { from: string; to: string; rows: ModelUsageSummary[] }
