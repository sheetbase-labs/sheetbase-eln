import { z } from 'zod'

import { createServerDataClient } from '../connectors/enterprise/execution.server'
import type { DataClient } from '../data-client'
import { logger } from '../logger'
import {
  realSessionAuthDeps,
  requestErrorResponse,
  resolvePersonalAuth,
} from '../request-auth'
import type { SessionAuthDeps } from '../request-auth'
import { runExtensionRecordHook } from './data-runtime.server'
import type { RecordSnapshot } from './hook-answers'
import {
  PLUGIN_CLIENT_ID,
  applyHookAnswer,
  clearRecordHookCache,
  defaultRecordHookDeps,
} from './record-hooks.server'
import type { RecordHookDeps } from './record-hooks.server'

const PAGE = 200
const WORKERS = 4

const SELECT =
  'id,identifier,kind,title,status,tags,properties,custom_fields,project_id'

export interface ReindexResult {
  indexed: number

  skipped: number
}

export async function reindexPlugin(
  client: DataClient,
  caller: { workspaceId: string; actorUserId: string },
  extensionKey: string,
  deps: RecordHookDeps = defaultRecordHookDeps(),
): Promise<ReindexResult> {
  clearRecordHookCache()

  const hooks = (await deps.hooksFor(caller.workspaceId)).filter(
    (hook) =>
      hook.extensionKey === extensionKey && hook.declaration.timing === 'after',
  )

  const result: ReindexResult = { indexed: 0, skipped: 0 }

  for (const hook of hooks) {
    const kinds = hook.declaration.kinds

    const filter = kinds?.length
      ? `&kind=in.(${kinds.map(encodeURIComponent).join(',')})`
      : ''

    for (let offset = 0; ; offset += PAGE) {
      const page = await client.list<RecordSnapshot>(
        'records',
        `?select=${SELECT}&deleted_at=is.null${filter}&order=created_at.asc&limit=${PAGE}&offset=${offset}`,
      )

      const reindexRecord = async (record: RecordSnapshot) => {
        try {
          const answer = await runExtensionRecordHook(
            {
              workspaceId: caller.workspaceId,
              actorUserId: caller.actorUserId,
              extensionKey,
              hookId: hook.id,
              timing: 'after',
              input: {
                when: 'edited',
                record,
                previous: null,
                changed: [],
                changes: {},
                file: null,
              },
            },
            deps.runtime,
          )

          if (!answer.index?.length || !record.id) {
            result.skipped++

            return
          }

          await applyHookAnswer(
            deps.store,
            {
              workspaceId: caller.workspaceId,
              actorUserId: caller.actorUserId,
              recordId: record.id,
              eventId: null,
              hook,
            },
            { index: answer.index },
          )
          result.indexed++
        } catch (error) {
          result.skipped++
          logger.warn('plugin reindex skipped a record', {
            plugin: extensionKey,
            error: error instanceof Error ? error.message : String(error),
          })
        }
      }

      const workerBatches = Array.from(
        { length: Math.ceil(page.length / WORKERS) },
        (_, index) => page.slice(index * WORKERS, index * WORKERS + WORKERS),
      )

      const runWorkerBatches = async (index: number): Promise<void> => {
        const batch = workerBatches.at(index)

        if (!batch) return

        await Promise.all(batch.map(reindexRecord))
        await runWorkerBatches(index + 1)
      }

      await runWorkerBatches(0)

      if (page.length < PAGE) break
    }
  }

  return result
}

export async function handlePluginReindex(
  request: Request,
  deps: {
    auth: SessionAuthDeps
    makeClient: (token: string) => DataClient
    reindex?: typeof reindexPlugin
  } = { auth: realSessionAuthDeps, makeClient: createServerDataClient },
): Promise<Response> {
  if (request.method !== 'POST')
    return requestErrorResponse(405, 'method_not_allowed', 'Use POST.')

  const auth = await resolvePersonalAuth(
    request.headers,
    'admin:write',
    deps.auth,
  )

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth

  const body = z
    .object({ extensionKey: z.string().regex(/^[a-z][a-z0-9-]{0,48}$/) })
    .safeParse(await request.json().catch(() => null))

  if (!body.success)
    return requestErrorResponse(400, 'invalid_request', 'Name the plugin.')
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

  const result = await (deps.reindex ?? reindexPlugin)(
    client,
    { workspaceId: context.workspaceId, actorUserId: context.userId },
    body.data.extensionKey,
  )

  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } })
}

/** Re-indexes a plugin's records as the person who installed it. */
export async function reindexInstalledPlugin(
  workspaceId: string,
  extensionId: string,
): Promise<void> {
  const [{ db }, { extensions }, { and, eq }, { env }, { mintPostgrestToken }] =
    await Promise.all([
      import('#/db/client.server'),
      import('#/db/schema'),
      import('drizzle-orm'),
      import('#/env.server'),
      import('#/lib/postgrest-token'),
    ])

  const installs = await db
    .select({ key: extensions.key, by: extensions.createdByUserId })
    .from(extensions)
    .where(
      and(
        eq(extensions.workspaceId, workspaceId),
        eq(extensions.id, extensionId),
      ),
    )

  const install = installs.at(0)

  if (!install?.by) return

  const token = await mintPostgrestToken(env.PGRST_JWT_SECRET, {
    userId: install.by,
    workspaceId,
    sessionId: 'plugin-reindex',
    clientId: PLUGIN_CLIENT_ID,
    ttlSeconds: 600,
  })

  await reindexPlugin(
    createServerDataClient(token),
    {
      workspaceId,
      actorUserId: install.by,
    },
    install.key,
  )
}
