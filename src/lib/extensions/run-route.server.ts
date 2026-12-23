import {
  isWorkspaceStaffRole,
  isWorkspaceWriterRole,
} from '#/lib/workspace-roles'
import { eq } from 'drizzle-orm'
import { z } from 'zod'

import { pickActiveMembership } from '#/lib/active-membership'
import { getAppSession } from '#/lib/auth'
import { createRateLimiter } from '#/lib/rate-limit'
import type { RateLimiter } from '#/lib/rate-limit'

import {
  ExtensionRunError,
  openCallable,
  pluginLimits,
  runExtensionAnalysis,
  runExtensionHook,
  defaultDeps,
} from './runtime.server'
import type { ExtensionRuntimeDeps } from './runtime.server'
import type { ExtensionValue } from './points'
import { resolveLimits } from './runtime-config'
import { invokeWithHostCalls } from './operation-host.server'
import type { HostBridge } from './operation-host.server'
import type { DataClient } from '../data-client'

const idPattern = /^[a-z][a-z0-9-]{0,48}$/

const rowsSchema = z.array(z.record(z.string(), z.json())).min(1)

const bodySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('screen'),
    extensionKey: z.string().regex(idPattern),
    point: z.enum(['blocks', 'panels']),
    itemId: z.string().regex(idPattern),
    context: z.record(z.string(), z.unknown()),
    state: z.unknown().optional(),
    event: z
      .strictObject({
        action: z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/),
        values: z.record(z.string(), z.unknown()),
      })
      .nullable()
      .optional(),
  }),
  z.strictObject({
    kind: z.literal('column'),
    extensionKey: z.string().regex(idPattern),
    itemId: z.string().regex(idPattern),
    rows: rowsSchema,
  }),
  z.strictObject({
    kind: z.literal('column-action'),
    extensionKey: z.string().regex(idPattern),
    itemId: z.string().regex(idPattern),
    actionId: z.string().regex(idPattern),
    rows: rowsSchema,
  }),
  z.strictObject({
    kind: z.literal('row-action'),
    extensionKey: z.string().regex(idPattern),
    itemId: z.string().regex(idPattern),
    rows: rowsSchema,
  }),
  z.strictObject({
    kind: z.literal('place-action'),
    extensionKey: z.string().regex(idPattern),
    point: z.enum(['record-actions', 'block-actions', 'slash-commands']),
    itemId: z.string().regex(idPattern),
    context: z.record(z.string(), z.unknown()),
  }),
  z.strictObject({
    kind: z.literal('operation'),
    extensionKey: z.string().regex(idPattern),
    operationId: z.string().regex(idPattern),
    input: z.record(z.string(), z.unknown()),

    hostResults: z
      .array(
        z.strictObject({
          ok: z.boolean(),
          result: z.unknown().optional(),
          error: z.string().optional(),
          code: z.string().optional(),
        }),
      )
      .optional(),

    approved: z.array(z.number().int().nonnegative()).optional(),
  }),
  z.strictObject({
    kind: z.literal('analysis'),
    extensionKey: z.string().regex(idPattern),
    kindId: z.string().regex(idPattern),

    rows: z.array(z.record(z.string(), z.json())),
  }),
])

export type HostAccess = { client: DataClient } & Pick<
  HostBridge,
  'perform' | 'install'
>

export interface ExtensionRunRouteDeps {
  getSession: (headers: Headers) => Promise<{ user: { id: string } } | null>

  getMember: (
    userId: string,
  ) => Promise<{ workspaceId: string; role: string } | null>
  runtime: ExtensionRuntimeDeps

  host?: (
    request: Request,
    workspaceId: string,
    extensionKey: string,
  ) => Promise<HostAccess | null>
}

async function defaultHostDeps(request: Request): Promise<HostAccess | null> {
  const [{ realSessionAuthDeps, resolveSessionAuth }, execution] =
    await Promise.all([
      import('../request-auth'),
      import('../connectors/enterprise/execution.server'),
    ])

  const auth = await resolveSessionAuth(request.headers, realSessionAuthDeps)

  if (!auth.ok) return null

  return { client: execution.createServerDataClient(auth.context.token) }
}

const limiters = new Map<number, RateLimiter>()

export function rateDecision(
  perMinute: number | null,
  key: string,
): ReturnType<RateLimiter['hit']> {
  if (perMinute === null) return { allowed: true }
  let limiter = limiters.get(perMinute)

  if (!limiter) {
    limiter = createRateLimiter({ maxRequests: perMinute, windowSeconds: 60 })
    limiters.set(perMinute, limiter)
  }

  return limiter.hit(key)
}

export const tooMuchData = (limitMb: number) =>
  `That is more data than this plugin is set up to take (${limitMb} MB). An administrator can raise this in Settings → Plugins.`

export async function largestDataLimitBytes(
  deps: ExtensionRuntimeDeps,
  workspaceId: string,
): Promise<number> {
  const rows = (await deps.listRuntime?.(workspaceId)) ?? []

  const mb = rows.reduce(
    (largest, row) =>
      Math.max(largest, resolveLimits(row.limitOverrides).dataMb),
    resolveLimits(undefined).dataMb,
  )

  return Math.round(mb * 1024 * 1024)
}

export const reply = <Body>(body: Body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export const refuse = (status: number, message: string) =>
  reply({ error: message }, status)

export function failure(cause: unknown): Response {
  if (cause instanceof ExtensionRunError) {
    const status =
      cause.code === 'not_installed' || cause.code === 'not_declared'
        ? 404
        : cause.code === 'not_enabled' || cause.code === 'point_off'
          ? 409
          : cause.code === 'bad_input'
            ? 400
            : cause.code === 'environment_not_ready'
              ? 503
              : 502

    return refuse(status, cause.message)
  }

  return refuse(500, 'The plugin could not do that.')
}

export async function handleExtensionRun(
  request: Request,
  deps: ExtensionRunRouteDeps = defaultRouteDeps(),
): Promise<Response> {
  const session = await deps.getSession(request.headers)

  if (!session) return refuse(401, 'Sign in to use plugins.')
  const member = await deps.getMember(session.user.id)

  if (!member || !isWorkspaceStaffRole(member.role))
    return refuse(403, 'You need a workspace to use plugins.')
  let raw: ExtensionValue
  let size = 0

  try {
    const text = await request.text()
    size = text.length

    if (size > (await largestDataLimitBytes(deps.runtime, member.workspaceId)))
      return refuse(413, 'That is too much data to send to a plugin.')
    raw = JSON.parse(text)
  } catch {
    return refuse(400, 'Send a JSON body.')
  }

  const parsed = bodySchema.safeParse(raw)

  if (!parsed.success) return refuse(400, 'The request could not be read.')
  const body = parsed.data

  try {
    const install = await deps.runtime.loadInstall(
      member.workspaceId,
      body.extensionKey,
    )

    const limits = await pluginLimits(
      deps.runtime,
      member.workspaceId,
      install?.id ?? '',
    )

    const decision = rateDecision(
      limits.callsPerMinute,
      `extension-run:${body.extensionKey}:${session.user.id}`,
    )

    if (!decision.allowed)
      return refuse(
        429,
        `Too many calls to this plugin. Try again in ${decision.retryAfterSeconds ?? 60} seconds.`,
      )

    if (size > limits.dataMb * 1024 * 1024)
      return refuse(413, tooMuchData(limits.dataMb))

    if (body.kind === 'analysis' && body.rows.length > limits.rows)
      return refuse(
        413,
        `That dataset has more rows than this plugin is set up to take (${limits.rows}). An administrator can raise this in Settings → Plugins.`,
      )

    if (body.kind === 'operation') {
      const { callable } = await openCallable(
        deps.runtime,
        member.workspaceId,
        body.extensionKey,
        body.operationId,
      )

      const operation = callable.declaration

      if (operation.access === 'write' && !isWorkspaceWriterRole(member.role))
        return refuse(403, 'Running this needs a workspace you can edit.')

      let hostPromise: ReturnType<NonNullable<typeof deps.host>> | null = null

      const getHost = () =>
        (hostPromise ??= (deps.host ?? defaultHostDeps)(
          request,
          member.workspaceId,
          body.extensionKey,
        ))

      const outcome = await invokeWithHostCalls(
        {
          workspaceId: member.workspaceId,
          actorUserId: session.user.id,
          extensionKey: body.extensionKey,
          itemId: body.operationId,
          input: body.input,
        },
        {
          workspaceId: member.workspaceId,
          userId: session.user.id,
          client: async () => {
            const host = await getHost()

            if (!host) throw new Error('Sign in to use plugins.')

            return host.client
          },
          approve: new Set(body.approved ?? []),
          hostResults: body.hostResults ?? [],
          perform: async (d, call) => {
            const host = await getHost()

            if (host?.perform) return host.perform(d, call)
            const { performHostCall } = await import('./host-route.server')

            return performHostCall(d, call)
          },
          install: async (key) => {
            const host = await getHost()

            if (host?.install) return host.install(key)
            const { listExtensions } = await import('./client')

            return (await listExtensions(host!.client)).find(
              (row) => row.key === key,
            )
          },
        },
        deps.runtime,
      )

      if (outcome.kind === 'confirm')
        return reply(
          { confirm: outcome.confirm, hostResults: outcome.hostResults },
          409,
        )

      return reply({
        output: outcome.result.output,
        durationMs: outcome.result.durationMs,
      })
    }

    if (
      body.kind === 'screen' ||
      body.kind === 'column' ||
      body.kind === 'column-action' ||
      body.kind === 'row-action' ||
      body.kind === 'place-action'
    ) {
      const base = {
        workspaceId: member.workspaceId,
        actorUserId: session.user.id,
        extensionKey: body.extensionKey,
      }

      const outcome = await runExtensionHook(
        body.kind === 'screen'
          ? {
              ...base,
              kind: 'screen',
              point: body.point,
              itemId: body.itemId,
              context: body.context,
              state: body.state,
              event: body.event ?? null,
            }
          : body.kind === 'column'
            ? { ...base, kind: 'column', itemId: body.itemId, rows: body.rows }
            : body.kind === 'column-action'
              ? {
                  ...base,
                  kind: 'column-action',
                  itemId: body.itemId,
                  actionId: body.actionId,
                  rows: body.rows,
                }
              : body.kind === 'place-action'
                ? {
                    ...base,
                    kind: 'place-action',
                    point: body.point,
                    itemId: body.itemId,
                    context: body.context,
                  }
                : {
                    ...base,
                    kind: 'row-action',
                    itemId: body.itemId,
                    rows: body.rows,
                  },
        deps.runtime,
      )

      return reply(outcome)
    }

    const outcome = await runExtensionAnalysis(
      {
        workspaceId: member.workspaceId,
        actorUserId: session.user.id,
        extensionKey: body.extensionKey,
        kindId: body.kindId,
        rows: body.rows,
      },
      deps.runtime,
    )

    return reply(outcome)
  } catch (error) {
    return failure(error)
  }
}

export function defaultRouteDeps(): ExtensionRunRouteDeps {
  return {
    getSession: getAppSession,
    runtime: defaultDeps(),
    async getMember(userId) {
      const [{ db }, schema] = await Promise.all([
        import('#/db/client.server'),
        import('#/db/schema'),
      ])

      const [preference, memberships] = await Promise.all([
        db.query.userPreferences.findFirst({
          where: eq(schema.userPreferences.userId, userId),
        }),
        db.query.workspaceMemberships.findMany({
          where: eq(schema.workspaceMemberships.userId, userId),
        }),
      ])

      const membership = pickActiveMembership(
        memberships,
        preference?.activeWorkspaceId,
      )

      return membership && !membership.suspendedAt
        ? { workspaceId: membership.workspaceId, role: membership.role }
        : null
    },
  }
}
