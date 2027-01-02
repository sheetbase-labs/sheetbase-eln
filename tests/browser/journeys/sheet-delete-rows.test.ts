import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createExperiment,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

test.setTimeout(180_000)

test.use({ viewport: { width: 1280, height: 900 } })

const PROJECT = '/projects/00000000-0000-4000-8000-000000000320'

async function shownRows(page: Page): Promise<string[]> {
  const cells = await page.getByRole('gridcell').allInnerTexts()

  return cells.map((text) => text.trim()).filter((text) => /^r\d$/.test(text))
}

async function storedRows(name: string): Promise<string[]> {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ value: string }>(
      `select c.value #>> '{}' as value
         from api.sheet_instances i
         join api.records r on r.id = i.notebook_record_id
        cross join lateral jsonb_each(i.state->'localValues') v
        cross join lateral jsonb_each(v.value) c
        where r.title = $1
        order by 1`,
      [name],
    )

    return rows.map((row) => row.value)
  })
}

async function loggedAsDeleted(name: string): Promise<string[]> {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ value: string }>(
      `select h->>'before' as value
         from api.sheet_instances i
         join api.records r on r.id = i.notebook_record_id
        cross join lateral jsonb_array_elements(api.sheet_cell_history(i.id, 200)) h
        where r.title = $1 and h->>'after' is null
        order by 1`,
      [name],
    )

    return rows.map((row) => row.value)
  })
}

const cell = (page: Page, name: string) =>
  page.getByRole('gridcell', { name, exact: true })

test('SHT-DEL-01 one row, then several, are deleted from a notebook sheet and stay deleted', async ({
  page,
}) => {
  const name = uniqueName('Delete rows')
  await signIn(page)
  await createExperiment(page, PROJECT, name)
  await waitForHydration(page)
  await page.locator('[contenteditable="true"]').first().click()
  await page.keyboard.type('Rows')
  await page
    .getByRole('button', { name: /^Insert block after/ })
    .first()
    .click()
  await page.getByRole('combobox', { name: /Insert block/ }).fill('Sheet')
  await page
    .getByRole('option', { name: /^Sheet\b/ })
    .first()
    .click()

  await page.locator('.append-row').click()

  for (const value of ['r1', 'r2', 'r3', 'r4', 'r5']) {
    await page.keyboard.type(value)
    await page.keyboard.press('Enter')
  }

  await expect
    .poll(() => storedRows(name))
    .toEqual(['r1', 'r2', 'r3', 'r4', 'r5'])

  const dialog = page.getByRole('alertdialog')

  // One row, from the menu on its number. Saying no keeps it.
  await page.getByRole('rowheader', { name: /^2\b/ }).click({ button: 'right' })
  await page
    .getByRole('menu')
    .getByText(/^Delete( row)?$/)
    .click()
  await expect(dialog).toContainText('Delete 1 row?')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect.poll(() => shownRows(page)).toHaveLength(5)

  await page.getByRole('rowheader', { name: /^2\b/ }).click({ button: 'right' })
  await page
    .getByRole('menu')
    .getByText(/^Delete( row)?$/)
    .click()
  await dialog.getByRole('button', { name: 'Delete 1 row' }).click()
  await expect.poll(() => shownRows(page)).toEqual(['r1', 'r3', 'r4', 'r5'])
  await expect.poll(() => storedRows(name)).toEqual(['r1', 'r3', 'r4', 'r5'])

  // Several rows, from the sheet's own menu item.
  await cell(page, 'r3').click()
  await cell(page, 'r4').click({ modifiers: ['Shift'] })
  await cell(page, 'r4').click({ button: 'right' })
  await page.getByRole('menu').getByText('Delete local row').click()
  await expect(dialog).toContainText('Delete 2 rows?')
  await dialog.getByRole('button', { name: 'Delete 2 rows' }).click()
  await expect.poll(() => shownRows(page)).toEqual(['r1', 'r5'])
  await expect.poll(() => storedRows(name)).toEqual(['r1', 'r5'])

  await page.reload()
  await waitForHydration(page)
  await expect.poll(() => shownRows(page)).toEqual(['r1', 'r5'])

  // What was deleted is still in the sheet's history.
  await expect.poll(() => loggedAsDeleted(name)).toEqual(['r2', 'r3', 'r4'])

  // Without a connection the delete is refused, and the row stays.
  await cell(page, 'r1').click({ button: 'right' })
  await page.getByRole('menu').getByText('Delete local row').click()
  await page.context().setOffline(true)
  await dialog.getByRole('button', { name: 'Delete 1 row' }).click()
  await expect(page.getByText(/needs a connection to change/)).toBeVisible()
  await page.context().setOffline(false)
  expect(await shownRows(page)).toEqual(['r1', 'r5'])
  expect(await storedRows(name)).toEqual(['r1', 'r5'])
})
