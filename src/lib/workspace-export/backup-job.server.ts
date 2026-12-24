import { z } from 'zod'

import { defineJob } from '../jobs/define'
import type { BackupRun } from './backup.server'

/**
 * Makes one workspace backup on the worker: a scheduled one the hourly check
 * found due, or one an admin asked for. At most one runs and one waits per
 * workspace. A failed backup is recorded and alerted on by the backup itself,
 * and the next check queues it again when it is due, so the queue does not
 * retry it.
 */
export const workspaceBackupJob = defineJob({
  name: 'workspace-backup',
  kind: 'system',
  payload: z.object({
    workspaceId: z.uuid(),
    trigger: z.enum(['scheduled', 'manual']),
    userId: z.string().nullable(),
  }),
  policy: 'stately',
  retryLimit: 0,
  expireInSeconds: 2 * 60 * 60,
  concurrency: 1,
  run: async (payload) => {
    // Loaded here, so a process that only queues jobs never loads the archiver.
    const { defaultBackupDeps, runBackup } = await import('./backup.server')

    await runBackup(defaultBackupDeps(), payload)
  },
})

export async function queueBackup(run: BackupRun): Promise<void> {
  const { sendJob } = await import('../jobs/queue.server')

  await sendJob(
    workspaceBackupJob,
    {
      workspaceId: run.workspaceId,
      trigger: run.trigger,
      userId: run.userId ?? null,
    },
    { singletonKey: run.workspaceId },
  )
}
