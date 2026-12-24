import { z } from 'zod'

import { getPool } from '#/db/pool.server'
import { env } from '#/env.server'
import { backgroundTaskJob } from '#/features/background-tasks/jobs.server'
import { createBackgroundSweep } from '#/lib/background-sweep.server'
import { sendJob } from '#/lib/jobs/queue.server'

export const BACKGROUND_TASK_POLL_MS = 3_000

/** A running task nobody has touched for this long lost its worker. */
const LOST_AFTER_SECONDS = 30

const openTask = z.object({
  id: z.string(),
  kind: z.string(),
  workspace_id: z.string(),
  started_by_user_id: z.string(),
})

/**
 * Hands every task that needs a worker to the job queue: new ones, and ones
 * whose worker went away (a restart). The queue keeps one job per task, so
 * asking twice is harmless.
 */
export async function dispatchBackgroundTasks(): Promise<number> {
  const { rows } = await getPool(env.DATABASE_URL).query(
    `SELECT id, kind, workspace_id, started_by_user_id
       FROM api.background_tasks
      WHERE state IN ('queued', 'running', 'stopping')
        AND (state = 'queued' OR touched_at < now() - make_interval(secs => $1))
      ORDER BY created_at
      LIMIT 50`,
    [LOST_AFTER_SECONDS],
  )

  const tasks = z.array(openTask).parse(rows)

  await Promise.all(
    tasks.map((task) =>
      sendJob(
        backgroundTaskJob,
        { taskId: task.id, kind: task.kind },
        {
          actor: {
            userId: task.started_by_user_id,
            workspaceId: task.workspace_id,
          },
          singletonKey: task.id,
        },
      ),
    ),
  )

  return tasks.length
}

const sweep = createBackgroundSweep('background-tasks')

/** Every few seconds: make sure each open task has a job on the queue. */
export function startBackgroundTaskDispatcher(): void {
  sweep.start(async () => {
    await dispatchBackgroundTasks()
  }, BACKGROUND_TASK_POLL_MS)
}
