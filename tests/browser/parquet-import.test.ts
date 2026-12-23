import { config } from 'dotenv'
import { Client } from 'pg'
import * as arrow from 'apache-arrow'
import * as parquet from 'parquet-wasm/node'
import { expect, test } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'
import { pickRecord } from './journeys/helpers'

config({ path: ['.env.local', '.env'] })

const DESIGN_USER = '00000000-0000-4000-8000-000000000310'
const DATASET = '00000000-0000-4000-8000-00000000038a'
const UNIT = '×10¹⁰ vg/mL'

/** A small Parquet file whose titre column carries its unit in the column metadata. */
function weightsFile(samples: string[]): Buffer {
  const fields = [
    new arrow.Field('Sample', new arrow.Utf8(), true),
    new arrow.Field('Well', new arrow.Utf8(), true),
    new arrow.Field('Dilution', new arrow.Float64(), true),
    new arrow.Field(
      'Capsid titre',
      new arrow.Float64(),
      true,
      new Map([['sheetbase.unit', UNIT]]),
    ),
    new arrow.Field('Note', new arrow.Utf8(), true),
  ]

  const columns = [
    samples,
    samples.map((_, i) => `A${i + 1}`),
    samples.map((_, i) => 100 * 2 ** i),
    samples.map((_, i) => i + 1.5),
    samples.map((_, i) => `row ${i + 1}`),
  ]

  const schema = new arrow.Schema(fields)

  const data = arrow.makeData({
    type: new arrow.Struct(fields),
    length: samples.length,
    children: columns.map(
      (values, i) => arrow.vectorFromArray(values, fields[i]?.type).data[0],
    ),
  })

  const table = new arrow.Table(schema, new arrow.RecordBatch(schema, data))

  return Buffer.from(
    parquet.writeParquet(
      parquet.Table.fromIPCStream(arrow.tableToIPC(table, 'stream')),
    ),
  )
}

async function openWithFile(
  page: import('playwright/test').Page,
  buffer: Buffer,
) {
  await page.goto('/import')
  await pickRecord(page, page.getByLabel('Import into dataset'), {
    id: DATASET,
  })
  await page.getByLabel('Laboratory file').setInputFiles({
    name: 'weights.parquet',
    mimeType: 'application/octet-stream',
    buffer,
  })
}

test.describe('Parquet import', () => {
  test.describe.configure({ mode: 'serial', timeout: 120_000 })

  let admin: Client

  test.beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL })
    await admin.connect()
  })

  test.afterAll(async () => {
    await admin.end()
  })

  test.beforeEach(async ({ page }) => {
    await signInAsDesignUser(page, DESIGN_USER)
  })

  async function rowCount(): Promise<number> {
    const result = await admin.query<{ n: string }>(
      'select count(*) n from api.dataset_rows where dataset_id = $1',
      [DATASET],
    )

    return Number(result.rows[0]?.n)
  }

  test('a Parquet file lands with its unit and its sample links checked', async ({
    page,
  }) => {
    const before = await rowCount()
    const started = (
      await admin.query<{ t: Date }>('select clock_timestamp() t')
    ).rows[0]?.t

    await openWithFile(
      page,
      weightsFile(['SMP-2231', 'SMP-2232', 'SMP-2233', 'SMP-2234']),
    )
    await expect(page.getByText('4 data rows in Parquet')).toBeVisible()
    // The unit came from the file, not from anyone typing it.
    await expect(page.getByText(`Capsid titre (${UNIT})`).first()).toBeVisible()
    await page.getByRole('button', { name: 'Import 4 rows' }).click()
    await expect(page.getByText('This import is committed')).toBeVisible({
      timeout: 60_000,
    })

    expect(await rowCount()).toBe(before + 4)

    const stored = await admin.query<{ identifier: string; titre: string }>(
      `select rec.identifier, t.numeric_value::text titre
         from api.dataset_rows r
         join api.dataset_row_values s on s.row_id = r.id
         join api.dataset_schema_version_fields sf on sf.field_id = s.field_id and sf.key = 'sample'
         join api.records rec on rec.id = s.reference_id
         join api.dataset_row_values t on t.row_id = r.id
         join api.dataset_schema_version_fields tf on tf.field_id = t.field_id and tf.key = 'capsid_titre'
        where r.dataset_id = $1 and r.created_at >= $2
        order by rec.identifier`,
      [DATASET, started],
    )

    expect(
      stored.rows.map((row) => [row.identifier, Number(row.titre)]),
    ).toEqual([
      ['SMP-2231', 1.5],
      ['SMP-2232', 2.5],
      ['SMP-2233', 3.5],
      ['SMP-2234', 4.5],
    ])

    const receipt = await admin.query<{ status: string; unit_kept: boolean }>(
      `select status, mapping::text like '%vg/mL%' unit_kept
         from api.dataset_imports where dataset_id = $1 order by created_at desc limit 1`,
      [DATASET],
    )

    expect(receipt.rows[0]).toEqual({ status: 'committed', unit_kept: true })
  })

  test('a link that is not a record is explained and nothing is imported', async ({
    page,
  }) => {
    const before = await rowCount()

    await openWithFile(
      page,
      weightsFile(['SMP-2231', 'SMP-2232', 'SMP-2233', 'SMP-9999']),
    )
    await expect(
      page.getByText(
        'Row 4: Sample: SMP-9999 is not a record you can link to in this workspace.',
      ),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Import 0 rows' }),
    ).toBeDisabled()
    expect(await rowCount()).toBe(before)
  })
})
