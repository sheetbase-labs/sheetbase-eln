import { sql } from 'drizzle-orm'

import { demoSigningEnabled } from './design-demo-signing'
import type { SeedStep } from './run'

type Db = Parameters<SeedStep['run']>[0]

const PROCESS = '00000000-0000-4000-8000-000000000300'
const GARETH = '00000000-0000-4000-8000-000000000310'
const FAILED_RUN = '00000000-0000-4000-8000-000000000404'
const RETRY_RUN = '00000000-0000-4000-8000-000000000406'

/**
 * The public demo opens on a quiet sidebar. The design seed keeps open value
 * flags and a pipeline whose latest run failed, because tests and design
 * screens use them. On the demo they read as faults on day one, so a person
 * has already reviewed the flags and the failed run has been retried.
 */
export async function seedDemoTidy(db: Db): Promise<void> {
  if (!demoSigningEnabled()) return
  await clearReviewedFlags(db)
  await retryFailedRun(db)
}

async function clearReviewedFlags(db: Db): Promise<void> {
  await db.execute(sql`
    UPDATE api.dataset_value_flags
       SET cleared_at = now(),
           cleared_by_user_id = ${GARETH},
           cleared_reason = 'Reviewed and accepted'
     WHERE workspace_id = ${PROCESS} AND cleared_at IS NULL`)
}

async function retryFailedRun(db: Db): Promise<void> {
  await db.execute(sql`
    INSERT INTO api.pipeline_runs
      (id, workspace_id, definition_version_id, status, attempt, retry_of_run_id,
       actor_user_id, started_at, finished_at)
    SELECT ${RETRY_RUN}::uuid, f.workspace_id, f.definition_version_id, 'succeeded', 2, f.id,
           f.actor_user_id, f.finished_at + interval '20 minutes',
           f.finished_at + interval '21 minutes 30 seconds'
      FROM api.pipeline_runs f
     WHERE f.id = ${FAILED_RUN}::uuid AND f.status = 'failed'
    ON CONFLICT DO NOTHING`)
}
