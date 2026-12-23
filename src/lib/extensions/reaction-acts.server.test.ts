// @vitest-environment node

import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { createDataClient } from '../data-client'
import { parseExtensionManifest } from './manifest'
import {
  MAX_ACTS_PER_HOUR,
  performReactionAct,
  performReactionStoreWrite,
  reactionActKey,
} from './reaction-acts.server'
import type {
  ReactionAct,
  ReactionActContext,
  ReactionActDeps,
} from './reaction-acts.server'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'
  process.env.FORMULA_DATABASE_URL =
    'postgresql://test:test@localhost:5432/test'
  process.env.BETTER_AUTH_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-at-least-thirty-two-chars'
})

const manifest = (scopes: string[]) => ({
  id: 'sheetbase.bench',
  name: 'Bench',
  version: '1.0.0',
  source: 'package:sheetbase.bench',
  capabilities: [],
  scopes,
  contributions: {},
})

const rpcBody = z.record(z.string(), z.json())
const SOURCE = '22222222-2222-4222-8222-222222222222'

interface Setup {
  level: 'auto' | 'ask' | 'never'
  existing?: { status: string; level: string }
  recent?: number
}

function setup(scopes: string[], options: Setup = { level: 'auto' }) {
  const rpcs: Array<{ name: string; args: z.infer<typeof rpcBody> }> = []
  const audit = vi.fn(async () => undefined)
  const seenKeys = new Set<string>()

  const client = createDataClient(async (input, init) => {
    const request = new Request(
      new URL(input instanceof Request ? input.url : input, 'http://localhost'),
      init,
    )

    const url = new URL(request.url)

    if (
      request.method === 'GET' &&
      url.pathname === '/api/db/agent_action_requests'
    )
      return Response.json(
        Array.from({ length: options.recent ?? 0 }, (_, i) => ({
          id: `r${i}`,
        })),
      )

    if (request.method === 'POST' && url.pathname.startsWith('/api/db/rpc/')) {
      const name = url.pathname.slice('/api/db/rpc/'.length)
      const args = rpcBody.parse(await request.json())

      rpcs.push({ name, args })

      if (name === 'request_agent_action') {
        const key = JSON.stringify(args.p_idempotency_key)
        const retry = seenKeys.has(key) || options.existing
        seenKeys.add(key)

        if (retry && options.existing)
          return Response.json({ id: 'req-1', ...options.existing })

        return Response.json({
          id: 'req-1',
          level: options.level,
          status:
            options.level === 'never'
              ? 'refused'
              : options.level === 'ask'
                ? 'pending'
                : 'approved',
        })
      }

      return Response.json({ id: 'link-1' })
    }

    throw new Error(`Unexpected request: ${request.method} ${url.pathname}`)
  })

  const deps: ReactionActDeps = {
    runtime: { audit },
    install: async () => ({
      id: '11111111-1111-4111-8111-111111111111',
      key: 'bench',
      status: 'enabled',
      manifest: parseExtensionManifest(manifest(scopes)),
      disabledPoints: [],
    }),
    client: async () => client,
    now: () => Date.parse('2026-12-23T12:00:00Z'),
  }

  return { deps, rpcs, audit }
}

const context = (
  more: Partial<ReactionActContext> = {},
): ReactionActContext => ({
  workspaceId: 'w',
  actorUserId: 'person-1',
  eventId: 'event-1',
  hook: { extensionKey: 'bench', id: 'on-release' },
  point: 'event-hooks',
  ...more,
})

const link: ReactionAct = {
  key: 'link-it',
  action: 'create_record_link',
  arguments: {
    p_source_record_id: SOURCE,
    p_target_kind: 'sample',
    p_target_identifier: 'S-1',
    p_link_type: 'derived',
  },
}

const ran = (rpcs: Array<{ name: string }>) =>
  rpcs.filter((rpc) => rpc.name === 'create_record_link').length

describe('a reaction that acts', () => {
  it('runs an action the agent permissions allow, as the person, and writes it to the audit trail', async () => {
    const { deps, rpcs, audit } = setup(['projects:write'])
    const out = await performReactionAct(context(), link, deps)

    expect(out.status).toBe('done')
    expect(ran(rpcs)).toBe(1)

    const asked = rpcs.find((rpc) => rpc.name === 'request_agent_action')

    expect(asked?.args.p_idempotency_key).toBe(reactionActKey(context(), link))
    expect(asked?.args.p_provenance).toMatchObject({
      plugin: 'bench',
      hook: 'on-release',
      event: 'event-1',
    })
    expect(rpcs.some((rpc) => rpc.name === 'finish_agent_action')).toBe(true)
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'person-1',
        payload: expect.objectContaining({
          change: 'used-app',
          extension_key: 'bench',
          tool: 'sheetbase.lab.act:create_record_link',
          outcome: 'done',
          reaction: { hook: 'on-release', event: 'event-1', act: 'link-it' },
        }),
      }),
    )
  })

  it('waits for the person when the setting is Ask, and runs nothing', async () => {
    const { deps, rpcs, audit } = setup(['projects:write'], { level: 'ask' })
    const out = await performReactionAct(context(), link, deps)

    expect(out).toMatchObject({ status: 'waiting', requestId: 'req-1' })
    expect(ran(rpcs)).toBe(0)
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          outcome: 'waiting',
          request: 'req-1',
        }),
      }),
    )
  })

  it('is refused when the setting is Never', async () => {
    const { deps, rpcs } = setup(['projects:write'], { level: 'never' })
    const out = await performReactionAct(context(), link, deps)

    expect(out.status).toBe('refused')
    expect(ran(rpcs)).toBe(0)
  })

  it('never makes the change twice when it is tried again', async () => {
    for (const status of ['succeeded', 'failed', 'rejected']) {
      const { deps, rpcs } = setup(['projects:write'], {
        level: 'auto',
        existing: { status, level: 'auto' },
      })

      const out = await performReactionAct(context(), link, deps)

      expect(ran(rpcs), status).toBe(0)
      expect(out.status, status).toBe(
        status === 'rejected' ? 'refused' : 'already-done',
      )
    }

    // A request a person approved from their Inbox is run from there, not here.
    const approved = setup(['projects:write'], {
      level: 'ask',
      existing: { status: 'approved', level: 'ask' },
    })

    await performReactionAct(context(), link, approved.deps)
    expect(ran(approved.rpcs)).toBe(0)
  })

  it('uses a different key for a different event, hook or act', () => {
    const base = reactionActKey(context(), link)

    expect(reactionActKey(context({ eventId: 'event-2' }), link)).not.toBe(base)
    expect(
      reactionActKey(
        context({ hook: { extensionKey: 'bench', id: 'other' } }),
        link,
      ),
    ).not.toBe(base)
    expect(reactionActKey(context(), { key: 'second' })).not.toBe(base)
    expect(
      reactionActKey(context({ eventId: 'e'.repeat(300) }), link).length,
    ).toBeLessThanOrEqual(128)
  })

  it('does nothing when there is no person to act for', async () => {
    const { deps, rpcs } = setup(['projects:write'])

    const out = await performReactionAct(
      context({ actorUserId: null }),
      link,
      deps,
    )

    expect(out.status).toBe('refused')
    expect(rpcs).toHaveLength(0)
  })

  it('cannot use an action its permissions do not cover', async () => {
    const { deps, rpcs } = setup(['projects:read'])
    const out = await performReactionAct(context(), link, deps)

    expect(out).toMatchObject({ status: 'refused' })
    expect(out.message).toMatch(/projects:write/)
    expect(rpcs).toHaveLength(0)
  })

  it('cannot use an action that does not exist, or has bad arguments', async () => {
    const { deps, rpcs } = setup(['projects:write'])

    expect(
      (
        await performReactionAct(
          context(),
          { ...link, action: 'drop_everything' },
          deps,
        )
      ).status,
    ).toBe('refused')
    expect(
      (await performReactionAct(context(), { ...link, arguments: {} }, deps))
        .status,
    ).toBe('refused')
    expect(rpcs).toHaveLength(0)
  })

  it('cannot touch another plugin’s store', async () => {
    const { deps, rpcs } = setup(['lab:write'])

    const theirs: ReactionAct = {
      key: 'poke',
      action: 'set_plugin_store_value',
      arguments: { p_plugin: 'someone-else', p_key: 'k', p_value: { n: 1 } },
    }

    expect(await performReactionAct(context(), theirs, deps)).toMatchObject({
      status: 'refused',
      message: 'A plugin can change only its own store.',
    })
    expect(rpcs).toHaveLength(0)
  })

  it('stops when a plugin has already asked for too many changes this hour', async () => {
    const { deps, rpcs } = setup(['projects:write'], {
      level: 'auto',
      recent: MAX_ACTS_PER_HOUR,
    })

    const out = await performReactionAct(context(), link, deps)

    expect(out.status).toBe('refused')
    expect(out.message).toMatch(/last hour/)
    expect(ran(rpcs)).toBe(0)
  })

  it('is refused once the plugin is switched off', async () => {
    const { deps } = setup(['projects:write'])
    deps.install = async () => null

    expect((await performReactionAct(context(), link, deps)).status).toBe(
      'refused',
    )
  })
})

describe('a reaction that keeps data', () => {
  it('writes only to its own store, as the person, and audits it', async () => {
    const { deps, rpcs, audit } = setup(['projects:read'])

    const out = await performReactionStoreWrite(
      context(),
      { key: 'cursor', value: { at: 5 } },
      deps,
    )

    expect(out.status).toBe('done')
    expect(rpcs).toEqual([
      {
        name: 'set_plugin_store_value',
        args: { p_plugin: 'bench', p_key: 'cursor', p_value: { at: 5 } },
      },
    ])
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ tool: 'sheetbase.store.set' }),
      }),
    )

    await performReactionStoreWrite(
      context(),
      { key: 'cursor', remove: true },
      deps,
    )
    expect(rpcs.at(-1)?.name).toBe('delete_plugin_store_value')
  })
})
