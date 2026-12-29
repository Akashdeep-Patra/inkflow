import { defineConfig } from '@playwright/test'

const port = Number(process.env.INKFLOW_E2E_PORT ?? 47831)
const domainPort = Number(process.env.INKFLOW_E2E_DOMAIN_PORT ?? port + 1)
const base = `http://127.0.0.1:${port}`
const hostRules = [
  'MAP inkflow.com 127.0.0.1',
  'MAP *.inkflow.com 127.0.0.1',
  'MAP inkflow.app 127.0.0.1',
  'MAP *.inkflow.app 127.0.0.1',
  'MAP inflow.com 127.0.0.1',
  'MAP *.inflow.com 127.0.0.1',
  'MAP inflow.app 127.0.0.1',
  'MAP *.inflow.app 127.0.0.1',
].join(', ')

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: base,
    launchOptions: {
      args: [`--host-resolver-rules=${hostRules}`],
    },
  },
  webServer: {
    command: `bun src/server/cli.ts --port ${port} --domain-port ${domainPort}`,
    url: `${base}/`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      INKFLOW_TOKEN: 'e2e-token',
      INKFLOW_NO_DAEMON_CHECK: '1',
      INKFLOW_NO_INSTANCE: '1',
      INKFLOW_TUNNEL_PROVIDER: 'local',
    },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
})
