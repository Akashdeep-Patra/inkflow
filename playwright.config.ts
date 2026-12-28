import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: 'http://127.0.0.1:47821',
  },
  webServer: {
    command: 'bun src/server/cli.ts',
    url: 'http://127.0.0.1:47821/',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { INKFLOW_TOKEN: 'e2e-token' },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
})
