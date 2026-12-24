import { z } from 'zod'

import { catalogued, defineJob } from '#/lib/jobs/define'

import { expiryJobs } from './expiry.server'

const BATCH_SIZE = 25

// Between batches, so a save that waited for one gets the change counter
// before the next batch takes it again.
const BATCH_PAUSE_MS = 100

const batchReply = z.object({
  r: z.object({
    state: z.string(),
    remaining: z.number(),
  }),
})

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)

    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })
}

/**
 * Carries out one bulk change a person asked for, in short batches as that
 * person (their permissions, locks and audit trail apply to every record).
 * Safe to cut off and run again: a batch is one transaction, so a record is
 * either done or still waiting, and the next run carries on from there.
 */
export const backgroundTaskJob = defineJob({
  name: 'background-task',
  kind: 'person',
  payload: z.object({
    taskId: z.string().uuid(),
    kind: z.string().optional(),
  }),
  policy: 'singleton',
  retryLimit: 5,
  retryDelaySeconds: 10,
  expireInSeconds: 2 * 60 * 60,
  concurrency: 3,
  run: async ({ taskId, kind }, context) => {
    if (kind === 'export_project') {
      const { runProjectExport } = await import('./export.server')

      await runProjectExport(taskId, context)

      return
    }

    while (!context.signal.aborted) {
      const reply = await context.asActor(async (client) => {
        const { rows } = await client.query(
          'SELECT api.run_background_task_batch($1, $2) AS r',
          [taskId, BATCH_SIZE],
        )

        return batchReply.parse(rows[0]).r
      })

      if (reply.state !== 'running' || reply.remaining === 0) return

      await pause(BATCH_PAUSE_MS, context.signal)
    }
  },
})

export const jobs = [catalogued(backgroundTaskJob), ...expiryJobs]
