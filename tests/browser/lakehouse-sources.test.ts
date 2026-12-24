import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'
import { pickRecord } from './journeys/helpers'
import { startFakeTrino } from './support/fake-trino'
import type { FakeTrino } from './support/fake-trino'

config({ path: ['.env.local', '.env'] })

const WORKSPACE = '00000000-0000-4000-8000-000000000300'
const DESIGN_USER = '00000000-0000-4000-8000-000000000310'
const SCHEMA_NAME = 'Bench ELISA reading'

// More rows than the old 1,000-row default, and links, units and numbers that must survive.
const ROWS = Number(process.env.LAKE_ROWS ?? 3000)
const SAMPLES = ['SMP-2231', 'SMP-2232', 'SMP-2233', 'SMP-2234', 'SMP-2235']
const UNIT = '×10¹⁰ vg/mL'

const sample = (i: number) => SAMPLES[i % SAMPLES.length]!
const titre = (i: number) => Math.round(((i % 97) / 10 + 0.5) * 10) / 10
const dilution = (i: number) => 400 * (1 + (i % 3))

const expectedTitreSum = Array.from({ length: ROWS }, (_, i) =>
  titre(i),
).reduce((a, b) => a + b, 0)

test.use({ viewport: { width: 1600, height: 1100 }, deviceScaleFactor: 1 })

let admin: Client
let trino: FakeTrino | null = null

async function cleanUp() {
  await admin.query('set session_replication_role = replica')
  const mine = `select id from api.connectors where workspace_id = '${WORKSPACE}' and key in ('lake-pg', 'lake-trino')`
  await admin.query(
    `delete from api.dataset_imports where connector_run_id in (select id from api.connector_runs where connector_id in (${mine}))`,
  )
  await admin.query(
    `delete from api.connector_run_logs where run_id in (select id from api.connector_runs where connector_id in (${mine}))`,
  )
  await admin.query(
    `delete from api.connector_runs where connector_id in (${mine})`,
  )
  await admin.query(
    `delete from api.connectors where workspace_id = $1 and key in ('lake-pg', 'lake-trino')`,
    [WORKSPACE],
  )
  await admin.query('drop schema if exists lakesrc cascade')

  const datasets = await admin.query<{ id: string }>(
    `select id from api.datasets where workspace_id = $1 and name like 'Lake source %'`,
    [WORKSPACE],
  )

  for (const { id } of datasets.rows) {
    await admin.query(
      `delete from api.dataset_row_values where row_id in (select id from api.dataset_rows where dataset_id = $1)`,
      [id],
    )
    await admin.query(
      `delete from api.dataset_version_values where dataset_version_id in (select id from api.dataset_versions where dataset_id = $1)`,
      [id],
    )
    await admin.query(
      `delete from api.dataset_version_rows where dataset_version_id in (select id from api.dataset_versions where dataset_id = $1)`,
      [id],
    )
    await admin.query(
      `delete from api.dataset_cell_search where dataset_id = $1`,
      [id],
    )
    await admin.query(
      `delete from api.dataset_version_flags where dataset_version_id in (select id from api.dataset_versions where dataset_id = $1)`,
      [id],
    )
    await admin.query(
      `delete from api.dataset_value_flags where dataset_id = $1`,
      [id],
    )
    await admin.query(
      `delete from api.dataset_versions where dataset_id = $1`,
      [id],
    )
    await admin.query(`delete from api.dataset_imports where dataset_id = $1`, [
      id,
    ])
    await admin.query(
      `delete from api.dataset_bulk_commits where dataset_id = $1`,
      [id],
    )
    await admin.query(`delete from api.dataset_rows where dataset_id = $1`, [
      id,
    ])
    await admin.query(`delete from api.datasets where id = $1`, [id])
  }

  await admin.query('reset session_replication_role')
}

test.beforeAll(async () => {
  test.setTimeout(240_000)
  admin = new Client({ connectionString: process.env.DATABASE_URL })
  await admin.connect()
  await cleanUp()
})

test.afterAll(async () => {
  test.setTimeout(240_000)
  await trino?.close()
  await cleanUp()
  await admin.end()
})

async function addConnector(
  key: string,
  name: string,
  configJson: Record<string, unknown>,
) {
  const result = await admin.query<{ id: string }>(
    `insert into api.connectors(workspace_id, key, name, connector_type, direction, config)
     values ($1, $2, $3, 'database', 'inbound', $4) returning id`,
    [WORKSPACE, key, name, JSON.stringify(configJson)],
  )

  return result.rows[0]!.id
}

async function setSecret(page: Page, name: string, value: string) {
  await page.getByPlaceholder('access_key_id').fill(name)
  await page.locator('input[type="password"]').fill(value)
  await page.getByRole('button', { name: 'Set', exact: true }).click()
  await expect(page.locator('.mono', { hasText: name }).first()).toBeVisible()
}

async function importThroughPanel(
  page: Page,
  datasetName: string,
  schemaLabel: string,
  tableLabel: string,
) {
  await page.getByRole('button', { name: 'List schemas' }).click()
  await page
    .locator('select')
    .filter({ has: page.locator('option', { hasText: 'Select a schema' }) })
    .selectOption(schemaLabel)
  await page
    .locator('select')
    .filter({ has: page.locator('option', { hasText: 'Select a table' }) })
    .selectOption({ label: tableLabel })
  await page.getByRole('button', { name: 'Preview (bounded)' }).click()
  await expect(page.getByText(sample(0)).first()).toBeVisible()

  await pickRecord(
    page,
    page
      .getByText('Target dataset structure', { exact: true })
      .locator('..')
      .getByRole('button'),
    new RegExp(SCHEMA_NAME),
  )
  await page.getByPlaceholder('Import — source data').fill(datasetName)
  await page.getByRole('button', { name: 'Import into dataset' }).click()
}

async function expectStored(datasetName: string) {
  const dataset = await admin.query<{ id: string }>(
    `select id from api.datasets where workspace_id = $1 and name = $2`,
    [WORKSPACE, datasetName],
  )
  expect(dataset.rows).toHaveLength(1)
  const id = dataset.rows[0]!.id

  const rows = await admin.query<{ n: string }>(
    `select count(*) n from api.dataset_rows where dataset_id = $1`,
    [id],
  )
  expect(Number(rows.rows[0]!.n)).toBe(ROWS)

  const stats = await admin.query<{
    total: string
    linked: string
    sum: string
    dil: string
  }>(
    `select
       count(*) filter (where f.key = 'capsid_titre') total,
       count(*) filter (where f.key = 'sample' and v.reference_id is not null) linked,
       sum(v.numeric_value) filter (where f.key = 'capsid_titre') sum,
       sum(v.integer_value) filter (where f.key = 'dilution') dil
     from api.dataset_rows r
     join api.dataset_row_values v on v.row_id = r.id
     join api.dataset_schema_version_fields f on f.field_id = v.field_id
     where r.dataset_id = $1`,
    [id],
  )

  expect(Number(stats.rows[0]!.total)).toBe(ROWS)
  expect(Number(stats.rows[0]!.linked)).toBe(ROWS)
  expect(Math.abs(Number(stats.rows[0]!.sum) - expectedTitreSum)).toBeLessThan(
    0.01,
  )

  const links = await admin.query<{ identifier: string; n: string }>(
    `select rec.identifier, count(*) n
       from api.dataset_rows r
       join api.dataset_row_values v on v.row_id = r.id
       join api.dataset_schema_version_fields f on f.field_id = v.field_id and f.key = 'sample'
       join api.records rec on rec.id = v.reference_id
      where r.dataset_id = $1 group by rec.identifier order by rec.identifier`,
    [id],
  )

  expect(links.rows.map((row) => [row.identifier, Number(row.n)])).toEqual(
    SAMPLES.map((s) => [s, ROWS / SAMPLES.length]),
  )
}

test.describe.configure({ mode: 'serial', timeout: 240_000 })

test.describe('Lakehouse data back in', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsDesignUser(page, DESIGN_USER)
  })

  test('a Postgres table of 3,000 rows lands whole, with its unit and links checked', async ({
    page,
  }) => {
    await admin.query('create schema lakesrc')
    await admin.query(
      `create table lakesrc.weights (sample text, well text, dilution int, capsid_titre numeric, note text)`,
    )
    await admin.query(
      `insert into lakesrc.weights
       select 'SMP-223' || (1 + (i % 5)), 'A' || (1 + (i % 12)), 400 * (1 + (i % 3)),
              round(((i % 97) / 10.0 + 0.5)::numeric, 1), null
         from generate_series(0, $1::int - 1) as i`,
      [ROWS],
    )
    await admin.query(
      `comment on column lakesrc.weights.capsid_titre is 'Capsid titre | unit: ${UNIT} | read on the plate reader'`,
    )

    const id = await addConnector('lake-pg', 'Lab source DB', {
      adapter: 'postgres',
      import_rows: ROWS,
      host: '127.0.0.1',
      port: 5432,
      database: 'sheetbase',
      sslMode: 'disable',
      allowedSchemas: ['lakesrc'],
    })

    await page.goto(`/settings/workspace/integrations/${id}`)
    await expect(
      page.getByText('Missing required: username, password.'),
    ).toBeVisible({ timeout: 60_000 })
    await setSecret(page, 'username', process.env.POSTGRES_USER ?? 'sheetbase')
    await setSecret(
      page,
      'password',
      process.env.POSTGRES_PASSWORD ?? 'sheetbase',
    )

    await importThroughPanel(
      page,
      'Lake source Postgres',
      'lakesrc',
      'weights (table)',
    )
    await expect(
      page.getByText(new RegExp(`${ROWS.toLocaleString('en-US')} rows landed`)),
    ).toBeVisible({ timeout: 120_000 })
    await page.screenshot({
      path: 'test-results/lakehouse-postgres-light.png',
      fullPage: true,
    })

    await expectStored('Lake source Postgres')

    const run = await admin.query<{
      status: string
      result: { rowCount?: number }
    }>(
      `select status, result from api.connector_runs where connector_id = $1 order by started_at desc limit 1`,
      [id],
    )
    expect(run.rows[0]!.status).toBe('succeeded')
  })

  test('a lakehouse table read through Trino lands whole, with the unit from its column comment', async ({
    page,
  }) => {
    trino = await startFakeTrino({
      columns: [
        {
          name: 'sample',
          type: 'varchar',
          comment: 'Sample | id of the linked record',
        },
        { name: 'well', type: 'varchar', comment: '' },
        { name: 'dilution', type: 'integer', comment: '' },
        {
          name: 'capsid_titre',
          type: 'double',
          comment: `Capsid titre | unit: ${UNIT} (UCUM 10*10.{vg}/mL) | read on the plate reader`,
        },
        { name: 'note', type: 'varchar', comment: '' },
      ],
      rows: Array.from({ length: ROWS }, (_, i) => [
        sample(i),
        `A${1 + (i % 12)}`,
        dilution(i),
        titre(i),
        null,
      ]),
    })

    const id = await addConnector('lake-trino', 'Phlo lakehouse', {
      adapter: 'trino',
      import_rows: ROWS,
      host: '127.0.0.1',
      port: trino.port,
      catalog: 'iceberg',
      tls: false,
    })

    await page.goto(`/settings/workspace/integrations/${id}`)
    await expect(page.getByText('Missing required: username.')).toBeVisible({
      timeout: 60_000,
    })
    await setSecret(page, 'username', 'sheetbase')

    await importThroughPanel(
      page,
      'Lake source Trino',
      'lab',
      'weights (table)',
    )
    await expect(
      page.getByText(new RegExp(`${ROWS.toLocaleString('en-US')} rows landed`)),
    ).toBeVisible({ timeout: 120_000 })
    await page.screenshot({
      path: 'test-results/lakehouse-trino-light.png',
      fullPage: true,
    })

    await expectStored('Lake source Trino')
    expect(
      trino.statements.some((sql) =>
        /FROM "iceberg"\."lab"\."weights"/.test(sql),
      ),
    ).toBe(true)
  })

  test('a link to a record that is not there is explained and nothing is imported', async ({
    page,
  }) => {
    await admin.query(`create schema if not exists lakesrc`)
    await admin.query(
      `create table lakesrc.weights_bad (sample text, well text, dilution int, capsid_titre numeric)`,
    )
    await admin.query(
      `insert into lakesrc.weights_bad values ('SMP-2231', 'A1', 400, 1.5), ('SMP-9999', 'A2', 400, 2.5), ('SMP-8888', 'A3', 400, 3.5)`,
    )
    await admin.query(
      `comment on column lakesrc.weights_bad.capsid_titre is 'unit: ${UNIT}'`,
    )

    const [{ id }] = (
      await admin.query<{ id: string }>(
        `select id from api.connectors where key = 'lake-pg'`,
      )
    ).rows

    await page.goto(`/settings/workspace/integrations/${id}`)
    await expect(
      page.getByRole('button', { name: 'List schemas' }),
    ).toBeVisible({ timeout: 60_000 })
    await importThroughPanel(
      page,
      'Lake source Broken',
      'lakesrc',
      'weights_bad (table)',
    )

    const failure = page.getByText(/SMP-9999 is not a record you can link to/)
    await expect(failure).toBeVisible({ timeout: 60_000 })
    await expect(page.getByText(/1 other row has problems too/)).toBeVisible()
    await expect(page.getByText(/Nothing was imported/)).toBeVisible()

    const rows = await admin.query<{ n: string }>(
      `select count(*) n from api.dataset_rows r join api.datasets d on d.id = r.dataset_id where d.name = 'Lake source Broken'`,
    )
    expect(Number(rows.rows[0]!.n)).toBe(0)
  })
})
