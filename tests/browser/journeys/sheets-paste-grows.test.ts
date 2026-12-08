import { expect, test } from 'playwright/test'

import type { Page } from 'playwright/test'

import {
  createProject,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

test.setTimeout(90_000)
test.use({ viewport: { width: 1280, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

const BLOCK = [
  ['Sample', 'Well', 'Titre'],
  ['SMP-1', 'A1', '5.2'],
  ['SMP-2', 'A2', '4.8'],
  ['SMP-3', 'A3', '6.1'],
]

async function blankSheet(page: Page): Promise<string> {
  const project = await createProject(page, uniqueName('Paste grows'))
  const projectId = project.split('/').pop() ?? ''
  await open(page, `/sheets/new?project=${projectId}`)
  await page.getByRole('button', { name: /create blank sheet/i }).click()
  await expect(page).toHaveURL(/\/sheets\/[0-9a-f-]{36}/)
  await waitForHydration(page)
  // A new sheet starts with one column, as a person would set it up.
  await page.getByRole('button', { name: 'New column…' }).click()
  await page.getByPlaceholder('Column name').fill('Sample')
  await page.getByPlaceholder('Column name').press('Enter')
  await expect(page.getByRole('columnheader', { name: /Sample/ })).toBeVisible()

  return new URL(page.url()).pathname.split('/').pop() ?? ''
}

/** What Excel puts on the clipboard: tab and newline separated text. */
async function pasteIntoActiveGrid(page: Page, rows: string[][]) {
  const text = rows.map((row) => row.join('\t')).join('\n')
  await page.evaluate((payload) => {
    const data = new DataTransfer()
    data.setData('text/plain', payload)

    const target = document.activeElement ?? document.body

    target.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    )
  }, text)
}

async function savedSheet(id: string) {
  return withAdminDb(async (db) => {
    const { rows } = await db.query(
      `select state from api.sheet_instances where id=$1`,
      [id],
    )

    return rows[0].state as {
      localFields: { label: string; fieldId: string; lifecycle: string }[]
      localValues: Record<string, Record<string, unknown>>
    }
  })
}

test('PASTE-01 a block pasted from Excel into a new sheet keeps every row and column, in order, and names the columns from its first row', async ({
  page,
}) => {
  const id = await blankSheet(page)
  await page.locator('.append-row').click()
  await pasteIntoActiveGrid(page, BLOCK)

  await expect(
    page.getByText(/Pasted 3 rows and added \d+ columns?\./),
  ).toBeVisible()

  await expect
    .poll(
      async () => {
        const state = await savedSheet(id)
        const active = state.localFields.filter(
          (field) => field.lifecycle === 'active',
        )
        const rows = Object.values(state.localValues)
        const stored = rows.map((row) =>
          active.map((field) => String(row[field.fieldId] ?? '')),
        )

        return JSON.stringify({ columns: active.length, stored })
      },
      { timeout: 30_000 },
    )
    .toContain('"columns":3')

  const state = await savedSheet(id)
  const active = state.localFields.filter((f) => f.lifecycle === 'active')
  // The row of names above the numbers names the columns; it is not data.
  expect(active.map((field) => field.label)).toEqual(BLOCK[0])

  // Rows come back in the order they were pasted, not in key order.
  const cells = Object.values(state.localValues).map((row) =>
    active.map((field) => String(row[field.fieldId] ?? '')),
  )
  expect(cells).toEqual(BLOCK.slice(1))

  // And it survives a reload, in the order it was pasted.
  await page.reload()
  await waitForHydration(page)
  await expect(page.getByRole('gridcell', { name: /SMP-3/ })).toBeVisible()
  await expect(page.getByRole('gridcell', { name: /6\.1/ })).toBeVisible()

  const firstColumn = await page
    .getByRole('gridcell', { name: /SMP-\d/ })
    .allInnerTexts()
  expect(firstColumn.map((text) => text.trim())).toEqual([
    'SMP-1',
    'SMP-2',
    'SMP-3',
  ])
})

test('PASTE-02 a tall block that fits the columns adds the rows it needs', async ({
  page,
}) => {
  const id = await blankSheet(page)
  await page.locator('.append-row').click()
  await pasteIntoActiveGrid(page, [['SMP-1'], ['SMP-2'], ['SMP-3'], ['SMP-4']])

  await expect
    .poll(
      async () => {
        const state = await savedSheet(id)
        const field = state.localFields.find((f) => f.lifecycle === 'active')

        return Object.values(state.localValues)
          .map((row) => String(row[field?.fieldId ?? ''] ?? ''))
          .sort()
          .join(',')
      },
      { timeout: 30_000 },
    )
    .toBe('SMP-1,SMP-2,SMP-3,SMP-4')
})
