// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { createDataClient } from '../data-client'
import type { ExtensionWire } from './client'
import { parseExtensionManifest } from './manifest'
import { buildPluginPackage } from './package'
import type { HostBridge } from './operation-host.server'
import type { ExtensionRuntimeDeps } from './runtime.server'
import { handleExtensionRun } from './run-route.server'
import type { ExtensionRunRouteDeps } from './run-route.server'

const invoke = vi.hoisted(() => vi.fn())

const perform = vi.hoisted(() => vi.fn<NonNullable<HostBridge['perform']>>())

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'
  process.env.FORMULA_DATABASE_URL =
    'postgresql://test:test@localhost:5432/test'
  process.env.BETTER_AUTH_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-at-least-thirty-two-chars'
})

const pkg = buildPluginPackage({
  'plugin.json': JSON.stringify({
    id: 'acme.chemistry',
    name: 'Chemistry',
    version: '1.0.0',
    description: 'Chemistry operations.',
    author: 'Acme',
    provides: {
      operations: [
        {
          id: 'add-lot',
          title: 'Add lot',
          description: 'Adds a lot.',
          access: 'write',
          inputs: [{ name: 'compound_id', type: 'text', required: true }],
          outputs: [],
          run: 'ops:add_lot',
        },
      ],
    },
  }),
  'python/ops.py': 'def add_lot(input):\n    return {}\n',
})

const runtime: ExtensionRuntimeDeps = {
  loadInstall: async () => ({
    id: 'ext-1',
    key: 'chemistry',
    name: 'Chemistry',
    status: 'enabled',
    manifest: structuredClone(pkg.manifest),
    disabledPoints: [],
  }),
  loadPackage: async () => pkg.files,
  listRuntime: async () => [],
  executePython: async () => {
    throw new Error('The plugin run is replaced in this harness.')
  },
  invoke,
  audit: async () => undefined,
  now: () => 0,
}

const install: ExtensionWire = {
  id: 'ext-1',
  workspace_id: 'w',
  key: 'chemistry',
  name: 'Chemistry',
  version: '1.0.0',
  source: 'https://extensions.example.com/chemistry-1.0.0.tgz',
  manifest: parseExtensionManifest({
    id: 'acme.chemistry',
    name: 'Chemistry',
    version: '1.0.0',
    source: 'https://extensions.example.com/chemistry-1.0.0.tgz',
    capabilities: ['record.create'],
    scopes: ['projects:read'],
    contributions: {},
  }),
  status: 'enabled',
  disabled_points: [],
  credential_id: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
}

const hostBridge: Pick<HostBridge, 'perform' | 'install'> = {
  perform,
  install: async () => install,
}

const deps: ExtensionRunRouteDeps = {
  getSession: async () => ({ user: { id: 'u' } }),
  getMember: async () => ({ workspaceId: 'w', role: 'member' }),
  runtime,
  host: async () => ({
    client: createDataClient(async () => Response.json([])),
    ...hostBridge,
  }),
}

const postBody = z.object({
  hostResults: z
    .array(
      z.object({
        ok: z.boolean(),
        result: z.unknown().optional(),
        error: z.string().optional(),
        code: z.string().optional(),
      }),
    )
    .optional(),
  approved: z.array(z.number()).optional(),
})

const post = (extra: z.infer<typeof postBody> = {}) =>
  new Request('http://x/api/plugins/run', {
    method: 'POST',
    body: JSON.stringify({
      kind: 'operation',
      extensionKey: 'chemistry',
      operationId: 'add-lot',
      input: { compound_id: 'c1' },
      ...extra,
    }),
  })

const read = {
  name: 'sheetbase.lab.act',
  arguments: { action: 'list_compound_lots' },
}

const write = {
  name: 'sheetbase.lab.act',
  arguments: { action: 'add_compound_lot' },
}

const doneBody = z.object({ output: z.unknown(), durationMs: z.number() })

const confirmBody = z.object({
  confirm: z.object({ index: z.number(), summary: z.string().nullable() }),
  hostResults: z.array(z.unknown()),
})

beforeEach(() => {
  invoke.mockReset()
  perform.mockReset()
})

describe('an operation that calls into the app', () => {
  it('makes a read at once and runs the operation again with the answer', async () => {
    invoke
      .mockResolvedValueOnce({ output: {}, durationMs: 1, hostCalls: [read] })
      .mockResolvedValueOnce({ output: { lots: 2 }, durationMs: 1 })
    perform.mockResolvedValueOnce({ ok: true, result: [{}, {}] })
    const response = await handleExtensionRun(post(), deps)
    expect(response.status).toBe(200)
    expect(doneBody.parse(await response.json()).output).toEqual({ lots: 2 })
    expect(invoke.mock.calls[1][0].hostResults).toEqual([
      { ok: true, result: [{}, {}] },
    ])
  })

  it('stops at a change and says which, keeping the answers so far', async () => {
    invoke.mockResolvedValueOnce({
      output: {},
      durationMs: 1,
      hostCalls: [read, write],
    })
    perform
      .mockResolvedValueOnce({ ok: true, result: [] })
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        code: 'confirmation_needed',
        message: 'x',
        summary: 'Add a lot to a compound',
      })
    const response = await handleExtensionRun(post(), deps)
    expect(response.status).toBe(409)

    const body = confirmBody.parse(await response.json())

    expect(body.confirm).toMatchObject({
      index: 1,
      summary: 'Add a lot to a compound',
    })
    expect(body.hostResults).toEqual([{ ok: true, result: [] }])
  })

  it('makes the change once the person has said yes to that call', async () => {
    invoke
      .mockResolvedValueOnce({ output: {}, durationMs: 1, hostCalls: [write] })
      .mockResolvedValueOnce({ output: { lots: 3 }, durationMs: 1 })
    perform.mockResolvedValueOnce({
      ok: true,
      result: { identifier: 'LOT-0003' },
    })

    const response = await handleExtensionRun(
      post({ hostResults: [{ ok: true, result: [] }], approved: [1] }),
      deps,
    )

    expect(response.status).toBe(200)
    expect(perform.mock.calls[0][1].confirmed).toBe(true)
  })

  it('gives a refused call back to the plugin as an error it can handle', async () => {
    invoke
      .mockResolvedValueOnce({ output: {}, durationMs: 1, hostCalls: [read] })
      .mockResolvedValueOnce({ output: {}, durationMs: 1 })
    perform.mockResolvedValueOnce({
      ok: false,
      status: 403,
      code: 'scope_missing',
      message: 'This plugin did not ask for lab:read.',
    })
    await handleExtensionRun(post(), deps)
    expect(invoke.mock.calls[1][0].hostResults).toEqual([
      {
        ok: false,
        error: 'This plugin did not ask for lab:read.',
        code: 'scope_missing',
      },
    ])
  })
})
