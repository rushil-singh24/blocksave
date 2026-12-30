import { defineConfig } from '@playwright/test'

/** Runs against the public demo server, so it never touches your own database or Klaviyo. */
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  fullyParallel: true,
  workers: 3,
  expect: { timeout: 10_000 },
  use: { baseURL: 'http://localhost:3199', actionTimeout: 10_000, screenshot: 'only-on-failure' },
  webServer: {
    command: 'node scripts/demo-server.mjs',
    url: 'http://localhost:3199/healthz',
    env: { PORT: '3199', APP_URL: 'http://localhost:3199', KLAVIYO_API_KEY: '' },
  },
})
