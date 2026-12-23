import type { PluginRunLog } from './run-logs-client'
import { z } from 'zod'
// @vitest-environment node
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'

import { createDataClient } from '../data-client'
import type { SessionAuthDeps } from '../request-auth'
import {
  handlePluginDevInstall,
  handlePluginDevLink,
  handlePluginDevStatus,
} from './dev-link.server'
import type { DevLinkDeps, DevLinkState } from './dev-link.server'
import { readExample } from './testing/local-python'

vi.hoisted(() => {
  const secret = 'x'.repeat(32)

  process.env.DATABASE_URL ??=
    'postgresql://sheetbase:sheetbase@localhost:5432/sheetbase'
  process.env.FORMULA_DATABASE_URL ??=
    'postgresql://sheetbase:sheetbase@localhost:5432/sheetbase'
  process.env.BETTER_AUTH_SECRET ??= secret
  process.env.PGRST_JWT_SECRET ??= secret
})

const zip = (files: Record<string, string>) =>
  zipSync(
    Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])),
  )

const manifestId = (files: Record<string, string>) =>
  z.object({ id: z.string() }).parse(JSON.parse(files['plugin.json'])).id

const wire = (id: string, status: string, files: Record<string, string>) => ({
  id,
  workspace_id: 'ws-1',
  key: 'cell-count',
  name: 'Cell count',
  version: '1.0.0',
  source: 'upload',
  manifest: JSON.parse(files['plugin.json']),
  status,
  disabled_points: [],
  credential_id: null,
  created_at: '2026-12-23T00:00:00Z',
  updated_at: '2026-12-23T00:00:00Z',
})

function setup(options: {
  link?: boolean
  existing?: { devLinked: boolean }
  verify?: SessionAuthDeps['verifyBearer']
  logs?: PluginRunLog[]
}) {
  const files = readExample('cell-count')
  const linked = new Set<string>()

  let link: DevLinkState = options.link
    ? { enabled: true, expiresAt: '2099-01-01T00:00:00Z', enabledAt: null }
    : { enabled: false, expiresAt: null, enabledAt: null }

  const existing = options.existing ? [wire('ext-1', 'enabled', files)] : []

  if (options.existing?.devLinked) linked.add('ext-1')

  const calls: string[] = []

  const rpc = vi.fn(async (name: string) => {
    calls.push(name)

    if (name === 'install_extension' || name === 'update_extension')
      return wire('ext-1', 'installed', files)

    if (name === 'enable_extension') return wire('ext-1', 'enabled', files)

    if (name === 'disable_extension') return wire('ext-1', 'disabled', files)

    return null
  })

  const list = vi.fn(async (table: string) =>
    table === 'extensions' ? existing : (options.logs ?? []),
  )

  const client = Object.assign(createDataClient(), { rpc, list })

  const deps: DevLinkDeps = {
    install: {
      auth: {
        getSession: async () => null,
        getWorkspaceForUser: async () => null,
        mintToken: async () => 'minted',
        verifyBearer:
          options.verify ??
          (async () => ({
            userId: 'u-admin',
            workspaceId: 'ws-1',
            credentialId: 'cred-1',
          })),
      },
      makeClient: () => client,
      savePackage: async () => {},
    },
    store: {
      get: async () => link,
      set: async ({ hours }) => {
        link = {
          enabled: true,
          expiresAt: `in ${hours}h`,
          enabledAt: 'now',
        }

        return link
      },
      clear: async () => {
        link = { enabled: false, expiresAt: null, enabledAt: null }

        return [...linked]
      },
      isDevLinked: async (id) => linked.has(id),
      markDevLinked: async (id) => {
        linked.add(id)
      },
      devLinked: async () => [...linked],
    },
  }

  return { deps, rpc, calls, files, linked }
}

const post = (body: Uint8Array | string, token: string | null = 'sbk_dev') =>
  new Request('https://lab.example/api/plugins/dev', {
    method: 'POST',
    headers: token ? { authorization: `Bearer ${token}` } : {},
    // SAFETY: the callers pass a Uint8Array or a string, both valid fetch bodies.
    body: body as BodyInit,
  })

describe('POST /api/plugins/dev (the live link)', () => {
  it('asks for a token, never a browser session', async () => {
    const { deps } = setup({ link: true })
    const response = await handlePluginDevInstall(post('x', null), deps)
    expect(response.status).toBe(401)
    expect(await response.json()).toMatchObject({
      error: { code: 'token_required' },
    })
  })

  it('refuses a token without the plugins:dev scope', async () => {
    const verify = vi.fn(async () => null)
    const { deps, rpc } = setup({ link: true, verify })
    const response = await handlePluginDevInstall(post('x'), deps)
    expect(verify).toHaveBeenCalledWith('sbk_dev', 'plugins:dev')
    expect(response.status).toBe(401)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('does nothing while the workspace has not switched the link on', async () => {
    const { deps, rpc, files } = setup({ link: false })
    const response = await handlePluginDevInstall(post(zip(files)), deps)
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({
      error: { code: 'dev_link_off' },
    })

    expect(rpc).not.toHaveBeenCalled()
  })

  it('installs a new plugin, switches it on and remembers it came in by the link', async () => {
    const { deps, calls, files, linked } = setup({ link: true })
    const response = await handlePluginDevInstall(post(zip(files)), deps)
    expect(response.status).toBe(200)

    // SAFETY: the route answers with the plugin summary checked below.
    const body = (await response.json()) as {
      plugin: { id: string }
      extension: { status: string }
    }

    expect(body.plugin.id).toBe(manifestId(files))
    expect(body.extension.status).toBe('enabled')
    expect(calls).toEqual([
      'require_capability',
      'install_extension',
      'enable_extension',
    ])

    expect(linked.has('ext-1')).toBe(true)
  })

  it('updates a plugin that came in by the link and switches it back on', async () => {
    const { deps, calls, files } = setup({
      link: true,
      existing: { devLinked: true },
    })

    const response = await handlePluginDevInstall(post(zip(files)), deps)
    expect(response.status).toBe(200)
    expect(calls).toEqual([
      'require_capability',
      'update_extension',
      'enable_extension',
    ])
  })

  it('never replaces a plugin an administrator installed and reviewed', async () => {
    const { deps, calls, files } = setup({
      link: true,
      existing: { devLinked: false },
    })

    const response = await handlePluginDevInstall(post(zip(files)), deps)
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      error: { code: 'reviewed_install' },
    })

    expect(calls).toEqual(['require_capability'])
  })

  it('refuses a token whose owner cannot manage plugins', async () => {
    const { deps, rpc, files } = setup({ link: true })
    rpc.mockImplementationOnce(async () => {
      throw new Error('capability required')
    })

    const response = await handlePluginDevInstall(post(zip(files)), deps)
    expect(response.status).toBe(403)
  })

  it('says what is wrong with a broken package', async () => {
    const { deps, files } = setup({ link: true })
    const broken = { ...files, 'plugin.json': '{ "id": 4 }' }
    const response = await handlePluginDevInstall(post(zip(broken)), deps)
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      error: { code: 'invalid_package' },
    })
  })
})

describe('GET /api/plugins/dev (what the linked plugin said)', () => {
  const get = (query: string) =>
    new Request(`https://lab.example/api/plugins/dev?${query}`, {
      headers: { authorization: 'Bearer sbk_dev' },
    })

  it('returns the calls newest last, only after the given time, and only for a linked plugin', async () => {
    const entry = {
      kind: 'operation',
      entry: 'ops:viability',
      duration_ms: 12,
      output: [],
    }

    const logs = [
      {
        ...entry,
        id: 'b',
        ok: false,
        error: 'boom',
        created_at: '2026-12-23T10:00:02Z',
      },
      {
        ...entry,
        id: 'a',
        ok: true,
        error: null,
        created_at: '2026-12-23T10:00:01Z',
      },
    ]

    const { deps } = setup({
      link: true,
      existing: { devLinked: true },
      logs,
    })

    const all = await handlePluginDevStatus(get('key=cell-count'), deps)
    // SAFETY: the route answers with a list of run logs.
    expect(
      ((await all.json()) as { logs: Array<{ id: string }> }).logs,
    ).toEqual([logs[1], logs[0]])

    const later = await handlePluginDevStatus(
      get('key=cell-count&since=2026-12-23T10:00:01Z'),
      deps,
    )

    // SAFETY: the route answers with a list of run logs.
    expect(
      ((await later.json()) as { logs: Array<{ id: string }> }).logs,
    ).toEqual([logs[0]])

    const reviewed = setup({ link: true, existing: { devLinked: false } })

    const refused = await handlePluginDevStatus(
      get('key=cell-count'),
      reviewed.deps,
    )

    expect(refused.status).toBe(404)
  })
})

describe('/api/plugins/dev-link (the administrator switch)', () => {
  const headers = {
    authorization: 'Bearer sbk_admin',
    'content-type': 'application/json',
  }

  const send = (method: 'GET' | 'POST', body = '') =>
    method === 'GET'
      ? new Request('https://lab.example/api/plugins/dev-link', { headers })
      : new Request('https://lab.example/api/plugins/dev-link', {
          method: 'POST',
          headers,
          body,
        })

  it('switches the link on for a number of hours and off again', async () => {
    const verify = vi.fn(async () => ({
      userId: 'u-admin',
      workspaceId: 'ws-1',
      credentialId: 'cred-1',
    }))

    const { deps } = setup({ verify })

    const on = await handlePluginDevLink(
      send('POST', '{"enabled":true,"hours":4}'),
      deps,
    )

    expect(verify).toHaveBeenCalledWith('sbk_admin', 'admin:write')
    expect(await on.json()).toMatchObject({
      link: { enabled: true, expiresAt: 'in 4h' },
    })

    const read = await handlePluginDevLink(send('GET'), deps)
    expect(verify).toHaveBeenLastCalledWith('sbk_admin', 'admin:read')
    expect(await read.json()).toMatchObject({ link: { enabled: true } })
  })

  it('clears what a link that ran out brought in whenever the link is read', async () => {
    const { deps } = setup({})
    const sweep = vi.fn(async () => 1)

    await handlePluginDevLink(send('GET'), { ...deps, sweep })
    expect(sweep).toHaveBeenCalledOnce()
  })

  it('refuses hours outside 1 to 720, and anything that is not a yes or a no', async () => {
    const { deps } = setup({})

    for (const body of [
      '{"enabled":true,"hours":0}',
      '{"enabled":true,"hours":721}',
      '{"enabled":"yes"}',
      'null',
    ])
      expect((await handlePluginDevLink(send('POST', body), deps)).status).toBe(
        400,
      )
  })

  it('switching off also switches off every plugin that came in by the link', async () => {
    const { deps, calls } = setup({
      link: true,
      existing: { devLinked: true },
    })

    const response = await handlePluginDevLink(
      send('POST', '{"enabled":false}'),
      deps,
    )

    expect(await response.json()).toMatchObject({
      link: { enabled: false },
      switchedOff: 1,
    })

    expect(calls).toContain('disable_extension')
  })

  it('leaves a reviewed plugin running when the link goes off', async () => {
    const { deps, calls } = setup({
      link: true,
      existing: { devLinked: false },
    })

    await handlePluginDevLink(send('POST', '{"enabled":false}'), deps)
    expect(calls).not.toContain('disable_extension')
  })

  it('refuses to switch the link on, says so when read, and still lets it be switched off', async () => {
    const { deps } = setup({ link: true })
    const here = { ...deps, refused: () => true }

    const on = await handlePluginDevLink(
      send('POST', '{"enabled":true,"hours":4}'),
      here,
    )

    expect(on.status).toBe(403)
    expect(await on.json()).toMatchObject({
      error: { code: 'dev_link_unavailable' },
    })

    const read = await handlePluginDevLink(send('GET'), here)

    expect(await read.json()).toMatchObject({ available: false })

    const off = await handlePluginDevLink(
      send('POST', '{"enabled":false}'),
      here,
    )

    expect(off.status).toBe(200)
  })
})

describe('an install that signs every visitor in', () => {
  it('never takes a plugin, even with the link on and a good token', async () => {
    const { deps, rpc, files } = setup({ link: true })

    const response = await handlePluginDevInstall(post(zip(files)), {
      ...deps,
      refused: () => true,
    })

    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({
      error: { code: 'dev_link_unavailable' },
    })

    expect(rpc).not.toHaveBeenCalled()
  })
})
