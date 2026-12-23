import { z } from 'zod'

import { createServerDataClient } from '../connectors/enterprise/execution.server'
import type { DataClient } from '../data-client'
import {
  realSessionAuthDeps,
  requestErrorResponse,
  resolvePersonalAuth,
} from '../request-auth'
import type { SessionAuthDeps } from '../request-auth'
import { listExtensions } from './client'
import { validateLimitOverrides } from './runtime-config'
import type { PluginLimitOverrides } from './runtime-config'
import type { SettingsPoint } from './plugin-settings.server'
import {
  databaseStore,
  describeRuntime,
  ensureEnvironment,
  refreshEnvironment,
  runnerEnvironments,
} from './runtime-settings.server'
import type { EnvironmentRunner, RuntimeStore } from './runtime-settings.server'

const bodySchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('set-limits'),
    extensionId: z.string().uuid(),

    limits: z.record(z.string(), z.unknown()),
  }),
  z.strictObject({
    action: z.literal('reinstall-packages'),
    extensionId: z.string().uuid(),
  }),
  z.strictObject({
    action: z.literal('set-remote-private'),
    extensionId: z.string().uuid(),
    allow: z.boolean(),
  }),
  z.strictObject({
    action: z.literal('rotate-remote-secret'),
    extensionId: z.string().uuid(),
  }),
])

export interface PluginRuntimeRouteDeps {
  auth: SessionAuthDeps
  makeClient: (token: string) => DataClient
  store: RuntimeStore
  runner: EnvironmentRunner

  audit: (event: {
    workspaceId: string
    actorUserId: string
    extensionId: string
    payload: {
      change: 'settings_changed'
      extensionKey: string
    } & (
      | { setting: 'limits'; overrides: PluginLimitOverrides }
      | { setting: 'packages' }
      | { setting: 'remote'; allowPrivate: boolean }
      | { setting: 'remote'; rotated: true }
      | {
          setting: 'connection'
          point: SettingsPoint
          itemId: string
          names: string[]
        }
    )
  }) => Promise<void>
}

export async function handlePluginRuntime(
  request: Request,
  deps: PluginRuntimeRouteDeps = defaultRouteDeps(),
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST')
    return requestErrorResponse(405, 'method_not_allowed', 'Use GET or POST.')

  const auth = await resolvePersonalAuth(
    request.headers,
    request.method === 'GET' ? 'admin:read' : 'admin:write',
    deps.auth,
  )

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth
  const client = deps.makeClient(context.token)

  try {
    await client.rpc('require_capability', {
      p_workspace_id: context.workspaceId,
      p_capability: 'extensions.manage',
    })
  } catch {
    return requestErrorResponse(
      403,
      'forbidden',
      'Only an owner or administrator can manage plugins.',
    )
  }

  if (request.method === 'GET') {
    const rows = await deps.store.list(context.workspaceId)

    const settled = await Promise.all(
      rows.map((row) => refreshEnvironment(deps, context.workspaceId, row)),
    )

    return Response.json(
      { runtime: settled.map((s) => describeRuntime(s.row, s.packages)) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  }

  let raw: unknown

  try {
    raw = await request.json()
  } catch {
    return requestErrorResponse(400, 'bad_request', 'Send a JSON body.')
  }

  const parsed = bodySchema.safeParse(raw)

  if (!parsed.success)
    return requestErrorResponse(
      400,
      'bad_request',
      'The request could not be read.',
    )
  const body = parsed.data

  const [row, installs] = await Promise.all([
    deps.store.load(context.workspaceId, body.extensionId),
    listExtensions(client),
  ])

  const install = installs.find((entry) => entry.id === body.extensionId)

  if (!row || !install)
    return requestErrorResponse(
      404,
      'not_found',
      'That plugin is not installed.',
    )

  if (body.action === 'set-limits') {
    const checked = validateLimitOverrides(body.limits)

    if (checked.errors.length > 0)
      return requestErrorResponse(400, 'bad_limits', checked.errors.join('; '))
    await deps.store.saveOverrides(
      context.workspaceId,
      body.extensionId,
      checked.value,
    )
    await deps.audit({
      workspaceId: context.workspaceId,
      actorUserId: context.userId,
      extensionId: body.extensionId,
      payload: {
        change: 'settings_changed',
        extensionKey: install.key,
        setting: 'limits',
        overrides: checked.value,
      },
    })

    return Response.json({
      runtime: describeRuntime({ ...row, limitOverrides: checked.value }),
    })
  }

  if (
    body.action === 'set-remote-private' ||
    body.action === 'rotate-remote-secret'
  ) {
    if (!row.remoteUrl)
      return requestErrorResponse(
        409,
        'not_remote',
        'That plugin runs in the sandbox, not at an address of its own.',
      )

    if (body.action === 'set-remote-private') {
      await deps.store.saveRemote(context.workspaceId, body.extensionId, {
        allowPrivate: body.allow,
      })
      await deps.audit({
        workspaceId: context.workspaceId,
        actorUserId: context.userId,
        extensionId: body.extensionId,
        payload: {
          change: 'settings_changed',
          extensionKey: install.key,
          setting: 'remote',
          allowPrivate: body.allow,
        },
      })

      return Response.json({
        runtime: describeRuntime({ ...row, remoteAllowPrivate: body.allow }),
      })
    }

    const { generateRemoteSecret, sealRemoteSecret } =
      await import('./remote-runtime.server')

    const secret = generateRemoteSecret()

    await deps.store.saveRemote(context.workspaceId, body.extensionId, {
      secret: sealRemoteSecret(secret),
    })
    await deps.audit({
      workspaceId: context.workspaceId,
      actorUserId: context.userId,
      extensionId: body.extensionId,
      payload: {
        change: 'settings_changed',
        extensionKey: install.key,
        setting: 'remote',
        rotated: true,
      },
    })

    // The key is shown once, here; only the sealed copy is kept.
    return Response.json({
      runtime: describeRuntime(row),
      remoteSecret: secret,
    })
  }

  const asked = await ensureEnvironment(
    deps,
    context.workspaceId,

    {
      ...row,
      environmentState:
        row.environmentState === 'failed' ? 'none' : row.environmentState,
    },
  )

  await deps.audit({
    workspaceId: context.workspaceId,
    actorUserId: context.userId,
    extensionId: body.extensionId,
    payload: {
      change: 'settings_changed',
      extensionKey: install.key,
      setting: 'packages',
    },
  })

  return Response.json({ runtime: describeRuntime(asked) })
}

export async function auditSettingsChange(
  event: Parameters<PluginRuntimeRouteDeps['audit']>[0],
): Promise<void> {
  const [{ db }, { sql }] = await Promise.all([
    import('#/db/client.server'),
    import('drizzle-orm'),
  ])

  await db.execute(
    sql`SELECT internal.emit_change_event_as_actor(
      ${event.actorUserId}, ${event.workspaceId}::uuid, 'extension', ${event.extensionId}::uuid,
      'update', NULL, NULL, ${JSON.stringify(event.payload)}::jsonb)`,
  )
}

function defaultRouteDeps(): PluginRuntimeRouteDeps {
  return {
    auth: realSessionAuthDeps,
    makeClient: createServerDataClient,
    store: databaseStore(),
    runner: runnerEnvironments,
    audit: auditSettingsChange,
  }
}
