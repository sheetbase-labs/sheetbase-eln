import { z } from 'zod'
import { and, eq, inArray, lt, sql } from 'drizzle-orm'

import type { DataClient } from '../data-client'
import { readBearerToken } from '../external-token'
import { requestErrorResponse, resolvePersonalAuth } from '../request-auth'
import { liveLinkRefused } from './dev-link-availability.server'
import { disableExtension, enableExtension, listExtensions } from './client'
import type { ExtensionWire } from './client'
import {
  describePlugin,
  installPluginPackage,
  defaultDeps as defaultInstallDeps,
} from './install.server'
import type { PluginInstallDeps } from './install.server'
import {
  PluginPackageError,
  PLUGIN_MAX_ARCHIVE_BYTES,
  readPluginPackage,
} from './package'
import type { PluginPackage } from './package'
import { listPluginRunLogs } from './run-logs-client'

/** The longest a live link may stay on, and the default when an admin does not say. */
export const DEV_LINK_MAX_HOURS = 24 * 30
export const DEV_LINK_DEFAULT_HOURS = 24

export interface DevLinkState {
  enabled: boolean
  expiresAt: string | null
  enabledAt: string | null
}

export interface DevLinkStore {
  get: (workspaceId: string) => Promise<DevLinkState>

  set: (input: {
    workspaceId: string
    userId: string
    hours: number
  }) => Promise<DevLinkState>

  /** Switch the link off and return the ids of the live-linked plugins it had. */
  clear: (workspaceId: string) => Promise<string[]>

  isDevLinked: (extensionId: string) => Promise<boolean>
  markDevLinked: (extensionId: string) => Promise<void>
  devLinked: (workspaceId: string) => Promise<string[]>
}

export interface DevLinkDeps {
  install: PluginInstallDeps
  store: DevLinkStore
  now?: () => Date
  /** Where the live link is not offered: an install that signs every visitor in. */
  refused?: (request: Request) => boolean | Promise<boolean>
  /** Switches off what a link that ran out brought in; run whenever the link is read. */
  sweep?: () => Promise<number>
}

const UNAVAILABLE_MESSAGE =
  'The live link is not available here: this install signs every visitor in, so anyone could switch it on and run code. On your own machine, set SHEETBASE_LIVE_LINK_THIS_MACHINE=true in .env.local and restart the dev server (docs/development/plugin-dev-loop.md).'

async function defaultRefused(request: Request): Promise<boolean> {
  const [{ env }, { isDevAuthFreeEnabled }] = await Promise.all([
    import('#/env.server'),
    import('../dev-auth'),
  ])

  return liveLinkRefused(request, {
    signsEveryoneIn: isDevAuthFreeEnabled(),
    thisMachine: env.SHEETBASE_LIVE_LINK_THIS_MACHINE,
    appUrl: env.BETTER_AUTH_URL,
  })
}

const unavailable = async (deps: DevLinkDeps, request: Request) =>
  (await deps.refused?.(request)) === true

const off: DevLinkState = { enabled: false, expiresAt: null, enabledAt: null }

export function databaseDevLinkStore(): DevLinkStore {
  const tables = async () => {
    const [{ db }, schema] = await Promise.all([
      import('#/db/client.server'),
      import('#/db/schema'),
    ])

    return { db, ...schema }
  }

  const state = (row?: { expiresAt: Date; enabledAt: Date }): DevLinkState =>
    row && row.expiresAt.getTime() > Date.now()
      ? {
          enabled: true,
          expiresAt: row.expiresAt.toISOString(),
          enabledAt: row.enabledAt.toISOString(),
        }
      : off

  return {
    async get(workspaceId) {
      const { db, pluginDevLinks } = await tables()

      const [row] = await db
        .select()
        .from(pluginDevLinks)
        .where(eq(pluginDevLinks.workspaceId, workspaceId))

      return state(row)
    },

    async set({ workspaceId, userId, hours }) {
      const { db, pluginDevLinks } = await tables()
      const now = new Date()
      const expiresAt = new Date(now.getTime() + hours * 3_600_000)

      const [row] = await db
        .insert(pluginDevLinks)
        .values({
          workspaceId,
          enabledByUserId: userId,
          enabledAt: now,
          expiresAt,
        })
        .onConflictDoUpdate({
          target: pluginDevLinks.workspaceId,
          set: { enabledByUserId: userId, enabledAt: now, expiresAt },
        })
        .returning()

      return state(row)
    },

    async clear(workspaceId) {
      const { db, pluginDevLinks } = await tables()

      await db
        .delete(pluginDevLinks)
        .where(eq(pluginDevLinks.workspaceId, workspaceId))

      return this.devLinked(workspaceId)
    },

    async isDevLinked(extensionId) {
      const { db, extensionPackages } = await tables()

      const [row] = await db
        .select({ devLinked: extensionPackages.devLinked })
        .from(extensionPackages)
        .where(eq(extensionPackages.extensionId, extensionId))

      return row.devLinked
    },

    async markDevLinked(extensionId) {
      const { db, extensionPackages } = await tables()

      await db
        .update(extensionPackages)
        .set({ devLinked: true })
        .where(eq(extensionPackages.extensionId, extensionId))
    },

    async devLinked(workspaceId) {
      const { db, extensionPackages } = await tables()

      const rows = await db
        .select({ id: extensionPackages.extensionId })
        .from(extensionPackages)
        .where(
          and(
            eq(extensionPackages.workspaceId, workspaceId),
            eq(extensionPackages.devLinked, true),
          ),
        )

      return rows.map((row) => row.id)
    },
  }
}

export function defaultDevLinkDeps(): DevLinkDeps {
  return {
    install: defaultInstallDeps(),
    store: databaseDevLinkStore(),
    refused: defaultRefused,
    sweep: sweepDevLinks,
  }
}

/**
 * Switch off every live-linked plugin whose workspace no longer has a live
 * link, and forget expired links. Runs every minute and whenever the link is
 * read, so a link that ran out stops running code within about a minute.
 */
export async function sweepDevLinks(): Promise<number> {
  const [{ db }, { pluginDevLinks, extensionPackages, extensions }] =
    await Promise.all([import('#/db/client.server'), import('#/db/schema')])

  await db
    .delete(pluginDevLinks)
    .where(lt(pluginDevLinks.expiresAt, new Date()))

  const stale = await db
    .select({ id: extensionPackages.extensionId })
    .from(extensionPackages)
    .innerJoin(extensions, eq(extensions.id, extensionPackages.extensionId))
    .where(
      and(
        eq(extensionPackages.devLinked, true),
        eq(extensions.status, 'enabled'),
        sql`NOT EXISTS (SELECT 1 FROM ${pluginDevLinks} WHERE ${pluginDevLinks.workspaceId} = ${extensionPackages.workspaceId} AND ${pluginDevLinks.expiresAt} > now())`,
      ),
    )

  if (stale.length === 0) return 0

  await db
    .update(extensions)
    .set({ status: 'disabled' })
    .where(
      inArray(
        extensions.id,
        stale.map((row) => row.id),
      ),
    )

  return stale.length
}

const noLink = () =>
  requestErrorResponse(
    403,
    'dev_link_off',
    'The live link is off for this workspace. An owner or administrator switches it on in Settings › Workspace › Plugins; use a test workspace.',
  )

async function managerClient(
  deps: DevLinkDeps,
  context: { userId: string; workspaceId: string; sessionId: string },
): Promise<DataClient | Response> {
  const token = await deps.install.auth.mintToken({
    userId: context.userId,
    workspaceId: context.workspaceId,
    sessionId: context.sessionId,
  })

  const client = deps.install.makeClient(token)

  try {
    await client.rpc('require_capability', {
      p_workspace_id: context.workspaceId,
      p_capability: 'extensions.manage',
    })
  } catch {
    return requestErrorResponse(
      403,
      'forbidden',
      'The person who owns this token cannot manage plugins in this workspace.',
    )
  }

  return client
}

/** What a developer's tool needs: a token with `plugins:dev`, never a browser session. */
async function devAuth(request: Request, deps: DevLinkDeps) {
  if (!readBearerToken(request.headers))
    return {
      response: requestErrorResponse(
        401,
        'token_required',
        'The live link takes a personal token with the plugins:dev scope, not a signed-in browser.',
      ),
    }

  const auth = await resolvePersonalAuth(
    request.headers,
    'plugins:dev',
    deps.install.auth,
  )

  if (!auth.ok)
    return {
      response: requestErrorResponse(auth.status, auth.code, auth.message),
    }

  return { context: auth.context }
}

/**
 * POST /api/plugins/dev: install or update a plugin and switch it on, so a
 * developer sees every save. Refused unless an administrator switched the live
 * link on for this workspace, and refused for a plugin that was installed the
 * normal way (that one is the administrator's, reviewed and approved).
 */
export async function handlePluginDevInstall(
  request: Request,
  deps: DevLinkDeps = defaultDevLinkDeps(),
): Promise<Response> {
  if (request.method !== 'POST')
    return requestErrorResponse(405, 'method_not_allowed', 'Use POST.')

  if (await unavailable(deps, request))
    return requestErrorResponse(
      403,
      'dev_link_unavailable',
      UNAVAILABLE_MESSAGE,
    )

  const authed = await devAuth(request, deps)

  if (authed.response) return authed.response
  const { context } = authed

  const link = await deps.store.get(context.workspaceId)

  if (!link.enabled) return noLink()

  const client = await managerClient(deps, context)

  if (client instanceof Response) return client

  const declared = Number(request.headers.get('content-length') ?? 0)

  if (declared > PLUGIN_MAX_ARCHIVE_BYTES)
    return requestErrorResponse(
      413,
      'too_large',
      'That file is too large to be a plugin.',
    )
  const bytes = new Uint8Array(await request.arrayBuffer())
  let pkg: PluginPackage

  try {
    pkg = await readPluginPackage(bytes)
  } catch (error) {
    if (error instanceof PluginPackageError)
      return Response.json(
        {
          error: {
            code: 'invalid_package',
            message: error.message,
            problems: error.errors,
          },
        },
        { status: 400 },
      )
    throw error
  }

  const installs = await listExtensions(client)

  const existing = installs.find(
    (install) => install.manifest.id === pkg.manifest.id,
  )

  if (existing && !(await deps.store.isDevLinked(existing.id)))
    return requestErrorResponse(
      409,
      'reviewed_install',
      `“${existing.name}” was installed by an administrator through the normal review, so the live link will not replace it. Remove it in Settings › Workspace › Plugins, or give your development copy another id in plugin.json.`,
    )

  const summary = describePlugin(pkg, existing)
  let installed: ExtensionWire
  let remoteSecret: string | null = null

  try {
    installed = await installPluginPackage(deps.install, client, context, pkg, {
      existing,
      taken: new Set(installs.map((install) => install.key)),
      onRemoteSecret: (secret) => {
        remoteSecret = secret
      },
    })
    await deps.store.markDevLinked(installed.id)
    installed = await enableExtension(client, {
      workspaceId: context.workspaceId,
      extensionId: installed.id,
    })
  } catch (error) {
    return requestErrorResponse(
      409,
      'install_refused',
      error instanceof Error
        ? error.message
        : 'The plugin could not be installed.',
    )
  }

  return Response.json({
    plugin: summary,
    extension: installed,
    link: { expiresAt: link.expiresAt },
    remoteSecret,
  })
}

/**
 * GET /api/plugins/dev?key=<key>&since=<iso time>: the live link's state and
 * what the linked plugin's recent calls said (errors and printed lines), so
 * the developer's terminal can show them.
 */
export async function handlePluginDevStatus(
  request: Request,
  deps: DevLinkDeps = defaultDevLinkDeps(),
): Promise<Response> {
  if (request.method !== 'GET')
    return requestErrorResponse(405, 'method_not_allowed', 'Use GET.')

  const authed = await devAuth(request, deps)

  if (authed.response) return authed.response
  const { context } = authed

  const link = await deps.store.get(context.workspaceId)

  if (!link.enabled) return noLink()

  const client = await managerClient(deps, context)

  if (client instanceof Response) return client
  const url = new URL(request.url)
  const key = url.searchParams.get('key')
  const since = Date.parse(url.searchParams.get('since') ?? '')

  if (!key)
    return Response.json({ link: { expiresAt: link.expiresAt }, logs: [] })

  const installs = await listExtensions(client)
  const install = installs.find((candidate) => candidate.key === key)

  if (!install || !(await deps.store.isDevLinked(install.id)))
    return requestErrorResponse(
      404,
      'not_linked',
      'No plugin with that key came in through the live link.',
    )

  const logs = (await listPluginRunLogs(client, install.id))
    .filter((log) => Number.isNaN(since) || Date.parse(log.created_at) > since)
    .reverse()

  return Response.json({
    link: { expiresAt: link.expiresAt },
    status: install.status,
    logs,
  })
}

/**
 * GET and POST /api/plugins/dev-link: an owner or administrator reads, switches
 * on (for 1 hour to 30 days) or switches off the live link of their workspace.
 * Switching off also switches off every plugin that came in through the link.
 */
export async function handlePluginDevLink(
  request: Request,
  deps: DevLinkDeps = defaultDevLinkDeps(),
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST')
    return requestErrorResponse(405, 'method_not_allowed', 'Use GET or POST.')

  const auth = await resolvePersonalAuth(
    request.headers,
    request.method === 'GET' ? 'admin:read' : 'admin:write',
    deps.install.auth,
  )

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth
  const client = await managerClient(deps, context)

  if (client instanceof Response) return client

  if (request.method === 'GET') {
    await deps.sweep?.()

    return Response.json({
      link: await deps.store.get(context.workspaceId),
      available: !(await unavailable(deps, request)),
    })
  }

  const asked = z
    .object({ enabled: z.boolean(), hours: z.coerce.number().optional() })
    .safeParse(await request.json().catch(() => null))

  if (!asked.success)
    return requestErrorResponse(
      400,
      'bad_request',
      'Send { "enabled": true, "hours": 24 } or { "enabled": false }.',
    )

  if (asked.data.enabled && (await unavailable(deps, request)))
    return requestErrorResponse(
      403,
      'dev_link_unavailable',
      UNAVAILABLE_MESSAGE,
    )

  if (!asked.data.enabled) {
    const linked = await deps.store.clear(context.workspaceId)
    const installs = await listExtensions(client)

    const linkedIds = new Set(linked)

    await Promise.all(
      installs
        .filter(
          (install) =>
            linkedIds.has(install.id) && install.status === 'enabled',
        )
        .map((install) =>
          disableExtension(client, {
            workspaceId: context.workspaceId,
            extensionId: install.id,
          }),
        ),
    )

    return Response.json({ link: off, switchedOff: linked.length })
  }

  const hours = asked.data.hours ?? DEV_LINK_DEFAULT_HOURS

  if (!Number.isFinite(hours) || hours < 1 || hours > DEV_LINK_MAX_HOURS)
    return requestErrorResponse(
      400,
      'bad_request',
      `hours is 1 to ${DEV_LINK_MAX_HOURS}.`,
    )

  return Response.json({
    link: await deps.store.set({
      workspaceId: context.workspaceId,
      userId: context.userId,
      hours,
    }),
  })
}
