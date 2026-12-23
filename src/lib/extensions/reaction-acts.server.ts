import { createHash } from 'node:crypto'

import type { z } from 'zod'

import { VALID_SCOPES } from '../api-credential-scopes'
import type { Scope } from '../api-credential-scopes'
import type { DataClient } from '../data-client'
import { LAB_RPCS } from '../lab-api-surface'
import { LAB_ACT_TOOL_NAME, runGuardedLabAct } from '../mcp/lab'
import { checkAppAction } from './app-actions'
import { extensionAuditIdentity } from './contract'
import { parseExtensionManifest } from './manifest'
import type { ExtensionRuntimeDeps } from './runtime.server'

// What a plugin's reaction (an event hook, or a hook after a save) can do to
// the lab, and the rules it does it under:
//
//   * It acts for the person whose change set it off, never for anyone else
//     and never with more than that person may do. With nobody to act for (a
//     change made by a service or a pipeline with no person behind it) the
//     reaction does nothing and says so.
//   * A change goes through the agent permissions, exactly as a change an
//     agent asks for does: Auto runs now, Ask waits in the person's Inbox for
//     them to approve, Never is refused. A plugin never decides for itself.
//   * It can use only the actions its manifest asked permission for.
//   * Every try is keyed by (plugin, event, hook, act), so a retry or a second
//     pass over the same event finds the first request and never makes a second
//     change.
//   * What it changes carries the plugin's client id, which plugins ignore, so
//     a reaction cannot set itself off again; and each plugin is held to
//     MAX_ACTS_PER_HOUR a person, a stop for anything that still loops.
//   * Every try is written to the audit trail as done through the plugin.

export const MAX_ACTS_PER_HOUR = 100

const STORE_ACTIONS = new Set([
  'set_plugin_store_value',
  'delete_plugin_store_value',
])

export interface ReactionAct {
  key: string
  action: string
  arguments: Record<string, z.core.util.JSONType>
}

export interface ReactionActContext {
  workspaceId: string
  actorUserId: string | null
  eventId: string | null
  hook: { extensionKey: string; id: string }
  point: 'event-hooks' | 'record-hooks'
}

export type ReactionActOutcome =
  | { status: 'done'; message: string; requestId?: string }
  | { status: 'waiting'; message: string; requestId: string }
  | { status: 'already-done'; message: string; requestId?: string }
  | { status: 'refused'; message: string; requestId?: string }

export interface ReactionActDeps {
  runtime: Pick<ExtensionRuntimeDeps, 'audit'>
  install: (
    workspaceId: string,
    extensionKey: string,
  ) => Promise<{
    id: string
    key: string
    status: string
    manifest: unknown
    disabledPoints: string[]
  } | null>
  client: (workspaceId: string, actorUserId: string) => Promise<DataClient>
  now: () => number
}

export async function defaultReactionActDeps(): Promise<ReactionActDeps> {
  const { defaultDeps } = await import('./runtime.server')

  return {
    runtime: defaultDeps(),
    install: async (workspaceId, extensionKey) => {
      const [{ db }, { extensions }, { and, eq }] = await Promise.all([
        import('#/db/client.server'),
        import('#/db/schema'),
        import('drizzle-orm'),
      ])

      const rows = await db
        .select()
        .from(extensions)
        .where(
          and(
            eq(extensions.workspaceId, workspaceId),
            eq(extensions.key, extensionKey),
          ),
        )

      const row = rows.at(0)

      return row
        ? {
            id: row.id,
            key: row.key,
            status: row.status,
            manifest: row.manifest,
            disabledPoints: row.disabledPoints,
          }
        : null
    },
    client: async (workspaceId, actorUserId) => {
      const [
        { env },
        { mintPostgrestToken },
        { createServerDataClient },
        hooks,
      ] = await Promise.all([
        import('#/env.server'),
        import('#/lib/postgrest-token'),
        import('../connectors/enterprise/execution.server'),
        import('./record-hooks.server'),
      ])

      const token = await mintPostgrestToken(env.PGRST_JWT_SECRET, {
        userId: actorUserId,
        workspaceId,
        sessionId: 'plugin-hook',
        clientId: hooks.PLUGIN_CLIENT_ID,
        ttlSeconds: 60,
      })

      return createServerDataClient(token)
    },
    now: () => Date.now(),
  }
}

const scopeNames = new Set<string>(VALID_SCOPES)

const isScope = (value: string): value is Scope => scopeNames.has(value)

// The same key on every try of the same act, short enough for the request table.
export function reactionActKey(
  context: Pick<ReactionActContext, 'hook' | 'eventId'>,
  act: Pick<ReactionAct, 'key'>,
): string {
  const whole = `plugin:${context.hook.extensionKey}:${context.eventId ?? 'none'}:${context.hook.id}:${act.key}`

  if (whole.length <= 128) return whole

  return `plugin-${createHash('sha256').update(whole).digest('hex')}`
}

// A reaction always acts in the workspace it runs in, so it need not (and
// cannot) name another: p_workspace_id is filled in, and a different one is
// refused.
function inThisWorkspace(
  workspaceId: string,
  act: ReactionAct,
): ReactionAct | null {
  const named = Object.hasOwn(act.arguments, 'p_workspace_id')
    ? act.arguments.p_workspace_id
    : workspaceId

  if (named !== workspaceId) return null

  const takesIt = Object.hasOwn(LAB_RPCS, act.action)
    ? LAB_RPCS[act.action].params.some(([name]) => name === 'p_workspace_id')
    : false

  if (!takesIt) return act

  return {
    ...act,
    arguments: { ...act.arguments, p_workspace_id: workspaceId },
  }
}

export async function performReactionAct(
  context: ReactionActContext,
  asked: ReactionAct,
  deps?: ReactionActDeps,
): Promise<ReactionActOutcome> {
  const act = inThisWorkspace(context.workspaceId, asked)

  if (!act)
    return {
      status: 'refused',
      message: 'A reaction can act only in the workspace it runs in.',
    }

  const used = deps ?? (await defaultReactionActDeps())
  const { extensionKey } = context.hook

  if (!context.actorUserId)
    return {
      status: 'refused',
      message:
        'There is no person to act for: the change that set this off was not made by one.',
    }

  if (!context.eventId)
    return {
      status: 'refused',
      message: 'A reaction can act only on a change that was written down.',
    }
  const actorUserId = context.actorUserId

  const install = await used.install(context.workspaceId, extensionKey)

  if (
    !install ||
    install.status !== 'enabled' ||
    install.disabledPoints.includes(context.point)
  )
    return {
      status: 'refused',
      message: 'The plugin, or this part of it, is switched off.',
    }

  let manifest

  try {
    manifest = parseExtensionManifest(install.manifest)
  } catch {
    return { status: 'refused', message: 'The plugin is damaged.' }
  }

  const granted = manifest.scopes.filter(isScope)
  const checked = checkAppAction(act.action, act.arguments)

  const record = async (
    outcome: ReactionActOutcome,
    writes: boolean,
    error?: string,
  ): Promise<ReactionActOutcome> => {
    const payload = {
      change: 'used-app',
      extensionKey,
      point: context.point,
      tool: `${LAB_ACT_TOOL_NAME}:${act.action}`,
      writes,
      ok: outcome.status !== 'refused',
      outcome: outcome.status,
      request:
        outcome.status === 'refused' ? null : (outcome.requestId ?? null),
      error: error?.slice(0, 300) ?? null,
      reaction: { hook: context.hook.id, event: context.eventId, act: act.key },
      ...extensionAuditIdentity({
        extensionId: install.id,
        extensionKey,
        manifest,
      }),
    }

    await used.runtime
      .audit({
        workspaceId: context.workspaceId,
        actorUserId,
        extensionId: install.id,
        payload,
      })
      .catch(() => undefined)

    return outcome
  }

  if (!checked.ok)
    return record(
      { status: 'refused', message: checked.message },
      false,
      checked.message,
    )

  if (!granted.includes(checked.rpc.scope)) {
    const message = `This plugin did not ask for ${checked.rpc.scope}, which ${checked.action} needs. Add it to permissions in plugin.json.`

    return record({ status: 'refused', message }, checked.writes, message)
  }

  // A plugin's store is its own: it can never reach another plugin's.
  if (
    STORE_ACTIONS.has(checked.action) &&
    checked.args.p_plugin !== extensionKey
  ) {
    const message = 'A plugin can change only its own store.'

    return record({ status: 'refused', message }, true, message)
  }

  const client = await used.client(context.workspaceId, actorUserId)

  if (checked.writes && (await overBudget(client, extensionKey, used.now())))
    return record(
      {
        status: 'refused',
        message: `This plugin has already asked for ${MAX_ACTS_PER_HOUR} changes in the last hour, so this one was held back.`,
      },
      true,
      'over the hourly limit',
    )

  try {
    const outcome = await runGuardedLabAct(
      { action: act.action, arguments: act.arguments },
      {
        workspaceId: context.workspaceId,
        credentialId: `plugin:${extensionKey}`,
        scopes: granted,
        client,
        idempotencyKey: reactionActKey(context, act),
        provenance: {
          agentId: `plugin:${extensionKey}`,
          tool: LAB_ACT_TOOL_NAME,
          plugin: extensionKey,
          hook: context.hook.id,
          event: context.eventId,
          act: act.key,
        },
      },
    )

    if (outcome.ok === 'waiting')
      return record(
        {
          status: 'waiting',
          message: 'Waiting for the person to approve it in their Inbox.',
          requestId: outcome.request.id,
        },
        checked.writes,
      )

    if (outcome.ok === false)
      return record(
        {
          status: 'refused',
          message: outcome.message,
          requestId: outcome.request?.id,
        },
        checked.writes,
        outcome.message,
      )

    if (outcome.alreadyDone)
      return record(
        {
          status: 'already-done',
          message: 'This was already asked for on an earlier try.',
          requestId: outcome.request?.id,
        },
        checked.writes,
      )

    return record(
      { status: 'done', message: 'Done.', requestId: outcome.request?.id },
      checked.writes,
    )
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'The action could not be done.'

    // The same act came back asking for something different (its arguments
    // changed between tries). The first request stands; never make a second.
    if (/idempotency key was used for a different request/.test(message))
      return record(
        {
          status: 'already-done',
          message:
            'An earlier try of this reaction already asked for this, with different details. That first request stands.',
        },
        checked.writes,
      )

    await record({ status: 'refused', message }, checked.writes, message)

    throw error
  }
}

async function overBudget(
  client: DataClient,
  extensionKey: string,
  now: number,
): Promise<boolean> {
  const since = new Date(now - 3_600_000).toISOString()

  const recent = await client
    .list<{ id: string }>(
      'agent_action_requests',
      `?select=id&provenance->>plugin=eq.${encodeURIComponent(extensionKey)}&created_at=gte.${encodeURIComponent(since)}&limit=${MAX_ACTS_PER_HOUR}`,
    )
    .catch(() => [])

  return recent.length >= MAX_ACTS_PER_HOUR
}

export interface ReactionStoreWrite {
  key: string
  value?: z.core.util.JSONType
  remove?: true
}

// A reaction keeps its own data in its own store. That is the plugin's own
// space and it needs no one's confirmation (it never changes lab records), but
// it is limited in size, kept to the plugin's own keys, written as the person
// the reaction acts for, and audited like any other try.
export async function performReactionStoreWrite(
  context: ReactionActContext,
  entry: ReactionStoreWrite,
  deps?: ReactionActDeps,
): Promise<ReactionActOutcome> {
  const used = deps ?? (await defaultReactionActDeps())
  const { extensionKey } = context.hook

  if (!context.actorUserId)
    return {
      status: 'refused',
      message:
        'There is no person to act for: the change that set this off was not made by one.',
    }
  const actorUserId = context.actorUserId

  const install = await used.install(context.workspaceId, extensionKey)

  if (
    !install ||
    install.status !== 'enabled' ||
    install.disabledPoints.includes(context.point)
  )
    return {
      status: 'refused',
      message: 'The plugin, or this part of it, is switched off.',
    }

  const client = await used.client(context.workspaceId, actorUserId)

  let outcome: ReactionActOutcome
  let error: string | undefined

  try {
    if (entry.remove)
      await client.rpc('delete_plugin_store_value', {
        p_plugin: extensionKey,
        p_key: entry.key,
      })
    else
      await client.rpc('set_plugin_store_value', {
        p_plugin: extensionKey,
        p_key: entry.key,
        p_value: entry.value ?? null,
      })
    outcome = { status: 'done', message: 'Done.' }
  } catch (caught) {
    error = caught instanceof Error ? caught.message : 'It could not be kept.'
    outcome = { status: 'refused', message: error }
  }

  let manifest

  try {
    manifest = parseExtensionManifest(install.manifest)
  } catch {
    return outcome
  }

  const payload = {
    change: 'used-app',
    extensionKey,
    point: context.point,
    tool: entry.remove ? 'sheetbase.store.delete' : 'sheetbase.store.set',
    writes: true,
    ok: outcome.status === 'done',
    error: error?.slice(0, 300) ?? null,
    reaction: {
      hook: context.hook.id,
      event: context.eventId,
      store: entry.key,
    },
    ...extensionAuditIdentity({
      extensionId: install.id,
      extensionKey,
      manifest,
    }),
  }

  await used.runtime
    .audit({
      workspaceId: context.workspaceId,
      actorUserId,
      extensionId: install.id,
      payload,
    })
    .catch(() => undefined)

  return outcome
}
