// @vitest-environment node

import { afterAll, describe, expect, it, vi } from 'vitest'

import type { PluginApiDeps } from './api-route.server'
import type { ExtensionRunRouteDeps } from './run-route.server'

vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:1/test')

vi.stubEnv('FORMULA_DATABASE_URL', 'postgresql://test:test@localhost:1/test')

vi.stubEnv('BETTER_AUTH_SECRET', 'extension-unit-test-secret-not-for-use')

vi.stubEnv('PGRST_JWT_SECRET', 'extension-unit-test-token-not-for-use')

afterAll(() => vi.unstubAllEnvs())

const { handlePluginOperationApi } = await import('./api-route.server')

function depsFor(role: string): PluginApiDeps {
  return {
    getSession: async () => ({ user: { id: 'u1' } }),
    getMember: async () => ({ workspaceId: 'w', role }),
    // SAFETY: the role gate refuses before the runtime is touched.
    runtime: {} as ExtensionRunRouteDeps['runtime'],
    authenticate: async () => ({
      workspaceId: 'w',
      userId: 'u1',
      role,
      scopes: null,
    }),
  }
}

const send = (role: string) =>
  handlePluginOperationApi(
    new Request('http://x/api/plugins/x/operations/y', {
      method: 'POST',
      body: JSON.stringify({ input: {} }),
    }),
    { key: 'cell-count', id: 'viability' },
    depsFor(role),
  )

describe('plugin operation API roles', () => {
  it('refuses a client_viewer with 403', async () => {
    expect((await send('client_viewer')).status).toBe(403)
  })

  it('refuses an unknown role with 403', async () => {
    expect((await send('unknown')).status).toBe(403)
  })
})
