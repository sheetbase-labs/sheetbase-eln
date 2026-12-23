import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createExperiment,
  createProject,
  createUser,
  createWorkspace,
  signInAs,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

/**
 * A titre column with results below the detection limit stays a number column.
 * The values are kept as typed, the chart counts them and says how, and saving
 * the sheet as a dataset keeps each number and its sign.
 */
test.setTimeout(240_000)
test.use({ viewport: { width: 1280, height: 900 } })

const RESULTS = [
  ['Sample', 'Titre', 'Viability'],
  ['A', '12.5', '95'],
  ['B', '<LOD', '93'],
  ['C', '<0.50', '90'],
  ['D', '3', '88'],
]

async function pasteFromSpreadsheet(page: Page, rows: string[][]) {
  const text = rows.map((row) => row.join('\t')).join('\n')
  await page.evaluate((payload) => {
    const data = new DataTransfer()
    data.setData('text/plain', payload)
    ;(document.activeElement ?? document.body).dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    )
  }, text)
}

test('LOD-01 results below the detection limit are kept, charted with a note, and saved as number plus sign', async ({
  page,
}) => {
  const user = await createUser('Limit Lena')
  await createWorkspace(user, 'Lena Labs', { setUp: true })
  await signInAs(page, user)

  const projectPath = await createProject(page, uniqueName('Limit project'))
  const experimentId = await createExperiment(
    page,
    projectPath,
    uniqueName('Titre limits'),
  )
  await waitForHydration(page)

  await page.locator('.ProseMirror').first().click()
  await page.keyboard.type('/sheet')
  await page.keyboard.press('Enter')
  await page
    .getByText(/New run/)
    .first()
    .click()
  await pasteFromSpreadsheet(page, RESULTS)
  await expect(page.getByText(/Pasted 4 rows/)).toBeVisible()

  // 1. Stored as typed: the column holds the text, nothing is rounded or dropped.
  await expect
    .poll(async () => {
      const stored = await withAdminDb((db) =>
        db.query<{
          state: { localValues: Record<string, Record<string, unknown>> }
        }>(
          `select state from api.sheet_instances where notebook_record_id = $1`,
          [experimentId],
        ),
      )

      return stored.rows
        .flatMap((row) => Object.values(row.state.localValues))
        .flatMap((cells) => Object.values(cells))
        .map(String)
        .filter((value) => /^[<\d]/.test(value) && !/^9\d$|^88$/.test(value))
        .sort()
    })
    .toEqual(['12.5', '3', '<0.50', '<LOD'])

  // 1b. Setting the column to a number type keeps the limits as typed.
  await page.getByRole('columnheader', { name: /Titre/ }).click({
    button: 'right',
  })
  await page.getByText('Type and unit…').click()
  const typing = page.getByRole('dialog')
  await typing.getByLabel('Type').selectOption('decimal')
  await typing.locator('input').last().fill('ng/mL')
  await typing.getByRole('button', { name: 'Save' }).click()

  await expect
    .poll(async () => {
      const stored = await withAdminDb((db) =>
        db.query<{
          state: { localFields: Array<{ label: string; logicalType: string }> }
        }>(
          `select state from api.sheet_instances where notebook_record_id = $1`,
          [experimentId],
        ),
      )

      return stored.rows[0]?.state.localFields.find(
        (field) => field.label === 'Titre',
      )?.logicalType
    })
    .toBe('decimal')

  const kept = await withAdminDb((db) =>
    db.query<{
      state: { localValues: Record<string, Record<string, unknown>> }
    }>(`select state from api.sheet_instances where notebook_record_id = $1`, [
      experimentId,
    ]),
  )

  expect(JSON.stringify(kept.rows[0]?.state.localValues)).toContain('"<LOD"')

  // 2. A chart of the sheet counts the limits and says how.
  await page.getByRole('button', { name: 'Add text below' }).click()
  await expect(
    page.getByRole('textbox', { name: 'Text content' }),
  ).toBeFocused()
  await page.keyboard.type('/chart')
  await page.getByRole('option', { name: /Chart a sheet/ }).click()
  const source = page.getByLabel('Dataset', { exact: true })
  await expect(source).toBeVisible({ timeout: 30_000 })

  const sheetOption = page
    .getByRole('dialog')
    .last()
    .getByRole('option', { name: /Sheet:/ })
    .first()

  await expect(async () => {
    if (!(await sheetOption.isVisible())) await source.click({ timeout: 3_000 })
    await sheetOption.click({ timeout: 3_000 })
  }).toPass({ timeout: 60_000 })

  await expect(
    page.getByText(/2 of 4 Titre results are at a limit/),
  ).toBeVisible({ timeout: 30_000 })

  await expect(page.getByText(/no numeric x\/y points/i)).toHaveCount(0)

  await page.getByLabel('Chart title').fill('Titre by viability')
  await page.getByLabel('Chart title').blur()

  // 3. Saved as a dataset: Titre is a number column and its sign sits beside it.
  await page.getByRole('button', { name: 'More sheet tools' }).click()
  await page.getByRole('menuitem', { name: /save as dataset/i }).click()
  await expect(page).toHaveURL(/\/analysis\/new\?.*dataset=[0-9a-f-]{36}/, {
    timeout: 60_000,
  })

  const datasetId = new URL(page.url()).searchParams.get('dataset') ?? ''

  const stored = await withAdminDb((db) =>
    db.query<{ label: string; logical_type: string }>(
      `select f.label, f.logical_type
         from api.datasets d
         join api.dataset_schema_version_fields f
           on f.schema_version_id = d.schema_version_id
        where d.id = $1
        order by f.label`,
      [datasetId],
    ),
  )

  expect(stored.rows.filter((row) => row.label.startsWith('Titre'))).toEqual([
    { label: 'Titre', logical_type: 'decimal' },
    { label: 'Titre limit', logical_type: 'text' },
  ])

  const values = await withAdminDb((db) =>
    db.query<{ label: string; text_value: string | null; n: string | null }>(
      `select f.label, v.text_value, v.numeric_value::text as n
         from api.dataset_rows r
         join api.dataset_row_values v on v.row_id = r.id
         join api.dataset_schema_version_fields f
           on f.field_id = v.field_id
          and f.schema_version_id = (select schema_version_id from api.datasets where id = $1)
        where r.dataset_id = $1 and f.label like 'Titre%'`,
      [datasetId],
    ),
  )

  const numbers = values.rows
    .filter((row) => row.label === 'Titre')
    .map((row) => Number(row.n))
    .sort((a, b) => a - b)

  expect(numbers).toEqual([0.5, 3, 12.5])

  expect(
    values.rows
      .filter((row) => row.label === 'Titre limit')
      .map((row) => row.text_value)
      .sort(),
  ).toEqual(['<', '<LOD'])
})
