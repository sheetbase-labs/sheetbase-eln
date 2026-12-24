// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { createDataClient } from '../data-client'
import type { SessionAuthDeps } from '../request-auth'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'
  process.env.FORMULA_DATABASE_URL =
    'postgresql://test:test@localhost:5432/test'
  process.env.BETTER_AUTH_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-at-least-thirty-two-chars'
  process.env.POSTGREST_URL = 'http://postgrest.test'
})

const { handlePluginCatalogue } = await import('./catalogue-route.server')

const signedIn: SessionAuthDeps = {
  getSession: async () => ({
    user: { id: 'u' },
    session: { id: 'session-1' },
  }),
  getWorkspaceForUser: async () => ({ id: 'w' }),
  mintToken: async () => 't',
}

function client(allowed: boolean) {
  return createDataClient(async (input) => {
    const url = input instanceof Request ? input.url : String(input)

    if (url.includes('/rpc/require_capability') && !allowed)
      return Response.json({ message: 'no' }, { status: 403 })

    return Response.json(
      url.includes('/rpc/') && !url.includes('list_plugin_trusted_keys')
        ? null
        : [],
    )
  })
}

const saved = vi.fn(async () => {})

const deps = (allowed = true, examples?: string) => ({
  auth: signedIn,
  makeClient: () => client(allowed),
  install: {
    auth: signedIn,
    makeClient: () => client(allowed),
    savePackage: saved,
  },
  examples,
})

const call = (path: string, method = 'GET') =>
  new Request(`http://x/api/plugins/catalogue${path}`, { method })

const listSchema = z.object({
  plugins: z.array(
    z.object({
      entry: z.string(),
      source: z.string(),
      trust: z.object({ state: z.string() }),
    }),
  ),
})

afterEach(() => {
  delete process.env.SHEETBASE_PLUGIN_TRUSTED_KEYS
})

function copiedExample() {
  const root = mkdtempSync(join(tmpdir(), 'catalogue-'))

  cpSync(
    join(process.cwd(), 'sdks/plugin-python/examples/cell-count'),
    join(root, 'cell-count'),
    { recursive: true },
  )

  const out = execFileSync(
    'node',
    ['scripts/plugin-signing.mjs', 'keygen', join(root, 'key')],
    { encoding: 'utf8' },
  )

  const publicKey = z
    .object({ publicKey: z.string() })
    .parse(JSON.parse(out.slice(0, out.indexOf('\n}') + 2))).publicKey

  execFileSync('node', [
    'scripts/plugin-signing.mjs',
    'sign',
    join(root, 'cell-count'),
    join(root, 'key.private.pem'),
  ])

  return { root, publicKey }
}

describe('the plugin catalogue', () => {
  it('lists the plugins that come with the app and the repository examples', async () => {
    const response = await handlePluginCatalogue(call(''), deps())
    const body = listSchema.parse(await response.json())

    expect(response.status).toBe(200)

    expect(
      body.plugins.find((p) => p.entry === 'plugins/chemistry'),
    ).toMatchObject({ source: 'included', trust: { state: 'unsigned' } })

    expect(
      body.plugins.find((p) => p.entry === 'examples/cell-count')?.source,
    ).toBe('example')
  })

  it('lets anyone who can see plugins read it, and refuses adding for someone who cannot manage them', async () => {
    expect((await handlePluginCatalogue(call(''), deps(false))).status).toBe(
      200,
    )

    expect(
      (
        await handlePluginCatalogue(
          call('?entry=examples/cell-count&mode=check', 'POST'),
          deps(false),
        )
      ).status,
    ).toBe(403)
  })

  it('shows one plugin before install, with what it adds and its signer state', async () => {
    const response = await handlePluginCatalogue(
      call('?entry=examples/cell-count&mode=check', 'POST'),
      deps(),
    )

    const body = z
      .object({
        plugin: z.object({
          name: z.string(),
          trust: z.object({ state: z.string() }),
        }),
      })
      .parse(await response.json())

    expect(response.status).toBe(200)
    expect(body.plugin.trust.state).toBe('unsigned')
    expect(saved).not.toHaveBeenCalled()
  })

  it('refuses a plugin signed with a key the install does not trust', async () => {
    const { root } = copiedExample()

    const response = await handlePluginCatalogue(
      call('?entry=examples/cell-count&mode=install&acknowledge=1', 'POST'),
      deps(true, root),
    )

    expect(response.status).toBe(400)
    expect(JSON.stringify(await response.json())).toContain('doesn’t trust')
    expect(saved).not.toHaveBeenCalled()
  })

  it('names the signer when its key is trusted', async () => {
    const { root, publicKey } = copiedExample()

    process.env.SHEETBASE_PLUGIN_TRUSTED_KEYS = JSON.stringify([
      { name: 'Acme Labs', publicKey },
    ])

    const response = await handlePluginCatalogue(
      call('?entry=examples/cell-count&mode=check', 'POST'),
      deps(true, root),
    )

    const body = z
      .object({ plugin: z.object({ trust: z.object({ signer: z.string() }) }) })
      .parse(await response.json())

    expect(body.plugin.trust.signer).toBe('Acme Labs')
  })

  it('needs the install to be acknowledged, and knows only listed plugins', async () => {
    const noAck = await handlePluginCatalogue(
      call('?entry=examples/cell-count&mode=install', 'POST'),
      deps(),
    )

    const unknown = await handlePluginCatalogue(
      call('?entry=examples/nope&mode=check', 'POST'),
      deps(),
    )

    expect(noAck.status).toBe(400)
    expect(unknown.status).toBe(404)
  })
})
