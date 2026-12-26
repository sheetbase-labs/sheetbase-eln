import { expect, test } from 'playwright/test'

import { open, signIn, uniqueName, withAdminDb } from './helpers'
import {
  AMBR,
  WORKSPACE,
  asDesignUser,
  settlesAs,
  startedRun,
} from './started-run'

test.setTimeout(240_000)

test.use({ viewport: { width: 1440, height: 1000 } })

// Both tests turn the workspace's open tables on and off, so they share a file:
// files run side by side, tests in one file take turns.

// Runs on the production build, which is where the Parquet engine once could
// not find its wasm file and every table failed to write.
test('a steward switches open tables on and the built app writes them', async ({
  page,
}) => {
  await signIn(page)
  await open(page, '/settings/workspace/open-data')

  await page.getByLabel('Write open tables').click()

  await expect
    .poll(
      () =>
        withAdminDb(
          async (db) =>
            (
              await db.query<{ ready: string; failed: string }>(
                `select count(*) filter (where status = 'ready')::text as ready,
                        count(*) filter (where status = 'failed')::text as failed
                   from api.lake_tables where workspace_id = $1`,
                [WORKSPACE],
              )
            ).rows[0],
        ),
      { timeout: 180_000, intervals: [5_000] },
    )
    .toMatchObject({ failed: '0', ready: expect.stringMatching(/^[1-9]/) })

  // A written table has Iceberg metadata a reader can follow. A table is
  // marked ready when its data is written; the metadata is published a moment
  // later, so wait for it rather than reading once.
  await expect
    .poll(
      async () =>
        Number(
          await withAdminDb(
            async (db) =>
              (
                await db.query<{ n: string }>(
                  `select count(*)::text as n from api.lake_tables
                    where workspace_id = $1 and status = 'ready' and iceberg_metadata is not null`,
                  [WORKSPACE],
                )
              ).rows[0].n,
          ),
        ),
      { timeout: 60_000, intervals: [2_000] },
    )
    .toBeGreaterThan(0)

  await open(page, '/settings/workspace/open-data')
  await expect(page.getByText('No tables yet')).toBeHidden()

  // Leave the shared workspace as it was found.
  await page.getByLabel('Write open tables').click()
  await expect
    .poll(() =>
      withAdminDb(
        async (db) =>
          (
            await db.query<{ enabled: boolean }>(
              `select coalesce((integration_settings->'lake'->>'enabled')::boolean, false) as enabled
                 from api.workspace_settings where workspace_id = $1`,
              [WORKSPACE],
            )
          ).rows[0]?.enabled,
      ),
    )
    .toBe(false)
})

test('RUN-07 a lakehouse step reads an open table in the built app', async ({
  page,
}) => {
  await signIn(page)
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
