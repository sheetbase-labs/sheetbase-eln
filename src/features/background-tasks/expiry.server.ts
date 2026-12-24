import { z } from 'zod'

import type { ObjectStorage } from '#/lib/file-storage'
import { catalogued, defineJob } from '#/lib/jobs/define'
import type { JobContext } from '#/lib/jobs/define'
import { logger } from '#/lib/logger'

const BATCH = 50

const expiredFiles = z.array(
  z.object({ task_id: z.string().uuid(), storage_key: z.string().min(1) }),
)

/**
 * Takes away export files a week after they were made. Only a file named as
 * a finished export's own result is ever deleted; the task, its counts and
 * its audit entries stay, and the bell then says the download has expired.
 */
export async function deleteExpiredExports(
  context: Pick<JobContext, 'asSystem' | 'signal'>,
  storage?: Pick<ObjectStorage, 'delete'>,
): Promise<number> {
  const store =
    storage ?? (await import('#/lib/file-storage')).getObjectStorage()

  const sweep = async (removed: number): Promise<number> => {
    if (context.signal.aborted) return removed

    const files = await context.asSystem(async (client) => {
      const { rows } = await client.query(
        'SELECT task_id, storage_key FROM internal.expired_background_export_files($1)',
        [BATCH],
      )

      return expiredFiles.parse(rows)
    })

    if (files.length === 0) return removed

    const done = await Promise.all(
      files.map(async (file) => {
        await store.delete(file.storage_key)

        return context.asSystem(async (client) => {
          const { rows } = await client.query(
            'SELECT internal.mark_background_export_deleted($1, $2) AS marked',
            [file.task_id, file.storage_key],
          )

          return z.object({ marked: z.boolean() }).parse(rows[0]).marked
        })
      }),
    )

    const total = removed + done.filter(Boolean).length

    return files.length < BATCH ? total : sweep(total)
  }

  return sweep(0)
}

export const backgroundExportExpiryJob = defineJob({
  name: 'background-export-expiry',
  kind: 'system',
  payload: z.object({}),
  policy: 'singleton',
  retryLimit: 1,
  expireInSeconds: 10 * 60,
  schedule: { cron: '17 * * * *' },
  run: async (_payload, context) => {
    const removed = await deleteExpiredExports(context)

    logger.info('expired background exports removed', { removed })
  },
})

export const expiryJobs = [catalogued(backgroundExportExpiryJob)]
