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
 * A bench scientist's whole turn on a notebook page: write, add a sheet, paste
 * results from a spreadsheet, copy a cell, chart the sheet and send the
 * experiment for review straight from a draft. Each step checks what the
 * scientist sees or what was saved, not only that a control appeared.
 */
test.setTimeout(240_000)

test.use({
  viewport: { width: 1440, height: 900 },
  permissions: ['clipboard-read', 'clipboard-write'],
})

const RESULTS = [
  ['Medium', 'Fold expansion', 'Purity'],
  ['Medium A', '41', '95.2'],
  ['Medium B', '39', '96.6'],
  ['Current medium', '—', '—'],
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

test('NB-BENCH-01 write, sheet, paste, copy, chart and submit from a draft', async ({
  page,
}) => {
  const founder = await createUser('Bench Bea')
  await createWorkspace(founder, 'Bench Labs', { setUp: true })
  await signInAs(page, founder)

  const projectPath = await createProject(page, uniqueName('Bench project'))

  const experimentId = await createExperiment(
    page,
    projectPath,
    uniqueName('Bench flow'),
  )

  const status = () =>
    withAdminDb(async (db) => {
      const { rows } = await db.query(
        `select status from api.records where id = $1`,
        [experimentId],
      )

      return String(rows[0]?.status)
    })

  expect(await status()).toBe('draft')
  await waitForHydration(page)

  // Add a sheet and paste results from a spreadsheet.
  await page.locator('.ProseMirror').first().click()
  await page.keyboard.type('/sheet')
  await page.keyboard.press('Enter')
  await page
    .getByText(/New run/)
    .first()
    .click()
  await pasteFromSpreadsheet(page, RESULTS)
  await expect(page.getByText(/Pasted 3 rows/)).toBeVisible()

  // The sheet is as tall as its rows and the New run prompt: no blank strip
  // under the last row, and the toolbar is one row with no Details switch.
  const shape = await page.evaluate(() => {
    const grid = document.querySelector('[role=grid]')
    const bar = document.querySelector('[role=toolbar]')

    return {
      grid: grid?.getBoundingClientRect().height ?? 0,
      bar: bar?.getBoundingClientRect().height ?? 0,
    }
  })

  expect(shape.grid, 'no blank strip under the grid').toBeLessThanOrEqual(150)
  expect(shape.bar, 'the toolbar is one row').toBeLessThan(60)
  await expect(page.getByRole('switch', { name: 'Details' })).toHaveCount(0)

  // Write below the sheet.
  await page.getByRole('button', { name: 'Add text below' }).click()
  await expect(
    page.getByRole('textbox', { name: 'Text content' }),
  ).toBeFocused()
  await page.keyboard.type('Compared two media for the expansion.')
  await expect(page.getByText('Compared two media')).toBeVisible()

  // The sheet is plain: no reason box, no band, no view-only footer.
  await expect(page.getByText(/Reason for change/i)).toHaveCount(0)
  await expect(page.getByText(/edits make a sheet revision/i)).toHaveCount(0)
  await expect(page.getByText(/View only/)).toHaveCount(0)

  // The "New run" row shows the same selection ring as any other cell.
  await page
    .getByRole('gridcell', { name: /New run/ })
    .first()
    .click()

  const ring = await page.evaluate(() => {
    const outline = document.querySelector('.selection-outline')
    const prompt = document.querySelector('.append-row')

    if (!outline || !prompt) return null
    const above = Number(getComputedStyle(outline).zIndex)
    const below = Number(getComputedStyle(prompt).zIndex)
    const box = outline.getBoundingClientRect()
    const row = prompt.getBoundingClientRect()

    return { above, below, top: box.top - row.top, height: box.height }
  })

  expect(ring, 'the selection ring is drawn').not.toBeNull()
  expect(ring?.above, 'the ring is over the prompt').toBeGreaterThan(
    ring?.below ?? Infinity,
  )
  expect(ring?.top, 'the ring starts at the prompt row').toBe(0)
  expect(ring?.height, 'the ring is a whole row tall').toBeGreaterThan(20)

  // Select a cell and copy it.
  await page
    .getByRole('gridcell', { name: /Medium A/ })
    .first()
    .click()
  await page.keyboard.press('ControlOrMeta+c')
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain('Medium A')

  // Pasted numbers are a number column.
  await page.getByRole('gridcell', { name: /^41$/ }).first().click()
  await expect(page.getByText('Number', { exact: true }).first()).toBeVisible()

  // Chart the sheet.
  await page
    .getByRole('button', { name: /^Chart/ })
    .first()
    .click()
  await expect(page.getByText(/Show data table \(3 points\)/)).toBeVisible({
    timeout: 30_000,
  })

  // Submit for review from a draft: the experiment is started on the way.
  await page.reload()
  await page.getByRole('grid').first().waitFor()
  await page.getByRole('button', { name: 'Submit for review' }).first().click()
  await expect.poll(status, { timeout: 30_000 }).toBe('in_progress')
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 30_000 })
})

async function typeResultsAndChart(page: Page): Promise<void> {
  const founder = await createUser('Typing Tia')
  await createWorkspace(founder, 'Typing Labs', { setUp: true })
  await signInAs(page, founder)

  const projectPath = await createProject(page, uniqueName('Typing project'))

  await createExperiment(page, projectPath, uniqueName('Typed results'))
  await waitForHydration(page)

  await page.locator('.ProseMirror').first().click()
  await page.keyboard.type('/sheet')
  await page.keyboard.press('Enter')

  // Type two runs straight into the New run row.
  for (const run of ['Medium A', 'Medium B']) {
    await page
      .getByRole('gridcell', { name: /New run/ })
      .first()
      .click()
    await page.keyboard.type(run)
    await page.keyboard.press('Enter')
  }

  await expect(page.getByRole('gridcell', { name: 'Medium B' })).toBeVisible()

  // Name the first column by double clicking its name.
  await page.getByRole('columnheader', { name: /Column 1/ }).dblclick()
  await page.getByRole('textbox', { name: 'Column name' }).fill('Medium')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('columnheader', { name: /Medium/ })).toBeVisible()

  // Naming a column says nothing about a failed save.
  await page.waitForTimeout(1500)
  await expect(page.getByText(/must change/)).toHaveCount(0)
  await expect(page.getByText(/Couldn.t save|Save failed/i)).toHaveCount(0)

  // A new column takes its name as soon as it is opened, and the box closes
  // once the column is there.
  await page.getByRole('button', { name: 'More sheet tools' }).click()
  await page.getByRole('menuitem', { name: /New column/ }).click()
  await page.keyboard.type('Fold expansion')
  await page.keyboard.press('Enter')
  await expect(page.getByPlaceholder('Column name')).toHaveCount(0)

  await expect(
    page.getByRole('columnheader', { name: /Fold expansion/ }),
  ).toBeVisible()

  // Enter the numbers down the new column.
  await page.getByRole('gridcell', { name: 'Medium A' }).first().click()
  await page.keyboard.press('Tab')
  await page.keyboard.type('41')
  await page.keyboard.press('Enter')
  await page.keyboard.type('39')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('gridcell', { name: '39' })).toBeVisible()

  // One column of numbers and a column of names charts as a labelled dot plot,
  // not "Nothing to plot yet".
  await page
    .getByRole('button', { name: /^Chart/ })
    .first()
    .click()
  await expect(page.getByText(/Show data table \(2 points\)/)).toBeVisible({
    timeout: 30_000,
  })
  await expect(page.getByText(/Nothing to plot yet/)).toHaveCount(0)
}

test('NB-BENCH-02 type results in by hand: name the columns, enter numbers, chart them', async ({
  page,
}) => {
  await typeResultsAndChart(page)
})

// The numbers just typed may still be saving when Chart is pressed; the chart
// is still made from them, as a dot plot, not as an empty line chart.
test('NB-BENCH-03 chart the numbers just typed while the sheet saves slowly', async ({
  page,
}) => {
  await page.route(
    '**/rpc/mutate_sheet_instance_local_state',
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2_500))
      await route.continue()
    },
  )
  await typeResultsAndChart(page)
})
