import { defineConfig } from '@playwright/test'

const port = Number(process.env.INKFLOW_E2E_PORT ?? 47831)
const base = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: base,
  },
  webServer: {
    command: `bun src/server/cli.ts --port ${port}`,
    url: `${base}/`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      INKFLOW_TOKEN: 'e2e-token',
      INKFLOW_NO_DAEMON_CHECK: '1',
      INKFLOW_NO_INSTANCE: '1',
    },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
})
