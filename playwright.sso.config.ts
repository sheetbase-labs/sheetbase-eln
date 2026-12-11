import { defineConfig } from 'playwright/test'
import sharedConfig from './playwright.config'

// Company sign-in against a real Keycloak (docs/operations/authentication.md).
// Keycloak is started by the CI job, or by hand on KEYCLOAK_URL (default
// http://localhost:8180) loading tests/sso/realm.json. The app runs on its own
// server and port, because the sign-in methods are read from the environment
// at start-up.
const APP = 'http://127.0.0.1:3300'

export default defineConfig({
  ...sharedConfig,
  projects: [
    {
      name: 'sso',
      testDir: 'tests/sso',
      testMatch: '*.test.ts',
      use: { baseURL: APP },
    },
  ],
  timeout: 120_000,
  webServer: {
    command: 'node tests/sso/start-server.mjs',
    url: APP,
    reuseExistingServer: true,
    timeout: 240_000,
    env: {
      HOST: '127.0.0.1',
      PORT: '3300',
      SHEETBASE_DEV_AUTH_FREE: 'false',
      SHEETBASE_RATE_LIMIT_MAX: '100000',
      BETTER_AUTH_URL: APP,
    },
  },
})
