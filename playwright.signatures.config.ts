import { defineConfig } from 'playwright/test'
import sharedConfig from './playwright.config'

// Native session/password evidence cannot run against the auth-free demo.
// It runs on the production build, which is what a lab runs, with real local
// PostgREST. A dev server reset connections under it now and then.
export default defineConfig({
  ...sharedConfig,
  projects: [
    {
      name: 'signatures',
      testDir: 'tests/browser',
      testMatch: 'rev-03-signing.test.ts',
      use: { baseURL: 'http://127.0.0.1:3200' },
    },
  ],
  timeout: 60_000,
  webServer: {
    command: 'node scripts/start-prod.mjs',
    url: 'http://127.0.0.1:3200',
    reuseExistingServer: true,
    timeout: 60_000,
    env: {
      HOST: '127.0.0.1',
      PORT: '3200',
      SHEETBASE_DEV_AUTH_FREE: 'false',
      BETTER_AUTH_URL: 'http://127.0.0.1:3200',
    },
  },
})
