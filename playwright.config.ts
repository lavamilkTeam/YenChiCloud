import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  use: { baseURL: 'http://127.0.0.1:3101' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
  webServer: {
    command: 'node .output/server/index.mjs',
    env: { NITRO_HOST: '127.0.0.1', NITRO_PORT: '3101', NUXT_LOCAL_ADMIN: 'true', NUXT_ADMIN_ORIGIN: 'http://127.0.0.1:3101',
      NUXT_INVENTORY_HOST: '', NUXT_INVENTORY_POSTGRES_URL: '' },
    url: 'http://127.0.0.1:3101/api/health',
    reuseExistingServer: false,
  },
})
