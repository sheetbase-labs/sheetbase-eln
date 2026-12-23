import { expect, test } from 'playwright/test'
import type { Locator, Page } from 'playwright/test'
import { config } from 'dotenv'
import { Client } from 'pg'

import { signInAsDesignUser } from '../visual/sign-in'

config({ path: ['.env.local', '.env'] })

test.setTimeout(90_000)

const SHEET_NAME = 'Clarification working sheet'

const USER = '00000000-0000-4000-8000-000000000310'

let sheet: { id: string; projectId: string }

test.beforeAll(async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  try {
    const { rows } = await client.query<{
      id: string
      project_id: string
    }>(
      `select id, project_id from api.sheet_instances
        where name = $1 order by created_at limit 1`,
      [SHEET_NAME],
    )
    const row = rows[0]
    if (!row) {
      throw new Error(
        `Design seed is missing the "${SHEET_NAME}" sheet instance. Run pnpm db:fresh --design.`,
      )
    }
    sheet = { id: row.id, projectId: row.project_id }
  } finally {
    await client.end()
  }
})

async function openBoundSheet(page: Page): Promise<Locator> {
  await signInAsDesignUser(page, USER)
  await page.goto(`/sheets/${sheet.id}?projectId=${sheet.projectId}`)
  const grid = page.getByRole('grid')

  // The dev server compiles this route on its first visit and can drop the
  // first request while it does (ECONNRESET), which left the page without a
  // grid for the whole wait. Ask once more before calling it missing.
  try {
    await expect(grid).toBeVisible({ timeout: 20_000 })
  } catch {
    await page.reload()
    await expect(grid).toBeVisible({ timeout: 30_000 })
  }

  return grid
}

function cell(page: Page, row: number, col: number): Locator {
  return page.locator(
    `[role="gridcell"][aria-rowindex="${row}"][aria-colindex="${col}"]`,
  )
}

function selectedCells(page: Page): Locator {
  return page.locator('[role="gridcell"][aria-selected="true"]')
}

async function navigateTo(page: Page, row: number, col: number): Promise<void> {
  await page.keyboard.press('Control+Home')
  for (let index = 1; index < col; index += 1)
    await page.keyboard.press('ArrowRight')
  for (let index = 1; index < row; index += 1)
    await page.keyboard.press('ArrowDown')
}

async function firstBlankEditableCell(
  page: Page,
): Promise<{ row: number; col: number }> {
  const found = await page.evaluate(() => {
    const grid = document.querySelector('[role="grid"]')
    const rowCount = Number(grid?.getAttribute('aria-rowcount') ?? 0)
    for (const element of document.querySelectorAll('[role="gridcell"]')) {
      const row = Number(element.getAttribute('aria-rowindex'))
      const col = Number(element.getAttribute('aria-colindex'))
      if (row >= rowCount) continue
      if ((element.textContent ?? '').trim() !== '') continue
      if (String(element.className).includes('read-only')) continue
      return { row, col }
    }
    return null
  })
  if (!found) throw new Error('No blank writable cell found in the sheet.')
  return found
}

test('keyboard navigation, range extension and the grid as one tab stop', async ({
  page,
}) => {
  const grid = await openBoundSheet(page)
  const region = page.getByRole('region', { name: 'Sheet' })
  await expect(region).toHaveAttribute('aria-describedby', /\S+/)

  const colCount = Number(await grid.getAttribute('aria-colcount'))
  const rowCount = Number(await grid.getAttribute('aria-rowcount'))
  expect(colCount).toBeGreaterThan(1)
  expect(rowCount).toBeGreaterThan(1)

  await page.getByRole('button', { name: 'Columns', exact: true }).click()
  await page.getByRole('button', { name: 'Reset view' }).focus()
  await page.keyboard.press('Tab')
  await expect(grid).toBeFocused()
  await expect(region).not.toHaveCSS('box-shadow', 'none')

  await page.keyboard.press('Control+Home')
  await expect(cell(page, 1, 1)).toHaveAttribute('aria-selected', 'true')
  await expect(selectedCells(page)).toHaveCount(1)

  await page.keyboard.press('ArrowRight')
  await expect(cell(page, 1, 2)).toHaveAttribute('aria-selected', 'true')
  await expect(selectedCells(page)).toHaveCount(1)

  await page.keyboard.press('ArrowDown')
  await expect(cell(page, 2, 2)).toHaveAttribute('aria-selected', 'true')

  await page.keyboard.press('Shift+ArrowDown')
  await expect(selectedCells(page)).toHaveCount(2)
  await expect(cell(page, 2, 2)).toHaveAttribute('aria-selected', 'true')
  await expect(cell(page, 3, 2)).toHaveAttribute('aria-selected', 'true')

  await page.keyboard.press('Home')
  await expect(cell(page, 3, 1)).toHaveAttribute('aria-selected', 'true')
  await expect(selectedCells(page)).toHaveCount(1)

  const endColumn = await page.evaluate((row) => {
    let last = 1
    for (const element of document.querySelectorAll(
      `[role="gridcell"][aria-rowindex="${row}"]`,
    )) {
      if ((element.textContent ?? '').trim() === '') continue
      last = Math.max(last, Number(element.getAttribute('aria-colindex')))
    }
    return last
  }, 3)
  expect(endColumn).toBeGreaterThan(1)
  await page.keyboard.press('End')
  await expect(cell(page, 3, endColumn)).toHaveAttribute(
    'aria-selected',
    'true',
  )

  await page.keyboard.press('Control+Home')
  await expect(cell(page, 1, 1)).toHaveAttribute('aria-selected', 'true')

  await page.keyboard.press('Control+End')
  await expect(cell(page, rowCount - 1, colCount)).toHaveAttribute(
    'aria-selected',
    'true',
  )

  await page.keyboard.press('Control+Home')
  await page.keyboard.press('PageDown')
  await expect(selectedCells(page)).toHaveCount(1)
  const afterPageDown = await selectedCells(page).getAttribute('aria-rowindex')
  expect(Number(afterPageDown)).toBeGreaterThan(1)

  await page.keyboard.press('PageUp')
  await expect(cell(page, 1, 1)).toHaveAttribute('aria-selected', 'true')

  await page.keyboard.press('Shift+PageDown')
  expect(await selectedCells(page).count()).toBeGreaterThan(1)
})

test('Tab moves right inside the grid and leaves at the horizontal edge', async ({
  page,
}) => {
  const grid = await openBoundSheet(page)

  await page.getByRole('button', { name: 'Columns', exact: true }).click()
  await page.getByRole('button', { name: 'Reset view' }).focus()
  await page.keyboard.press('Tab')
  await expect(grid).toBeFocused()

  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Tab')
  await expect(cell(page, 1, 2)).toHaveAttribute('aria-selected', 'true')
  expect(
    await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[role="grid"]')),
    ),
  ).toBe(true)

  await page.keyboard.press('Control+End')
  await page.keyboard.press('Tab')
  expect(
    await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[role="grid"]')),
    ),
  ).toBe(false)

  await page.keyboard.press('Shift+Tab')
  expect(
    await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[role="grid"]')),
    ),
  ).toBe(true)
})

test('a printable key starts an in-cell edit; Enter commits, Escape discards', async ({
  page,
}) => {
  const grid = await openBoundSheet(page)
  await grid.click({ position: { x: 40, y: 60 } })

  const target = await firstBlankEditableCell(page)
  await navigateTo(page, target.row, target.col)
  await expect(cell(page, target.row, target.col)).toHaveAttribute(
    'aria-selected',
    'true',
  )

  const editor = page.locator('input.cell-editor')

  await page.keyboard.press('4')
  await expect(editor).toBeVisible()
  await expect(editor).toBeFocused()
  await expect(editor).toHaveValue('4')
  await expect(editor).toHaveAttribute('aria-label', /^Edit [A-Z]+\d+$/)

  await page.keyboard.type('2')
  await expect(editor).toHaveValue('42')

  await page.keyboard.press('ArrowRight')
  await expect(editor).toBeVisible()
  await expect(cell(page, target.row, target.col)).toHaveAttribute(
    'aria-selected',
    'true',
  )

  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  await expect(cell(page, target.row, target.col)).toHaveText('')

  await page.keyboard.press('F2')
  await expect(editor).toBeVisible()
  await expect(editor).toHaveValue('')
  await page.keyboard.type('42')
  await expect(editor).toHaveValue('42')

  await page.keyboard.press('Enter')
  await expect(editor).toHaveCount(0)
  await expect(cell(page, target.row, target.col)).toHaveText('42')
  await expect(cell(page, target.row + 1, target.col)).toHaveAttribute(
    'aria-selected',
    'true',
  )

  await navigateTo(page, target.row, target.col)
  await page.keyboard.press('F2')
  await expect(editor).toHaveValue('42')
  await page.keyboard.type('777')
  await expect(editor).toHaveValue('42777')
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  await expect(cell(page, target.row, target.col)).toHaveText('42')

  await navigateTo(page, target.row, target.col)
  await page.keyboard.press('F2')
  await expect(editor).toHaveValue('42')
  for (let index = 0; index < 5; index += 1)
    await page.keyboard.press('Backspace')
  await expect(editor).toHaveValue('')
  await page.keyboard.press('Enter')
  await expect(cell(page, target.row, target.col)).toHaveText('')
})
