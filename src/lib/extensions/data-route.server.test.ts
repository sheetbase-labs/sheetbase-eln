// @vitest-environment node

import { afterAll, describe, expect, it, vi } from 'vitest'

import type { ExtensionRunRouteDeps } from './run-route.server'

vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:1/test')

vi.stubEnv('FORMULA_DATABASE_URL', 'postgresql://test:test@localhost:1/test')

vi.stubEnv('BETTER_AUTH_SECRET', 'extension-unit-test-secret-not-for-use')

vi.stubEnv('PGRST_JWT_SECRET', 'extension-unit-test-token-not-for-use')

afterAll(() => vi.unstubAllEnvs())

const { handleExtensionData } = await import('./data-route.server')

function depsFor(role: string): ExtensionRunRouteDeps {
  return {
    getSession: async () => ({ user: { id: 'u1' } }),
    getMember: async () => ({ workspaceId: 'w', role }),
    // SAFETY: the role gate refuses before the runtime is touched.
    runtime: {} as ExtensionRunRouteDeps['runtime'],
  }
}

const send = (role: string) =>
  handleExtensionData(
    new Request('http://x/api/plugins/data', {
      method: 'POST',
      body: JSON.stringify({ kind: 'import', extensionKey: 'x' }),
    }),
    depsFor(role),
  )

describe('plugin data route roles', () => {
  it('refuses a client_viewer with 403', async () => {
    expect((await send('client_viewer')).status).toBe(403)
  })

  it('refuses an unknown role with 403', async () => {
    expect((await send('unknown')).status).toBe(403)
  })

  it('does not refuse a scientist on the role gate', async () => {
    expect((await send('scientist')).status).not.toBe(403)
  })
})
