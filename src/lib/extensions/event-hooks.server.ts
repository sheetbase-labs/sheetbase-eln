import { logger } from '#/lib/logger'
import { runExtensionEventHook } from './data-runtime.server'
import {
  PLUGIN_CLIENT_ID,
  applyHookAnswer,
  defaultHookStore,
} from './record-hooks.server'
import type { HookStore } from './record-hooks.server'
import type { RecordSnapshot } from './hook-answers'
import { resolveRunnerPoints } from './runner-points'
import type { RunnerItem } from './runner-points'
import type { ExtensionEventHookDeclaration } from './data-points'
import type { ExtensionRuntimeDeps } from './runtime.server'

type Hook = RunnerItem<ExtensionEventHookDeclaration>

export interface HookEvent {
  id: string
  workspaceId: string
  actorUserId: string | null
  recordId: string | null
  entityType: string
  entityId: string

  name: string
  data: unknown

  clientId?: string | null

  // When the change was made, as an ISO time. A reaction can build on it and
  // stay the same on a retry (a clock read in the plugin would not).
  occurredAt?: string | null
}

export interface EventHookDeps {
  runtime?: ExtensionRuntimeDeps

  hooksFor: (workspaceId: string, eventName: string) => Promise<Hook[]>

  store: HookStore

  loadRecord?: (
    workspaceId: string,
    actorUserId: string,
    recordId: string,
  ) => Promise<RecordSnapshot | null>
}

const CACHE_MS = 10_000
const cache = new Map<string, { at: number; hooks: Hook[] }>()

/** Reads one record as the person acting, so a plugin sees only what they may. */
export async function loadRecordForPlugin(
  workspaceId: string,
  actorUserId: string,
  recordId: string,
): Promise<RecordSnapshot | null> {
  const [{ env }, { mintPostgrestToken }, { postgrestSelect }] =
    await Promise.all([
      import('#/env.server'),
      import('#/lib/postgrest-token'),
      import('#/lib/request-auth'),
    ])

  const token = await mintPostgrestToken(env.PGRST_JWT_SECRET, {
    userId: actorUserId,
    workspaceId,
    sessionId: 'plugin-hook',
    clientId: PLUGIN_CLIENT_ID,
    ttlSeconds: 60,
  })

  const found = await postgrestSelect<RecordSnapshot[]>(
    'records',
    `id=eq.${encodeURIComponent(recordId)}&select=id,identifier,kind,title,status,tags,properties,custom_fields,project_id`,
    token,
  )

  return Array.isArray(found.body) && found.body[0] ? found.body[0] : null
}

export function clearEventHookCache(): void {
  cache.clear()
}

export function defaultEventHookDeps(): EventHookDeps {
  return {
    hooksFor: async (workspaceId, eventName) => {
      const hit = cache.get(workspaceId)
      let hooks: Hook[]

      if (hit && Date.now() - hit.at < CACHE_MS) hooks = hit.hooks
      else {
        const [{ db }, { extensions }, { eq }] = await Promise.all([
          import('#/db/client.server'),
          import('#/db/schema'),
          import('drizzle-orm'),
        ])

        const rows = await db
          .select()
          .from(extensions)
          .where(eq(extensions.workspaceId, workspaceId))

        hooks = resolveRunnerPoints(
          rows.map((row) => ({
            id: row.id,
            key: row.key,
            name: row.name,
            status: row.status,
            manifest: row.manifest,
            disabled_points: row.disabledPoints,
          })),
        ).data['event-hooks']
        cache.set(workspaceId, { at: Date.now(), hooks })
      }

      return hooks.filter((hook) => hook.declaration.events.includes(eventName))
    },
    store: defaultHookStore(),
    loadRecord: loadRecordForPlugin,
  }
}

export async function runEventHooks(
  event: HookEvent,
  deps: EventHookDeps = defaultEventHookDeps(),
): Promise<number> {
  if (event.entityType === 'extension' || event.entityType === 'plugin_store')
    return 0

  if (event.clientId === PLUGIN_CLIENT_ID) return 0
  let done = 0

  try {
    const hooks = await deps.hooksFor(event.workspaceId, event.name)

    if (hooks.length === 0) return 0

    if (!event.actorUserId) return 0
    let record: RecordSnapshot | null | undefined

    for (const hook of hooks) {
      try {
        if (record === undefined)
          record =
            event.recordId && deps.loadRecord
              ? await deps
                  .loadRecord(
                    event.workspaceId,
                    event.actorUserId,
                    event.recordId,
                  )
                  .catch(() => null)
              : null

        const answer = await runExtensionEventHook(
          {
            workspaceId: event.workspaceId,
            actorUserId: event.actorUserId,
            extensionKey: hook.extensionKey,
            hookId: hook.id,
            event: {
              name: event.name,
              entityType: event.entityType,
              entityId: event.entityId,
              data: event.data,
              occurredAt: event.occurredAt ?? null,
            },
            record,
            host: async (calls) =>
              (await import('./hook-host.server')).reactionReadHost({
                workspaceId: event.workspaceId,
                actorUserId: event.actorUserId ?? '',
                extensionKey: hook.extensionKey,
                point: 'event-hooks',
              })(calls),
          },
          deps.runtime,
        )

        const outcome = await applyHookAnswer(
          deps.store,
          {
            workspaceId: event.workspaceId,
            actorUserId: event.actorUserId,
            recordId: event.recordId,
            eventId: event.id,
            point: 'event-hooks',
            hook,
          },
          answer,
        )

        done += outcome.done.length
      } catch (error) {
        logger.warn('plugin reaction failed', {
          plugin: hook.extensionKey,
          hook: hook.id,
          event: event.name,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }
  } catch (error) {
    logger.warn('plugin reactions could not be looked up', {
      error: error instanceof Error ? error.message : String(error),
    })
  }

  return done
}
