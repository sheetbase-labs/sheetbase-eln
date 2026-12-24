import { z } from 'zod'

import { PooledClient, getPool } from '#/db/pool.server'
import { env } from '#/env.server'
import { getObjectStorage } from '../file-storage'
import { defineJob } from '../jobs/define'
import { sendJob } from '../jobs/queue.server'
import { logger } from '../logger'
import type { LakeRefreshDeps } from './lake-export.server'

export const LAKE_SWEEP_INTERVAL_MS = 60_000

export function realLakeDeps(): LakeRefreshDeps {
  return {
    connect: async () => {
      const client = new PooledClient({ connectionString: env.DATABASE_URL })
      await client.connect()

      return client
    },
    storage: getObjectStorage(),
    baseUrl: env.BETTER_AUTH_URL,
  }
}

/**
 * Writes one workspace's open tables. At most one runs and one waits per
 * workspace (`stately` with the workspace as key), and one at a time per
 * worker, because a refresh holds a table's rows in memory while it writes.
 * A refresh is safe to repeat: tables whose source has not changed are
 * skipped, so a run cut short by a restart only redoes the rest. A refresh
 * that fails twice waits for the next sweep, which queues it again while the
 * workspace is still due.
 */
export const lakeRefreshJob = defineJob({
  name: 'lake-refresh',
  kind: 'system',
  payload: z.object({ workspaceId: z.uuid(), exporterUserId: z.uuid() }),
  policy: 'stately',
  retryLimit: 1,
  expireInSeconds: 60 * 60,
  concurrency: 1,
  run: async (payload, context) => {
    // Loaded here, so a process that only queues jobs never loads the writer.
    const { refreshWorkspaceLake } = await import('./lake-export.server')

    const result = await refreshWorkspaceLake(realLakeDeps(), {
      ...payload,
      signal: context.signal,
    })

    if (result.written || result.failed || result.retired) {
      logger.info('open tables swept', { ...result, ...payload })
    }
  },
})

/**
 * Revokes reading keys whose owner left, then queues a refresh for each
 * workspace that is due (its data changed, or someone asked). Light: two
 * queries. The refresh itself runs on the job queue.
 */
export async function sweepLakes(): Promise<number> {
  const pool = getPool(env.DATABASE_URL)

  await pool.query('SELECT internal.lake_revoke_orphaned_credentials()')

  const { rows } = await pool.query<{
    workspace_id: string
    exporter_user_id: string
  }>(
    'SELECT workspace_id, exporter_user_id FROM internal.lake_due_workspaces()',
  )

  const queued = await Promise.all(
    rows.map((row) =>
      sendJob(
        lakeRefreshJob,
        { workspaceId: row.workspace_id, exporterUserId: row.exporter_user_id },
        { singletonKey: row.workspace_id },
      ),
    ),
  )

  return queued.filter(Boolean).length
}

let timer: ReturnType<typeof setInterval> | null = null
let bootTimer: ReturnType<typeof setTimeout> | null = null

export function startLakeScheduler(intervalMs = LAKE_SWEEP_INTERVAL_MS): void {
  if (typeof window !== 'undefined' || timer) return

  const tick = async () => {
    try {
      const queued = await sweepLakes()

      if (queued) logger.info('open tables refresh queued', { queued })
    } catch (error) {
      logger.warn('open tables sweep failed', {
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  bootTimer = setTimeout(() => void tick(), 20_000)
  bootTimer.unref()
  timer = setInterval(() => void tick(), intervalMs)
  timer.unref()
}

export function stopLakeScheduler(): void {
  if (bootTimer) clearTimeout(bootTimer)

  if (timer) clearInterval(timer)
  bootTimer = null
  timer = null
}
