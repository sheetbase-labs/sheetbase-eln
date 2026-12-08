import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createExperiment,
  createProject,
  createUser,
  createWorkspace,
  open,
  signInAs,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

/**
 * Data pasted into a notebook sheet can be charted two ways: straight from the
 * sheet (no dataset needed) or after saving the sheet as a dataset. Both are
 * checked against what the person sees and what is stored.
 */
test.setTimeout(240_000)
test.use({ viewport: { width: 1280, height: 900 } })

const RESULTS = [
  ['Sample', 'Titre', 'Viability'],
  ['A', '1.2', '95'],
  ['B', '2.4', '93'],
  ['C', '3.1', '90'],
  ['D', '3.9', '88'],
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

test('CHART-SHEET-01 a chart plots a notebook sheet directly, and the sheet can become a dataset', async ({
  page,
}) => {
  const user = await createUser('Chart Chloe')
  await createWorkspace(user, 'Chloe Labs', { setUp: true })
  await signInAs(page, user)

  const projectPath = await createProject(page, uniqueName('Chart project'))
  const experimentId = await createExperiment(
    page,
    projectPath,
    uniqueName('Titre chart'),
  )
  await waitForHydration(page)

  // A sheet with pasted results.
  await page.locator('.ProseMirror').first().click()
  await page.keyboard.type('/sheet')
  await page.keyboard.press('Enter')
  await page
    .getByText(/New run/)
    .first()
    .click()
  await pasteFromSpreadsheet(page, RESULTS)
  await expect(page.getByText(/Pasted 4 rows/)).toBeVisible()

  // The paste has reached the database before a chart looks for the sheet.
  await expect
    .poll(async () => {
      const stored = await withAdminDb((db) =>
        db.query<{ rows: number }>(
          `select coalesce(sum((select count(*) from jsonb_object_keys(state->'localValues'))), 0)::int as rows
             from api.sheet_instances where notebook_record_id = $1`,
          [experimentId],
        ),
      )

      return stored.rows[0]?.rows
    })
    .toBe(4)

  // 1. A chart block reads the sheet without any dataset.
  await page.getByRole('button', { name: 'Add text below' }).click()
  await expect(
    page.getByRole('textbox', { name: 'Text content' }),
  ).toBeFocused()
  await page.keyboard.type('/chart')
  await page.getByRole('option', { name: /Chart a sheet/ }).click()
  const source = page.getByLabel('Dataset', { exact: true })
  await expect(source).toBeVisible({ timeout: 30_000 })

  // The picker can close under the first click while the block is still
  // settling, so open it again until the sheet is offered.
  const sheetOption = page
    .getByRole('dialog')
    .last()
    .getByRole('option', { name: /Sheet:/ })
    .first()

  await expect(async () => {
    if (!(await sheetOption.isVisible())) await source.click({ timeout: 3_000 })
    await sheetOption.click({ timeout: 3_000 })
  }).toPass({ timeout: 60_000 })

  await page.getByLabel('Chart title').fill('Titre by viability')
  await page.getByLabel('Chart title').blur()

  await expect(
    page.getByRole('button', { name: 'Freeze snapshot' }),
  ).toHaveCount(0)

  await expect
    .poll(
      async () => {
        const stored = await withAdminDb((db) =>
          db.query<{ kind: string | null; count: number }>(
            `select payload->'spec'->'datasets'->0->>'sourceKind' as kind, count(*)::int
               from api.blocks
              where record_id = $1 and type = 'chart'
              group by 1`,
            [experimentId],
          ),
        )

        return stored.rows[0]?.kind ?? null
      },
      { timeout: 30_000 },
    )
    .toBe('sheet')

  // The preview draws the sheet's data rather than asking for a source.
  await expect(page.getByText(/select a dataset/i)).toHaveCount(0)

  await expect(page.getByText(/no numeric x\/y points/i)).toHaveCount(0)

  // 2. The same sheet saved as a dataset keeps its rows.
  await page.getByRole('button', { name: 'More sheet tools' }).click()
  await page.getByRole('menuitem', { name: /save as dataset/i }).click()
  await expect(page).toHaveURL(/\/analysis\/new\?.*dataset=[0-9a-f-]{36}/, {
    timeout: 60_000,
  })

  // The studio opens on a readable chart, in plain words.
  await expect(
    page.getByRole('button', { name: 'Hide chart options' }),
  ).toBeVisible({ timeout: 30_000 })

  await expect(page.getByText(/encodings/i)).toHaveCount(0)

  const datasetId = new URL(page.url()).searchParams.get('dataset') ?? ''

  const rows = await withAdminDb((db) =>
    db.query<{ n: number }>(
      `select count(*)::int as n from api.dataset_rows where dataset_id = $1`,
      [datasetId],
    ),
  )

  expect(rows.rows[0]?.n).toBe(4)
})
