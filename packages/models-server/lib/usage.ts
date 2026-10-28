import type { TokenUsage } from '../../../shared/contracts/models.ts'
export function readUsage(value: unknown): TokenUsage | null {
  if (!value || typeof value !== 'object') return null
  const u = value as Record<string, unknown>
  const input = u.prompt_tokens, output = u.completion_tokens, total = u.total_tokens
  if (![input, output, total].every(n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0)) return null
  if ((input as number) + (output as number) !== total) return null
  // Cached and reasoning tokens are subcategories, not extra billable tokens.
  return { input: input as number, output: output as number, total: total as number }
}
export class UsageObserver {
  usage: TokenUsage | null = null
  completed = false
  private pending = ''
  private data: string[] = []
  private decoder = new TextDecoder('utf-8', { fatal: true })
  private streaming: boolean
  constructor(streaming: boolean) { this.streaming = streaming }
  push(bytes: Uint8Array) {
    this.pending += this.decoder.decode(bytes, { stream: true })
    if (this.streaming) this.lines()
  }
  private lines() {
    let end
    while ((end = this.pending.indexOf('\n')) >= 0) {
      const line = this.pending.slice(0, end).replace(/\r$/, ''); this.pending = this.pending.slice(end + 1)
      if (line === '') this.event()
      else if (line.startsWith('data:')) this.data.push(line.slice(5).replace(/^ /, ''))
    }
  }
  private event() {
    if (!this.data.length) return
    const raw = this.data.join('\n'); this.data = []
    if (raw === '[DONE]') { this.completed = true; return }
    const value = JSON.parse(raw)
    if (value.error) throw new Error('Upstream stream error')
    if (value.usage != null) this.usage = readUsage(value.usage)
    if (value.choices?.some((choice: { finish_reason?: unknown }) => typeof choice.finish_reason === 'string')) this.completed = true
  }
  finish() {
    this.pending += this.decoder.decode()
    if (this.streaming) { this.pending += '\n\n'; this.lines() }
    else {
      const value = JSON.parse(this.pending)
      if (value.error || !Array.isArray(value.choices) || !value.choices.length) throw new Error('Invalid completion')
      this.usage = readUsage(value.usage); this.completed = true
    }
    if (!this.completed) throw new Error('Incomplete completion')
  }
}
