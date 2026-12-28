import { spawn } from 'node:child_process'
import http from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test } from '@playwright/test'

const PORT = 47998
const IDLE_MS = 1200

function waitForPort(port: number, timeoutMs = 5000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now()
    const tryConnect = () => {
      const req = http.get(`http://127.0.0.1:${port}/`, (res) => {
        res.resume()
        resolve()
      }).on('error', () => {
        if (Date.now() - start > timeoutMs) reject(new Error('timeout'))
        else setTimeout(tryConnect, 100)
      })
    }
    tryConnect()
  })
}

test('server idles down after the idle timeout', async () => {
  const home = mkdtempSync(path.join(tmpdir(), 'inkflow-e2e-home-'))
  const child = spawn('bun', ['src/server/cli.ts', '--port', String(PORT), '--idle', String(IDLE_MS)], {
    env: { ...process.env, HOME: home },
  })
  try {
    await waitForPort(PORT)
    await new Promise((resolve) => setTimeout(resolve, IDLE_MS + 500))
    const canConnect = await new Promise<boolean>((resolve) => {
      const req = http.get(`http://127.0.0.1:${PORT}/`, (res) => {
        res.resume()
        resolve(true)
      }).on('error', () => resolve(false))
      setTimeout(() => resolve(false), 500)
    })
    expect(canConnect).toBe(false)
  } finally {
    child.kill()
  }
})
