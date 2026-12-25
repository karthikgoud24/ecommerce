import { defineConfig } from '@playwright/test'
process.env.SHORE_E2E = 'yes'
export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 180000,
  expect: { timeout: 8000 },
  use: { baseURL: 'http://127.0.0.1:5174', viewport: { width: 390, height: 850 }, actionTimeout: 10000 },
  webServer: {
    command: 'node scripts/e2e.mjs',
    url: 'http://127.0.0.1:5174',
    reuseExistingServer: false,
    timeout: 120000,
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', grep: /public pages|admin denied/, use: { browserName: 'webkit' } },
    { name: 'firefox', grep: /public pages|admin denied/, use: { browserName: 'firefox' } },
  ],
})
