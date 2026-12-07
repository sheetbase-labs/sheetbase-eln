import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'

config({ path: ['.env.local', '.env'] })

const DATASET = '00000000-0000-4000-8000-000000000380'
const DISPLAY_ID = 'DS-0298'
const NAME = 'Ambr 250 daily readings, AMB-25-118'
const USER = '00000000-0000-4000-8000-000000000310'
const WORKSPACE = '00000000-0000-4000-8000-000000000300'
const ROWS_PAGE_SIZE = 100

test.use({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 })

interface DatasetSummaryWire {
  id: string
  display_id: string | null
  name: string
  model: string | null
  row_count: string | number
  issue_count: string | number
  out_of_range_count: string | number
  missing_unit_count: string | number
  review_state: 'locked' | 'in_review' | null
}

interface DatasetVersionWire {
  id: string
  label: string
  rowCount: number
}

interface RowWire {
  rowId: string
  values: Record<string, unknown>
}

interface RowsWire {
  schemaVersionId: string
  totalCount: number
  rows: RowWire[]
}

function headerPattern(label: string): RegExp {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp('^' + escaped + '( \\(unit\\?\\))?$')
}

interface FieldWire {
  field_id: string
  label: string
}

let admin: Client
let summary: DatasetSummaryWire
let snapshot: DatasetVersionWire
let fields: FieldWire[] = []
let rows: RowWire[] = []
let totalCount = 0

function cellText(value: unknown): string {
  if (value == null) return '—'

  return String(value).replace(/^(\d{2}:\d{2}):00$/, '$1')
}

test.beforeAll(async () => {
  admin = new Client({ connectionString: process.env.DATABASE_URL })
  await admin.connect()
  await admin.query('SET ROLE authenticated')
  await admin.query(`SELECT set_config('request.jwt.claims',$1,false)`, [
    JSON.stringify({
      role: 'authenticated',
      sub: USER,
      workspace_id: WORKSPACE,
    }),
  ])

  const summaries = await admin.query<DatasetSummaryWire>(
    `select * from api.dataset_list_summary()`,
  )
  const row = summaries.rows.find((candidate) => candidate.id === DATASET)
  if (!row) {
    throw new Error(
      `Design seed is missing ${DISPLAY_ID} in workspace ${WORKSPACE}. Run pnpm db:fresh --design.`,
    )
  }
  summary = row

  const versions = await admin.query<{ result: DatasetVersionWire[] }>(
    `select api.dataset_version_list($1) result`,
    [DATASET],
  )
  const newest = versions.rows[0]?.result?.at(0)
  if (!newest) {
    throw new Error(
      `Design seed is missing a snapshot for ${DISPLAY_ID}. Run pnpm db:fresh --design.`,
    )
  }
  snapshot = newest

  const payload = await admin.query<{ result: RowsWire }>(
    `select api.query_dataset_version_rows($1,$2,0) result`,
    [snapshot.id, ROWS_PAGE_SIZE],
  )
  totalCount = payload.rows[0].result.totalCount
  rows = payload.rows[0].result.rows

  const schemaFields = await admin.query<FieldWire>(
    `select field_id, label from api.dataset_schema_version_fields
      where schema_version_id = $1 order by display_order`,
    [payload.rows[0].result.schemaVersionId],
  )
  fields = schemaFields.rows

  await admin.query('RESET ROLE')
})

test.afterAll(async () => {
  await admin.end()
})

test.describe('DATA-007 dataset surfaces', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsDesignUser(page, USER)
  })

  test('the registry lists the dataset, its search narrows the list, and a row opens the record page', async ({
    page,
  }) => {
    await page.goto('/datasets')
    await expect(page.getByRole('heading', { name: 'Datasets' })).toBeVisible({
      timeout: 15_000,
    })

    const lists = page.getByRole('navigation', { name: 'Dataset lists' })
    await expect(lists.getByRole('link', { name: /^All/ })).toBeVisible()
    await expect(lists.getByRole('link', { name: /^Mine/ })).toBeVisible()
    await expect(lists.getByRole('link', { name: /^Has issues/ })).toBeVisible()
    await expect(lists.getByRole('link', { name: /^Locked/ })).toBeVisible()

    const table = page.getByRole('table', { name: 'Datasets' })
    // The table can re-render while the list loads, so read the headers
    // until they settle rather than once.
    await expect
      .poll(async () =>
        (await table.getByRole('columnheader').allTextContents()).slice(0, 5),
      )
      .toEqual(['ID', 'Name', 'Model', 'Experiment', 'Rows'])

    const row = table.getByRole('row').filter({ hasText: DISPLAY_ID })
    await expect(row).toHaveCount(1)
    await expect(row.getByRole('cell', { name: DISPLAY_ID })).toBeVisible()
    await expect(
      row.getByRole('link', { name: NAME, exact: true }),
    ).toBeVisible()
    await expect(
      row.getByRole('cell', { name: summary.model ?? '', exact: true }),
    ).toBeVisible()
    await expect(
      row.getByRole('cell', { name: String(summary.row_count), exact: true }),
    ).toBeVisible()

    const allRows = await table.getByRole('row').count()
    expect(allRows).toBeGreaterThan(2)
    const search = page.getByLabel('Search datasets')
    await search.fill('Ambr 250 daily')
    await expect(table.getByRole('row')).toHaveCount(2)
    await expect(row).toBeVisible()

    await search.fill('no-dataset-matches-this')
    await expect(page.getByRole('status')).toContainText(
      'No datasets match “no-dataset-matches-this”',
    )
    await search.fill('')
    await expect(table.getByRole('row')).toHaveCount(allRows)

    await row.getByRole('link', { name: NAME, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/datasets/${DATASET}$`))
    await expect(
      page.getByRole('heading', { name: NAME, level: 1 }),
    ).toBeVisible({ timeout: 15_000 })
    const sections = page.getByRole('navigation', { name: 'Dataset sections' })
    for (const label of [
      'Overview',
      'Data',
      'Snapshots',
      'Compare',
      'Imports',
      'Used by',
      'History',
    ]) {
      await expect(
        sections.getByRole('link', { name: new RegExp(`^${label}`) }),
      ).toBeVisible()
    }
  })

  test('the Data tab explores the snapshot: schema columns, its rows, row search, and a view that reloads', async ({
    page,
  }) => {
    await page.goto(`/datasets/${DISPLAY_ID}/rows`)
    await expect(
      page.getByRole('heading', { name: NAME, level: 1 }),
    ).toBeVisible({ timeout: 15_000 })

    await expect(
      page.getByText(`Snapshot ${snapshot.label} · read-only`),
    ).toBeVisible()

    const grid = page
      .getByRole('table')
      .filter({ has: page.getByRole('columnheader', { name: 'Row' }) })
    await expect(grid.getByRole('columnheader')).toHaveText([
      'Row',

      ...fields.map((field) => headerPattern(field.label)),
    ])

    const first = rows[0]
    const firstRowCells = grid.getByRole('row').nth(1).getByRole('cell')
    for (const [index, field] of fields.entries()) {
      await expect(firstRowCells.nth(index + 1)).toHaveText(
        cellText(first.values[field.field_id]),
      )
    }
    await expect(
      page.getByText(`Showing ${rows.length} of ${totalCount} rows`),
    ).toBeVisible()

    const details = page.getByLabel('Row details')
    await expect(details).toContainText('Row 1')
    await expect(details).toContainText(
      cellText(first.values[fields[0].field_id]),
    )

    const query = cellText(first.values[fields[0].field_id])
    const matching = rows.filter((candidate) =>
      Object.values(candidate.values).some((value) =>
        String(value).toLowerCase().includes(query.toLowerCase()),
      ),
    ).length
    expect(matching).toBeGreaterThan(0)
    await page.getByLabel('Search rows').fill(query)
    await expect(
      page.getByText(`Showing ${matching} of ${totalCount} rows`),
    ).toBeVisible()

    await expect(page).toHaveURL((url) => url.searchParams.get('q') === query)
    await page.reload()
    await expect(page.getByLabel('Search rows')).toHaveValue(query)
    await expect(
      page.getByText(`Showing ${matching} of ${totalCount} rows`),
    ).toBeVisible()

    await page.getByLabel('Search rows').fill('')
    await expect(
      page.getByText(`Showing ${rows.length} of ${totalCount} rows`),
    ).toBeVisible()
    const secondRow = grid.getByRole('row').nth(2)
    await secondRow.click()
    await expect(page).toHaveURL(
      (url) => url.searchParams.get('row') === rows[1].rowId,
    )
    await expect(page.getByLabel('Row details')).toContainText('Row 2')
  })
})
