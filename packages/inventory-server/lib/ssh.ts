import { spawn } from 'node:child_process'

export function collectSsh(config: { host: string; user: string; port: number }, script: string): Promise<unknown> {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(config.host) || !/^[a-z_][a-z0-9_-]*$/.test(config.user)
    || !Number.isInteger(config.port) || config.port < 1 || config.port > 65535) throw new Error('Invalid SSH configuration')
  return new Promise((resolve, reject) => {
    const child = spawn('ssh', ['-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=8',
      '-p', String(config.port), '--', `${config.user}@${config.host}`, 'python3', '-'], { stdio: ['pipe', 'pipe', 'pipe'] })
    let output = '', bytes = 0, failed = false
    const fail = () => { failed = true; child.kill('SIGKILL'); reject(new Error('SSH inventory collection failed')) }
    const timer = setTimeout(fail, 60000)
    child.stdout.on('data', chunk => { bytes += chunk.length; if (bytes > 4 * 1024 * 1024) fail(); else output += chunk.toString() })
    child.stderr.resume() // Do not return diagnostics that may contain paths or credentials.
    child.on('error', () => { clearTimeout(timer); fail() })
    child.on('close', code => {
      clearTimeout(timer)
      if (failed) return
      if (code !== 0) { reject(new Error('SSH inventory collection failed')); return }
      try { resolve(JSON.parse(output)) } catch { reject(new Error('Invalid inventory JSON')) }
    })
    child.stdin.on('error', () => {})
    child.stdin.end(script)
  })
}
