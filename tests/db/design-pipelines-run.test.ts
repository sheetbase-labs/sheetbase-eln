import { drizzle } from 'drizzle-orm/node-postgres'
import { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import * as schema from '#/db/schema'
import {
  DESIGN_USER_IDS,
  DESIGN_WORKSPACE_IDS,
  designSteps,
} from '#/db/seed/design'
import {
  resumePipelineRun,
  runPipelineExecution,
} from '#/lib/pipeline-execute.server'
import type { PipelineExecuteDeps } from '#/lib/pipeline-execute.server'
import {
  connectTestSandbox,
  migratorUrl,
  prepareTestDatabase,
  setActorJwt,
  testDatabaseName,
} from './helpers'
import { publishPipelineVersion } from './support/publish-pipeline'

const WS = DESIGN_WORKSPACE_IDS.processDevelopment
const GARETH = DESIGN_USER_IDS.gareth

/** Rows each demo pipeline saves from the demo's own data. */
const SAVED_ROWS = {
  ambr_250_daily_import_check: 4,
  aex_screen_summary: 8,
  clarification_step_yield: 9,
  filtration_pressure_check: 3,
  full_empty_ratio_from_auc: 30,
  hek293_viability_trend: 48,
  plate_reader_pr_01_export: 20,
  tff_flux_decay_fit: 27,
  weekly_viability_summary: 2,
}

let migrator: Client
let actor: Client
let conn: Client
let deps: PipelineExecuteDeps

beforeAll(async () => {
  const prepared = await prepareTestDatabase()
  migrator = prepared.migrator

  const db = drizzle(migratorUrl(), { schema })

  try {
    const last = designSteps.findIndex((step) => step.name === 'design pipelines')

    for (const [index, step] of designSteps.entries())
      if (
        index <= last ||
        ['design work items', 'design pipeline runs'].includes(step.name)
      )
        await step.run(db)
  } finally {
    await db.$client.end()
  }

  actor = await prepared.asRole('authenticator')
  await actor.query('set role authenticated')
  await setActorJwt(actor, GARETH, WS)

  const url = new URL(process.env.DATABASE_URL!)
  url.pathname = `/${testDatabaseName()}`
  conn = new Client({ connectionString: url.toString() })
  await conn.connect()

  deps = {
    getSession: async () => ({ user: { id: GARETH } }),
    connect: async () => ({
      query: async (text, values = []) => conn.query(text, values),
      begin: () => conn.query('BEGIN').then(() => undefined),
      commit: () => conn.query('COMMIT').then(() => undefined),
      rollback: () => conn.query('ROLLBACK').then(() => undefined),
      end: () => Promise.resolve(),
    }),
    sandbox: connectTestSandbox,
  }
}, 240_000)

afterAll(async () => {
  await conn?.end()
  await actor?.end()
})

describe('the demo pipelines', () => {
  it('covers every seeded pipeline', async () => {
    const { rows } = await migrator.query<{ key: string }>(
      'select key from api.pipeline_definitions where workspace_id = $1 order by key',
      [WS],
    )

    expect(rows.map((row) => row.key)).toEqual(Object.keys(SAVED_ROWS).sort())
  })

  it.each(Object.entries(SAVED_ROWS))(
    'runs %s on the dataset it names and saves %i rows',
    async (key, savedRows) => {
      const { rows } = await migrator.query<{
        id: string
        lifecycle: string
        input: string
        input_version: string
      }>(
        `select v.id, v.lifecycle, i.value->>'name' as input,
                (select dv.id from api.dataset_versions dv
                  where dv.dataset_id = (i.value->>'datasetId')::uuid
                  order by dv.created_at desc limit 1) as input_version
           from api.pipeline_definitions d
           join api.pipeline_definition_versions v on v.definition_id = d.id
           cross join lateral jsonb_array_elements(v.configuration->'inputs') i
          where d.workspace_id = $1 and d.key = $2
          order by v.lifecycle = 'published' desc
          limit 1`,
        [WS, key],
      )

      const version = rows[0]

      if (version.lifecycle === 'draft')
        await publishPipelineVersion(actor, WS, version.id)

      const started = await actor.query<{ id: string; status: string }>(
        "select id, status from api.start_pipeline_run($1,$2,'manual','{}',$3::jsonb)",
        [
          WS,
          version.id,
          JSON.stringify({ [version.input]: version.input_version }),
        ],
      )

      const run = started.rows[0]

      // A finished run here would be a seeded one handed back unread.
      expect(run.status).toBe('running')

      let report = await runPipelineExecution(GARETH, run.id, deps)

      if (report.run?.status === 'waiting')
        report = await resumePipelineRun(
          GARETH,
          run.id,
          { decision: 'confirm', values: { unit: 'g/L' } },
          deps,
        )

      expect(report, JSON.stringify(report)).toMatchObject({
        ok: true,
        run: { status: 'succeeded', result: { rowCount: savedRows } },
      })

      const saved = await migrator.query(
        `select count(*)::int as n from api.dataset_rows r
           join api.pipeline_run_outputs o on o.dataset_id = r.dataset_id
          where o.run_id = $1`,
        [run.id],
      )

      expect(saved.rows[0].n).toBe(savedRows)
    },
    60_000,
  )
})
