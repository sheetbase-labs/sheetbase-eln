import { expect } from 'playwright/test'
import type { PoolClient } from 'pg'

import { DESIGN_USER, withAdminDb } from './helpers'

export const WORKSPACE = '00000000-0000-4000-8000-000000000300'
export const AMBR = 'DS-0298'

type Db = Pick<PoolClient, 'query'>

/** The design user's own calls, with the access they have in the app. */
export async function asDesignUser<T>(
  db: Db,
  work: () => Promise<T>,
): Promise<T> {
  await db.query('begin')

  try {
    await db.query('set local role authenticated')
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({
        role: 'authenticated',
        sub: DESIGN_USER,
        workspace_id: WORKSPACE,
      }),
    ])
    const result = await work()
    await db.query('commit')

    return result
  } catch (error) {
    await db.query('rollback')
    throw error
  }
}

/** A published pipeline with one run started on the Ambr readings. */
export async function startedRun(
  name: string,
  steps: unknown[],
  saveAs?: string,
) {
  return withAdminDb(async (db) => {
    const { rows: found } = await db.query<{
      version: string
      dataset: string
      schema: string
    }>(
      `select v.id as version, d.id as dataset, d.schema_version_id as schema
         from api.datasets d join api.dataset_versions v on v.dataset_id = d.id
        where d.display_id = $1 order by v.created_at desc limit 1`,
      [AMBR],
    )
    const ambr = found[0]!

    const { pipeline, version } = await asDesignUser(db, async () => {
      const definition = await db.query<{ id: string }>(
        'select id from api.create_pipeline_definition($1, $2, $3)',
        [WORKSPACE, `answers_${Date.now().toString(36)}`, name],
      )
      const pipeline = definition.rows[0]!.id
      const created = await db.query<{ id: string }>(
        'select id from api.create_pipeline_definition_version($1, $2, $3::jsonb)',
        [
          WORKSPACE,
          pipeline,
          JSON.stringify({
            configVersion: 2,
            mode: 'standard',
            parameters: [],
            inputs: [
              { name: 'readings', required: true, datasetId: ambr.dataset },
            ],
            steps,
            output: saveAs
              ? {
                  mode: 'create',
                  schemaVersionId: ambr.schema,
                  datasetName: saveAs,
                  datasetLabel: saveAs,
                }
              : { mode: 'none', datasetLabel: name },
          }),
        ],
      )

      return { pipeline, version: created.rows[0]!.id }
    })

    // Asking for and giving approval has its own journey (RUN-01).
    await db.query(
      `update api.pipeline_definition_versions
          set lifecycle = 'published', published_at = now() where id = $1`,
      [version],
    )
    const run = await asDesignUser(db, () =>
      db.query<{ id: string }>(
        `select id from api.start_pipeline_run(
           $1, $2, 'manual', '{}'::jsonb, $3::jsonb)`,
        [WORKSPACE, version, JSON.stringify({ readings: ambr.version })],
      ),
    )

    return { pipeline, version, run: run.rows[0]!.id }
  })
}

const runNow = (run: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<{
      status: string
      saved: number
      error: string | null
    }>(
      `select r.status, r.error_message as error,
              (select count(*)::int from api.pipeline_run_outputs o
                where o.run_id = r.id) as saved
         from api.pipeline_runs r where r.id = $1`,
      [run],
    )

    return rows[0]!
  })

/** Waits for a run to settle; a wrong ending shows the run's own error. */
export const settlesAs = (run: string, status: string, saved: number) =>
  expect
    .poll(() => runNow(run), { timeout: 45_000 })
    .toEqual({
      status,
      saved,
      error: ['failed', 'cancelled'].includes(status)
        ? expect.any(String)
        : null,
    })
