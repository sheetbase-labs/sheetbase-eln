// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { buildPluginPackage, PluginPackageError } from './package'
import { REMOTE_HEADERS } from './remote-config'
import {
  RemoteCallError,
  callRemote,
  generateRemoteSecret,
  openRemoteSecret,
  planRemoteSave,
  resetRemoteBreakers,
  sealRemoteSecret,
  signRemoteRequest,
  verifyRemoteRequest,
} from './remote-runtime.server'
import type {
  RemoteDeps,
  RemoteJob,
  RemoteTarget,
} from './remote-runtime.server'
import { ExtensionRunError, invokeExtension } from './runtime.server'
import type { ExtensionRuntimeDeps, PluginRunRecord } from './runtime.server'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'
  process.env.FORMULA_DATABASE_URL =
    'postgresql://test:test@localhost:5432/test'
  process.env.BETTER_AUTH_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-at-least-thirty-two-chars'
})

const secret = 'sbsk_test-secret'

const target: RemoteTarget = {
  url: 'https://tools.example.org/sheetbase',
  secret,
  allowPrivate: false,
}

const job: RemoteJob = {
  plugin: 'viability',
  workspaceId: 'w1',
  kind: 'operation',
  entry: 'counting:viability',
  input: { live: 92, dead: 8 },
  inputs: {},
}

const limits = { timeoutMs: 5000, maxBytes: 1_000_000, maxRows: 100 }

const json = (body: z.core.util.JSONType, status = 200) =>
  new Response(JSON.stringify(body), { status })

const fetching = (answer: () => Response | Promise<Response>) =>
  vi.fn<RemoteDeps['fetch']>(async () => answer())

beforeEach(() => resetRemoteBreakers())

describe('signing', () => {
  const body = '{"a":1}'

  const headers = () =>
    Object.fromEntries(
      Object.entries(
        signRemoteRequest({
          secret,
          path: '/sheetbase',
          body,
          plugin: 'viability',
          workspaceId: 'w1',
          now: 1_000_000_000_000,
          nonce: 'n1',
        }),
      ),
    )

  const verify = (over: Partial<Parameters<typeof verifyRemoteRequest>[0]>) =>
    verifyRemoteRequest({
      secret,
      path: '/sheetbase',
      body,
      headers: headers(),
      now: 1_000_000_000_000,
      ...over,
    })

  it('accepts what Sheetbase signed', () => {
    expect(verify({})).toEqual({ ok: true })
  })

  it('refuses a changed body, another path or another key', () => {
    expect(verify({ body: '{"a":2}' })).toMatchObject({ ok: false })
    expect(verify({ path: '/other' })).toMatchObject({ ok: false })
    expect(verify({ secret: 'sbsk_other' })).toMatchObject({ ok: false })
  })

  it('refuses a request that is too old or from the future', () => {
    expect(verify({ now: 1_000_000_000_000 + 301_000 })).toMatchObject({
      ok: false,
      reason: 'timestamp outside the window',
    })
    expect(verify({ now: 1_000_000_000_000 - 301_000 })).toMatchObject({
      ok: false,
    })
  })

  it('refuses a request played again', () => {
    const seen = new Set<string>()

    const once = () =>
      verify({
        seenNonce: (nonce) => {
          const again = seen.has(nonce)
          seen.add(nonce)

          return again
        },
      })

    expect(once()).toEqual({ ok: true })
    expect(once()).toMatchObject({ ok: false, reason: 'nonce already used' })
  })

  it('makes a new nonce for every call', () => {
    const a = signRemoteRequest({
      secret,
      path: '/x',
      body,
      plugin: 'p',
      workspaceId: 'w',
    })

    const b = signRemoteRequest({
      secret,
      path: '/x',
      body,
      plugin: 'p',
      workspaceId: 'w',
    })

    expect(a[REMOTE_HEADERS.nonce]).not.toBe(b[REMOTE_HEADERS.nonce])
  })
})

describe('the signing key', () => {
  it('is long, random and kept sealed', () => {
    const a = generateRemoteSecret()
    expect(a).toMatch(/^sbsk_[A-Za-z0-9_-]{40,}$/)
    expect(generateRemoteSecret()).not.toBe(a)
    const sealed = sealRemoteSecret(a)
    expect(sealed).not.toContain(a)
    expect(openRemoteSecret(sealed)).toBe(a)
    expect(openRemoteSecret('garbage')).toBeNull()
  })

  it('stays when the plugin stays, and changes when it moves', () => {
    const first = planRemoteSave(null, 'https://a.example.org/x')
    expect(first.newSecret).toMatch(/^sbsk_/)
    expect(first.stored.allowPrivate).toBe(false)

    const stay = planRemoteSave(
      { ...first.stored, allowPrivate: true },
      'https://a.example.org/y',
    )

    expect(stay.newSecret).toBeNull()
    expect(stay.stored.sealedSecret).toBe(first.stored.sealedSecret)
    expect(stay.stored.allowPrivate).toBe(true)

    const moved = planRemoteSave(
      { ...first.stored, allowPrivate: true },
      'https://b.example.org/x',
    )

    expect(moved.newSecret).toMatch(/^sbsk_/)
    expect(moved.stored.sealedSecret).not.toBe(first.stored.sealedSecret)
    expect(moved.stored.allowPrivate).toBe(false)

    expect(planRemoteSave(first.stored, undefined).stored.url).toBeNull()
  })
})

describe('calling an address', () => {
  it('sends the signed call and returns the rows', async () => {
    const fetch = fetching(() =>
      json({ rows: [{ viability: 92 }], logs: ['hi'] }),
    )

    const result = await callRemote(target, job, limits, {
      fetch,
      now: () => 1_000_000_000_000,
    })

    expect(result).toEqual({ rows: [{ viability: 92 }], logs: ['hi'] })
    const [url, init] = fetch.mock.calls[0]
    const sentBody = z.string().parse(init?.body)
    expect(url).toBe(target.url)
    expect(init?.allowPrivate).toBe(false)
    expect(JSON.parse(sentBody)).toMatchObject({
      protocol: 1,
      plugin: 'viability',
      workspace: 'w1',
      kind: 'operation',
      entry: 'counting:viability',
      input: { live: 92, dead: 8 },
    })

    expect(
      verifyRemoteRequest({
        secret,
        path: '/sheetbase',
        body: sentBody,
        headers: Object.fromEntries(new Headers(init?.headers)),
        now: 1_000_000_000_000,
      }),
    ).toEqual({ ok: true })
  })

  it('says the key is out of date when the address refuses the signature', async () => {
    await expect(
      callRemote(target, job, limits, {
        fetch: fetching(() => json({ error: 'bad signature' }, 401)),
        now: () => 0,
      }),
    ).rejects.toMatchObject({ code: 'remote_rejected' })
  })

  it('passes the plugin’s own refusal on, without counting it as a failing service', async () => {
    const fetch = fetching(() =>
      json({ error: { message: 'Dead cells must be a number.' } }, 422),
    )

    for (let i = 0; i < 5; i += 1)
      await expect(
        callRemote(target, job, limits, { fetch, now: () => 0 }),
      ).rejects.toMatchObject({
        code: 'remote_refused',
        message: 'Dead cells must be a number.',
      })
    expect(fetch).toHaveBeenCalledTimes(5)
  })

  it('stops asking a failing address for a while, then tries again', async () => {
    const fetch = fetching(() => json({ error: 'down' }, 503))
    let now = 0

    for (let i = 0; i < 3; i += 1)
      await expect(
        callRemote(target, job, limits, { fetch, now: () => now }),
      ).rejects.toMatchObject({ code: 'remote_unavailable' })
    expect(fetch).toHaveBeenCalledTimes(3)

    const skipped = callRemote(target, job, limits, { fetch, now: () => now })
    await expect(skipped).rejects.toMatchObject({
      code: 'remote_unavailable',
      message: expect.stringContaining('isn’t answering'),
    })
    expect(fetch).toHaveBeenCalledTimes(3)

    now = 31_000
    await expect(
      callRemote(target, job, limits, { fetch, now: () => now }),
    ).rejects.toMatchObject({ code: 'remote_unavailable' })
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  it('does not hold the call past the time limit', async () => {
    const fetch = vi.fn<RemoteDeps['fetch']>(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(
              Object.assign(new Error('aborted'), { name: 'TimeoutError' }),
            ),
          )
        }),
    )

    const started = Date.now()

    await expect(
      callRemote(
        target,
        job,
        { ...limits, timeoutMs: 50 },
        {
          fetch,
          now: () => 0,
        },
      ),
    ).rejects.toMatchObject({
      code: 'remote_unavailable',
      message: expect.stringContaining('didn’t answer within'),
    })
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('refuses an answer that is not rows', async () => {
    await expect(
      callRemote(target, job, limits, {
        fetch: fetching(() => json({ nope: true })),
        now: () => 0,
      }),
    ).rejects.toMatchObject({ code: 'remote_bad_answer' })
    await expect(
      callRemote(target, job, limits, {
        fetch: fetching(() => new Response('<html>', { status: 200 })),
        now: () => 0,
      }),
    ).rejects.toMatchObject({ code: 'remote_bad_answer' })
  })

  it('refuses too many rows and too much data', async () => {
    await expect(
      callRemote(
        target,
        job,
        { ...limits, maxRows: 1 },
        {
          fetch: fetching(() => json({ rows: [{}, {}] })),
          now: () => 0,
        },
      ),
    ).rejects.toMatchObject({ code: 'remote_too_large' })
    await expect(
      callRemote(
        target,
        { ...job, input: { text: 'x'.repeat(200) } },
        { ...limits, maxBytes: 100 },
        {
          fetch: fetching(() => json({ rows: [] })),
          now: () => 0,
        },
      ),
    ).rejects.toMatchObject({ code: 'remote_too_large' })
  })
})

describe('addresses that must be refused', () => {
  const refused = async (url: string, allowPrivate: boolean) => {
    const error = await callRemote(
      { ...target, url, allowPrivate },
      job,
      limits,
    ).catch((cause: unknown) => cause)

    if (!(error instanceof RemoteCallError)) throw new Error('not refused')

    return error
  }

  it.each([
    'http://127.0.0.1:9/x',
    'http://localhost:9/x',
    'http://10.1.2.3/x',
    'http://192.168.1.5/x',
    'http://[::1]:9/x',
  ])(
    'refuses %s until an administrator allows a private network',
    async (url) => {
      const error = await refused(url, false)
      expect(error.code).toBe('remote_refused_address')
      expect(error.message).toContain('private network')
    },
  )

  it('never reaches a cloud metadata address, even when private is allowed', async () => {
    const error = await refused('http://169.254.169.254/latest', true)
    expect(error.code).toBe('remote_refused_address')
  })

  it('refuses a plain http address on the internet and an address with a password', async () => {
    expect((await refused('http://tools.example.org/x', false)).code).toBe(
      'remote_refused_address',
    )
    expect((await refused('https://u:p@tools.example.org/x', false)).code).toBe(
      'remote_refused_address',
    )
  })

  it('reaches a private address once an administrator allows it', async () => {
    const fetch = fetching(() => json({ rows: [{ ok: true }] }))

    await callRemote(
      { ...target, url: 'http://127.0.0.1:9/x', allowPrivate: true },
      job,
      limits,
      { fetch, now: () => 0 },
    )
    expect(fetch.mock.calls[0][1]).toMatchObject({ allowPrivate: true })
  })
})

describe('a package with a remote address', () => {
  const plugin = (
    over: { remote?: object; python?: object; run?: string } = {},
  ) => ({
    id: 'acme.counting',
    name: 'Counting',
    version: '1.0.0',
    description: 'Counts cells at an address.',
    remote: over.remote ?? { url: 'https://tools.example.org/sheetbase/' },
    provides: {
      operations: [
        {
          id: 'viability',
          title: 'Viability',
          description: 'Percent alive.',
          access: 'read',
          inputs: [{ name: 'live', type: 'integer', required: true }],
          outputs: [{ name: 'viability', type: 'number', required: true }],
          run: over.run ?? 'counting:viability',
        },
      ],
    },
    ...(over.python && { python: over.python }),
  })

  const build = (
    manifest: ReturnType<typeof plugin>,
    extra: Record<string, string> = {},
  ) => buildPluginPackage({ 'plugin.json': JSON.stringify(manifest), ...extra })

  it('needs no python/ folder and keeps the address without a trailing slash', () => {
    const pkg = build(plugin())
    expect(pkg.manifest.remote).toEqual({
      url: 'https://tools.example.org/sheetbase',
    })
  })

  it('refuses python/ files, python packages and a bad address', () => {
    expect(() =>
      build(plugin(), { 'python/counting.py': 'def viability(v): return v' }),
    ).toThrow(/remove the python\/ folder/)
    expect(() =>
      build(plugin({ python: { requirements: ['pandas'] } })),
    ).toThrow(/remote cannot go with python/)
    expect(() =>
      build(plugin({ remote: { url: 'ftp://x.example.org' } })),
    ).toThrow(PluginPackageError)
    expect(() =>
      build(plugin({ remote: { url: 'http://tools.example.org/x' } })),
    ).toThrow(/https/)
    expect(() =>
      build(plugin({ remote: { url: 'https://u:p@x.example.org/' } })),
    ).toThrow(/user name or password/)
    expect(() =>
      build(plugin({ remote: { url: 'https://x.example.org/?k=1' } })),
    ).toThrow(/\? or #/)
    expect(() => build(plugin({ remote: {} }))).toThrow(
      /remote.url is required/,
    )
    expect(() =>
      build(plugin({ remote: { url: 'https://x.example.org', extra: 1 } })),
    ).toThrow(/unknown key in remote: extra/)
  })

  it('allows plain http on a private network, which still needs an administrator', () => {
    expect(
      build(plugin({ remote: { url: 'http://10.0.0.5:8080/x' } })).manifest
        .remote?.url,
    ).toBe('http://10.0.0.5:8080/x')
  })

  it('keeps the same declarations: the run name must still look like module:function', () => {
    expect(() => build(plugin({ run: 'Not A Name' }))).toThrow(
      /module:function/,
    )
  })
})

describe('running an operation at an address', () => {
  const pkg = buildPluginPackage({
    'plugin.json': JSON.stringify({
      id: 'acme.counting',
      name: 'Counting',
      version: '1.0.0',
      description: 'Counts cells at an address.',
      remote: { url: 'https://tools.example.org/sheetbase' },
      provides: {
        operations: [
          {
            id: 'viability',
            title: 'Viability',
            description: 'Percent alive.',
            access: 'read',
            inputs: [
              { name: 'live', type: 'integer', required: true },
              { name: 'dead', type: 'integer', required: true },
            ],
            outputs: [{ name: 'viability', type: 'number', required: true }],
            run: 'counting:viability',
          },
        ],
      },
    }),
  })

  const build = (
    callRemoteFake: NonNullable<ExtensionRuntimeDeps['callRemote']>,
    runtime: Partial<
      NonNullable<
        Awaited<ReturnType<NonNullable<ExtensionRuntimeDeps['loadRuntime']>>>
      >
    > = {},
  ) => {
    const runs: PluginRunRecord[] = []

    const d: ExtensionRuntimeDeps = {
      loadInstall: async () => ({
        id: 'e1',
        key: 'counting',
        name: 'Counting',
        status: 'enabled',
        manifest: pkg.manifest,
        disabledPoints: [],
      }),
      loadPackage: async () => pkg.files,
      loadRuntime: async () => ({
        extensionId: 'e1',
        requirements: [],
        networkHosts: [],
        limitOverrides: {},
        environmentId: null,
        environmentState: 'none',
        environmentError: null,
        remoteUrl: 'https://tools.example.org/sheetbase',
        remoteSecret: sealRemoteSecret(secret),
        remoteAllowPrivate: false,
        ...runtime,
      }),
      executePython: vi.fn(async () => {
        throw new Error('the sandbox must not run a plugin that has an address')
      }),
      callRemote: callRemoteFake,
      recordRun: async (run) => {
        runs.push(run)
      },
      audit: async () => undefined,
      now: () => 0,
    }

    return { d, runs }
  }

  const args = {
    workspaceId: 'w1',
    actorUserId: 'u1',
    extensionKey: 'counting',
    itemId: 'viability',
    input: { live: 92, dead: 8 },
  }

  it('sends the declared name and the person’s values, and checks the answer', async () => {
    const call = vi.fn<NonNullable<ExtensionRuntimeDeps['callRemote']>>(
      async () => ({
        rows: [{ viability: 92 }],
        logs: ['counted'],
      }),
    )

    const { d, runs } = build(call)
    const out = await invokeExtension(args, d)
    expect(out.output).toEqual({ viability: 92 })
    expect(d.executePython).not.toHaveBeenCalled()

    const [sent, asked, limits2] = call.mock.calls[0]
    expect(sent).toMatchObject({
      url: 'https://tools.example.org/sheetbase',
      secret,
      allowPrivate: false,
    })
    expect(asked).toMatchObject({
      plugin: 'counting',
      workspaceId: 'w1',
      kind: 'operation',
      entry: 'counting:viability',
      input: { live: 92, dead: 8 },
    })
    expect(limits2.timeoutMs).toBe(30_000)
    expect(runs).toMatchObject([
      { ok: true, entry: 'counting:viability', output: ['counted'] },
    ])
  })

  it('uses the administrator’s own time limit when they set one', async () => {
    const call = vi.fn<NonNullable<ExtensionRuntimeDeps['callRemote']>>(
      async () => ({
        rows: [{ viability: 1 }],
        logs: [],
      }),
    )

    await invokeExtension(
      args,
      build(call, { limitOverrides: { timeoutSeconds: 120 } }).d,
    )
    expect(call.mock.calls[0][2].timeoutMs).toBe(120_000)
  })

  it('turns an address that fails into a plain error, and records it', async () => {
    const call = vi.fn<NonNullable<ExtensionRuntimeDeps['callRemote']>>(
      async () => {
        throw new RemoteCallError(
          'remote_unavailable',
          'This plugin’s address couldn’t be reached.',
        )
      },
    )

    const { d, runs } = build(call)

    await expect(invokeExtension(args, d)).rejects.toMatchObject({
      name: 'ExtensionRunError',
      code: 'remote_unavailable',
    })
    expect(runs).toMatchObject([{ ok: false }])
  })

  it('shows the plugin’s own refusal as a refusal', async () => {
    const call = vi.fn<NonNullable<ExtensionRuntimeDeps['callRemote']>>(
      async () => {
        throw new RemoteCallError(
          'remote_refused',
          'Dead cells must be a number.',
        )
      },
    )

    await expect(invokeExtension(args, build(call).d)).rejects.toMatchObject({
      code: 'plugin_refused',
      message: 'Dead cells must be a number.',
    })
  })

  it('does not run without a signing key', async () => {
    const call = vi.fn<NonNullable<ExtensionRuntimeDeps['callRemote']>>()

    await expect(
      invokeExtension(args, build(call, { remoteSecret: null }).d),
    ).rejects.toBeInstanceOf(ExtensionRunError)
    expect(call).not.toHaveBeenCalled()
  })

  it('refuses an answer that breaks the declared outputs', async () => {
    const call = vi.fn<NonNullable<ExtensionRuntimeDeps['callRemote']>>(
      async () => ({
        rows: [{ viability: 'lots' }],
        logs: [],
      }),
    )

    await expect(invokeExtension(args, build(call).d)).rejects.toBeInstanceOf(
      ExtensionRunError,
    )
  })
})
