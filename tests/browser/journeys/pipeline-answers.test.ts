import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'
import type { PoolClient } from 'pg'

import {
  DESIGN_USER,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

// What a person does with a run that needs them: answers its question each of
// the three ways, starts a stopped one again, and finds what broke in a failed
// one. Each checks what was saved, not only what the page says.

test.setTimeout(120_000)
test.use({ viewport: { width: 1440, height: 1000 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

const WORKSPACE = '00000000-0000-4000-8000-000000000300'
const AMBR = 'DS-0298'

type Db = Pick<PoolClient, 'query'>

/** The design user's own calls, with the access they have in the app. */
async function asDesignUser<T>(db: Db, work: () => Promise<T>): Promise<T> {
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
async function startedRun(name: string, steps: unknown[], saveAs?: string) {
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
    }>(
      `select r.status,
              (select count(*)::int from api.pipeline_run_outputs o
                where o.run_id = r.id) as saved
         from api.pipeline_runs r where r.id = $1`,
      [run],
    )

    return rows[0]!
  })

const retriesOf = (version: string, run: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<{ status: string }>(
      `select status from api.pipeline_runs
        where definition_version_id = $1 and retry_of_run_id = $2`,
      [version, run],
    )

    return rows
  })

const settlesAs = (run: string, status: string, saved: number) =>
  expect.poll(() => runNow(run), { timeout: 45_000 }).toEqual({ status, saved })

/** The Ambr readings with a high cell density, then a question about them. */
const ASKS = [
  {
    name: 'high_density',
    kind: 'sql',
    statement: 'select * from readings where vcd > 18',
  },
  {
    name: 'look',
    kind: 'ask',
    ask: {
      fields: [
        { key: 'looked', type: 'boolean', label: 'I looked', required: true },
      ],
      askedUserIds: [DESIGN_USER],
      expiresHours: 1,
    },
  },
]

async function openQuestion(page: Page, saveAs: string) {
  const started = await startedRun(saveAs, ASKS, saveAs)
  await settlesAs(started.run, 'waiting', 0)
  await open(page, `/pipelines/${started.pipeline}/runs/${started.run}`)
  await waitForHydration(page)

  return started
}

test('RUN-03 confirming a question saves the rows it showed', async ({
  page,
}) => {
  const name = uniqueName('Confirmed readings')
  const { run } = await openQuestion(page, name)

  await page.getByLabel('I looked').check()
  await page.getByLabel('Reason', { exact: true }).fill('Matches the log')
  await page.getByRole('button', { name: 'Confirm and continue' }).click()

  await settlesAs(run, 'succeeded', 1)
  await expect(page.getByText(name).first()).toBeVisible()
})

test('RUN-04 stopping at a question saves nothing, and the run can be started again', async ({
  page,
}) => {
  const { run, version } = await openQuestion(
    page,
    uniqueName('Stopped readings'),
  )

  await page.getByRole('button', { name: 'Stop run', exact: true }).click()

  await settlesAs(run, 'cancelled', 0)

  await page.getByRole('button', { name: 'Try this run again' }).click()
  await expect
    .poll(() => retriesOf(version, run), { timeout: 45_000 })
    .toEqual([{ status: 'waiting' }])
})

test('RUN-05 skipping a question goes on without the answer', async ({
  page,
}) => {
  const { run } = await openQuestion(page, uniqueName('Skipped readings'))

  await page.getByLabel('Reason', { exact: true }).fill('Checked on paper')
  await page.getByRole('button', { name: 'Skip this step' }).click()

  await settlesAs(run, 'succeeded', 1)
})

test('RUN-06 a failed run says why, leads to the step to fix and can be run again', async ({
  page,
}) => {
  const { pipeline, version, run } = await startedRun(uniqueName('Divides by zero'), [
    { name: 'all_rows', kind: 'sql', statement: 'select * from readings' },
    {
      name: 'ratio',
      kind: 'sql',
      statement: 'select vcd / (day - day) as ratio from previous',
    },
  ])
  await settlesAs(run, 'failed', 0)
  await open(page, `/pipelines/${pipeline}/runs/${run}`)
  await waitForHydration(page)
  await expect(page.getByText(/division by zero/).first()).toBeVisible()

  // The step that failed, not the one before it.
  await expect(page.getByText(/^SQL · stopped here$/)).toHaveCount(1)
  await expect(page.getByText('SQL', { exact: true })).toHaveCount(1)

  // The same rows would fail the same way, so it sends the person to the SQL.
  await expect(
    page.getByRole('button', { name: 'Try this run again' }),
  ).toBeHidden()
  await page.getByRole('button', { name: 'Edit pipeline' }).click()
  await expect(page).toHaveURL(new RegExp(`/pipelines/${pipeline}/steps`))

  // Run now on the same data is a second attempt, not a refusal.
  await page.getByRole('button', { name: /^More for pipeline/ }).click()
  await page.getByRole('menuitem', { name: 'Run now' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Run', exact: true })
    .click()
  await expect
    .poll(() => retriesOf(version, run), { timeout: 45_000 })
    .toEqual([{ status: 'failed' }])
})

test('RUN-07 a lakehouse step reads an open table in the built app', async ({
  page,
}) => {
  const switches = async (lake: boolean, sql: boolean) =>
    withAdminDb((db) =>
      asDesignUser(db, async () => {
        await db.query('select api.set_lake_settings($1, $2)', [
          WORKSPACE,
          lake,
        ])
        await db.query('select api.set_pipeline_lakehouse_sql($1, $2)', [
          WORKSPACE,
          sql,
        ])
      }),
    )
  const openTable = () =>
    withAdminDb(async (db) => {
      const { rows } = await db.query<{ table_name: string; rows: number }>(
        `select l.table_name, l.row_count::int as rows
           from api.lake_tables l join api.datasets d on l.source_key = d.id::text
          where l.workspace_id = $1 and l.status = 'ready' and l.source_kind = 'dataset'
            and d.display_id = $2`,
        [WORKSPACE, AMBR],
      )

      return rows[0]
    })

  await switches(true, true)

  try {
    await expect.poll(openTable, { timeout: 90_000 }).toBeTruthy()
    const table = (await openTable())!
    const { pipeline, run } = await startedRun(uniqueName('Reads the lake'), [
      {
        name: 'count_rows',
        kind: 'lakehouse',
        statement: `select count(*) as readings_found from ${table.table_name}`,
        lake: { tables: [table.table_name] },
      },
    ])
    await settlesAs(run, 'succeeded', 0)
    await open(page, `/pipelines/${pipeline}/runs/${run}`)
    await expect(
      page.getByRole('cell', { name: String(table.rows), exact: true }),
    ).toBeVisible()
  } finally {
    await switches(false, false)
  }
})
