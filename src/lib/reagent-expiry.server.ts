import { z } from 'zod'

import { logger } from './logger'
import { defineJob } from './jobs/define'

export const REAGENT_EXPIRY_WINDOW_DAYS = 7

/**
 * Warns about reagents that expire within a week. Runs every six hours on
 * the job queue: once per slot however many workers run, and a slot missed
 * while the worker was down runs once when it returns. The warning is only
 * written once per reagent lot, so a repeat run adds nothing.
 */
export const reagentExpiryJob = defineJob({
  name: 'reagent-expiry',
  kind: 'system',
  payload: z.object({}),
  policy: 'singleton',
  retryLimit: 1,
  expireInSeconds: 5 * 60,
  schedule: { cron: '0 */6 * * *' },
  run: async (_payload, context) => {
    const emitted = await context.asSystem(async (client) => {
      const { rows } = await client.query<{ result: number }>(
        'SELECT internal.emit_reagent_expiry_events($1) AS result',
        [REAGENT_EXPIRY_WINDOW_DAYS],
      )

      return rows.at(0)?.result ?? 0
    })

    logger.info('reagent expiry check complete', { emitted })
  },
})
