import { z } from 'zod'

import { defineJob } from '../jobs/define'
import { logger } from '../logger'

/**
 * Brings a plugin's search index up to date for records saved before it was
 * added, as the person who asked (or who installed it). One runs and one
 * waits per plugin. Safe to repeat: a record is indexed again, not twice.
 * A plugin that fails the same way for its first records is stopped early,
 * with one error on its run list, so it is not retried either.
 */
export const pluginReindexJob = defineJob({
  name: 'plugin-reindex',
  kind: 'person',
  payload: z.object({
    extensionKey: z.string().regex(/^[a-z][a-z0-9-]{0,48}$/),
  }),
  policy: 'stately',
  retryLimit: 1,
  expireInSeconds: 60 * 60,
  concurrency: 1,
  run: async ({ extensionKey }, context) => {
    const actor = context.actor

    if (!actor) throw new Error('plugin reindex needs a person to act for')

    // Loaded here, so a process that only queues jobs never loads the runtime.
    const [
      { env },
      { mintPostgrestToken },
      { createServerDataClient },
      { reindexPlugin },
      { PLUGIN_CLIENT_ID },
    ] = await Promise.all([
      import('#/env.server'),
      import('#/lib/postgrest-token'),
      import('../connectors/enterprise/execution.server'),
      import('./reindex.server'),
      import('./record-hooks.server'),
    ])

    const token = await mintPostgrestToken(env.PGRST_JWT_SECRET, {
      userId: actor.userId,
      workspaceId: actor.workspaceId,
      sessionId: 'plugin-reindex',
      clientId: PLUGIN_CLIENT_ID,
      ttlSeconds: 60 * 60,
    })

    const result = await reindexPlugin(
      createServerDataClient(token),
      { workspaceId: actor.workspaceId, actorUserId: actor.userId },
      extensionKey,
    )

    logger.info('plugin reindex done', {
      plugin: extensionKey,
      ...result,
      stopped: result.stopped.length,
    })
  },
})
