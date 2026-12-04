import { sql } from 'drizzle-orm'

import type { db } from '#/db/client.server'
import { logger } from './logger'
import { annotateRequest } from './request-log'

export async function applyIdpGroups(
  database: typeof db,
  userId: string,
  groups: string[],
): Promise<void> {
  try {
    const result = await database.execute<{ n: number }>(
      sql`select internal.apply_idp_groups(${userId}, ${sql.param(groups)}::text[]) as n`,
    )

    annotateRequest({
      sso_groups: {
        count: groups.length,
        roles_changed: Number(result.rows[0]?.n ?? 0),
      },
    })
  } catch (error) {
    logger.warn('sso groups could not be applied', {
      error: error instanceof Error ? error.message : String(error),
    })
  }
}
