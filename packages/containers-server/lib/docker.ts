import { request } from 'node:http'

interface DockerContainer {
  Id: string
  State: { Running: boolean }
  Config: { Labels: Record<string, string> }
}

export interface DockerEngine {
  inspect(name: string): Promise<DockerContainer | null>
  create(name: string, config: unknown): Promise<void>
  start(name: string): Promise<void>
}

export function createDockerEngine(socketPath: string): DockerEngine {
  async function call(method: string, path: string, body?: unknown): Promise<{ status: number; value: unknown }> {
    return await new Promise((resolve, reject) => {
      const payload = body === undefined ? null : Buffer.from(JSON.stringify(body))
      const req = request({
        socketPath, method, path: `/v1.41${path}`, timeout: 15000,
        headers: { Host: 'docker', ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}) },
      }, res => {
        const chunks: Buffer[] = []; let size = 0
        res.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > 1024 * 1024) { req.destroy(new Error('Docker response too large')); return }
          chunks.push(chunk)
        })
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          let value: unknown = null
          if (text) { try { value = JSON.parse(text) } catch { reject(new Error('Invalid Docker response')); return } }
          resolve({ status: res.statusCode || 500, value })
        })
        res.on('error', reject)
      })
      req.on('timeout', () => req.destroy(new Error('Docker request timeout')))
      req.on('error', reject)
      req.end(payload || undefined)
    })
  }

  return {
    async inspect(name) {
      const response = await call('GET', `/containers/${encodeURIComponent(name)}/json`)
      if (response.status === 404) return null
      const value = response.value as DockerContainer | null
      if (response.status !== 200 || !value?.State || !value.Config) throw new Error('Docker inspect failed')
      return value
    },
    async create(name, config) {
      const response = await call('POST', `/containers/create?name=${encodeURIComponent(name)}`, config)
      if (![201, 409].includes(response.status)) throw new Error('Docker create failed')
    },
    async start(name) {
      const response = await call('POST', `/containers/${encodeURIComponent(name)}/start`)
      if (![204, 304].includes(response.status)) throw new Error('Docker start failed')
    },
  }
}
