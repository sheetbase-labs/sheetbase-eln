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
  applyHookAnswer,
  clearRecordHookCache,
  defaultRecordHookDeps,
} from './record-hooks.server'
import type { RecordHookDeps } from './record-hooks.server'

const PAGE = 200
const WORKERS = 4

const SELECT =
  'id,identifier,kind,title,status,tags,properties,custom_fields,project_id'

/**
 * A plugin whose first records all fail with the same error is broken, not
 * unlucky: stop after this many, rather than calling it for every record.
 */
export const REINDEX_STOP_AFTER = 10

export interface ReindexStop {
  hookId: string
  message: string
}

export interface ReindexResult {
  indexed: number

  skipped: number
  /** Hooks given up on because every record so far failed the same way. */
  stopped: ReindexStop[]
}

/** Runs one `after` hook on one record (the runtime's own, unless a test swaps it). */
export type ReindexHookRunner = (
  args: Parameters<typeof runExtensionRecordHook>[0],
  runtime?: RecordHookDeps['runtime'],
) => ReturnType<typeof runExtensionRecordHook>

export interface ReindexOptions {
  runHook?: ReindexHookRunner
  /** Leaves the one error an admin sees on the plugin's run list. */
  recordStop?: (
    stop: ReindexStop & {
      workspaceId: string
      extensionId: string
      extensionKey: string
    },
  ) => Promise<void>
}

async function recordStopInRunLog(
  stop: Parameters<NonNullable<ReindexOptions['recordStop']>>[0],
): Promise<void> {
  const [{ db }, { sql }] = await Promise.all([
    import('#/db/client.server'),
    import('drizzle-orm'),
  ])

  await db.execute(
    sql`SELECT internal.record_extension_run(
      ${stop.workspaceId}::uuid, ${stop.extensionId}::uuid, ${stop.extensionKey},
      'reindex', ${stop.hookId}, false, 0, ${stop.message}, ARRAY[]::text[])`,
  )
}

export function reindexStopMessage(error: string): string {
  return `Search indexing stopped: the first ${REINDEX_STOP_AFTER} records all failed with "${error}". Fix the plugin, then index again.`
}

export async function reindexPlugin(
  client: DataClient,
  caller: { workspaceId: string; actorUserId: string },
  extensionKey: string,
  deps: RecordHookDeps = defaultRecordHookDeps(),
  options: ReindexOptions = {},
): Promise<ReindexResult> {
  const runHook: ReindexHookRunner =
    options.runHook ??
    ((args, runtime) => runExtensionRecordHook(args, runtime))

  const recordStop = options.recordStop ?? recordStopInRunLog

  clearRecordHookCache()

  const hooks = (await deps.hooksFor(caller.workspaceId)).filter(
    (hook) =>
      hook.extensionKey === extensionKey && hook.declaration.timing === 'after',
  )

  const result: ReindexResult = { indexed: 0, skipped: 0, stopped: [] }

  for (const hook of hooks) {
    const kinds = hook.declaration.kinds
    let indexedHere = 0
    const failures = new Map<string, number>()
    const hookRun = { stopped: false }

    const noteFailure = async (message: string) => {
      failures.set(message, (failures.get(message) ?? 0) + 1)

      const failed = [...failures.values()].reduce((a, b) => a + b, 0)

      if (hookRun.stopped || indexedHere > 0 || failures.size !== 1) return

      if (failed < REINDEX_STOP_AFTER) return
      hookRun.stopped = true

      const stop = { hookId: hook.id, message: reindexStopMessage(message) }
      result.stopped.push(stop)
      logger.warn('plugin reindex stopped early', {
        plugin: extensionKey,
        hook: hook.id,
        error: message,
      })
      await recordStop({
        ...stop,
        workspaceId: caller.workspaceId,
        extensionId: hook.extensionId,
        extensionKey,
      })
    }

    const filter = kinds?.length
      ? `&kind=in.(${kinds.map(encodeURIComponent).join(',')})`
      : ''

    for (let offset = 0; !hookRun.stopped; offset += PAGE) {
      const page = await client.list<RecordSnapshot>(
        'records',
        `?select=${SELECT}&deleted_at=is.null${filter}&order=created_at.asc&limit=${PAGE}&offset=${offset}`,
      )

      const reindexRecord = async (record: RecordSnapshot) => {
        if (hookRun.stopped) return

        try {
          const answer = await runHook(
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
          indexedHere++
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          result.skipped++
          logger.warn('plugin reindex skipped a record', {
            plugin: extensionKey,
            error: message,
          })
          await noteFailure(message)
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

export async function queuePluginReindex(input: {
  workspaceId: string
  userId: string
  extensionKey: string
}): Promise<string | null> {
  const [{ sendJob }, { pluginReindexJob }] = await Promise.all([
    import('../jobs/queue.server'),
    import('./reindex-job.server'),
  ])

  return sendJob(
    pluginReindexJob,
    { extensionKey: input.extensionKey },
    {
      actor: { userId: input.userId, workspaceId: input.workspaceId },
      singletonKey: `${input.workspaceId}:${input.extensionKey}`,
    },
  )
}

export async function handlePluginReindex(
  request: Request,
  deps: {
    auth: SessionAuthDeps
    makeClient: (token: string) => DataClient
    queue?: typeof queuePluginReindex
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

  const queue = deps.queue ?? queuePluginReindex

  const jobId = await queue({
    workspaceId: context.workspaceId,
    userId: context.userId,
    extensionKey: body.data.extensionKey,
  })

  // Indexing runs in the background worker; a second ask while one waits is
  // folded into it.
  return Response.json(
    { queued: true, jobId },
    { status: 202, headers: { 'Cache-Control': 'no-store' } },
  )
}

/** Queues a re-index of a plugin's records, as the person who installed it. */
export async function reindexInstalledPlugin(
  workspaceId: string,
  extensionId: string,
): Promise<void> {
  const [
    { db },
    { extensions },
    { and, eq },
    { sendJob },
    { pluginReindexJob },
  ] = await Promise.all([
    import('#/db/client.server'),
    import('#/db/schema'),
    import('drizzle-orm'),
    import('../jobs/queue.server'),
    import('./reindex-job.server'),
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

  await sendJob(
    pluginReindexJob,
    { extensionKey: install.key },
    {
      actor: { userId: install.by, workspaceId },
      singletonKey: `${workspaceId}:${install.key}`,
    },
  )
}
