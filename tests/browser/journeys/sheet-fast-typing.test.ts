import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createExperiment,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

const AAV9_PROJECT = '/projects/00000000-0000-4000-8000-000000000320'

test.setTimeout(240_000)

test.use({ viewport: { width: 1440, height: 1300 } })

const CELLS = 20

// A person typing down a column faster than the server answers: every cell
// shows at once, and every value is kept, in order, after a reload.
test('SHT-FAST a column typed faster than the server answers keeps every value in order', async ({
  page,
}) => {
  await signIn(page)
  await createExperiment(page, AAV9_PROJECT, uniqueName('Fast typing'))
  await waitForHydration(page)
  await page.getByRole('button', { name: 'Start experiment' }).click()
  const starting = page.getByRole('dialog')

  if (await starting.count())
    await starting.getByRole('button', { name: /^start/i }).click()
  await page.locator('[contenteditable="true"]').first().click()
  await page.keyboard.type('Fast typing.')
  await page
    .getByRole('button', { name: /^Insert block after/ })
    .first()
    .click()
  await page.getByRole('combobox', { name: /Insert block/ }).fill('Sheet')
  await page
    .getByRole('option', { name: /^Sheet\b/ })
    .first()
    .click()
  await expect(page.getByText('Sheet 1', { exact: true }).first()).toBeVisible()

  // The server takes a second to answer each save.
  const SAVE = '**/rpc/mutate_sheet_instance_local_state'

  await page.route(SAVE, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await route.continue()
  })

  await page.getByText('New run — type a condition or paste rows').click()
  await page.keyboard.type('v0')
  await page.keyboard.press('Enter')
  // Shown on the grid before the first save can have come back.
  await expect(page.getByRole('gridcell', { name: /^v0/ })).toBeVisible({
    timeout: 900,
  })

  for (let i = 1; i < CELLS; i++) {
    await page.keyboard.type(`v${i}`)
    await page.keyboard.press('Enter')
  }

  await expect(page.getByRole('gridcell', { name: /^v19/ })).toBeVisible()

  // Wait for every queued save to land before leaving the page.
  await page.waitForTimeout(CELLS * 1200)
  await page.unroute(SAVE)

  // Once every save has landed, a reload shows the same column.
  await page.reload()
  await waitForHydration(page)
  await expect(page.getByRole('gridcell', { name: /^v19/ })).toBeVisible()

  const texts = (
    await page.getByRole('gridcell', { name: /^v\d+/ }).allInnerTexts()
  ).map((text) => text.trim())

  expect(texts).toEqual(Array.from({ length: CELLS }, (_, i) => `v${i}`))
})

const VALUES = ['v1', 'v2', 'v3', 'v4']

async function shownValues(page: Page): Promise<string[]> {
  const cells = await page.getByRole('gridcell').allInnerTexts()

  return cells.map((text) => text.trim()).filter((text) => /^v\d$/.test(text))
}

async function storedValues(name: string): Promise<string[]> {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ value: string }>(
      `select c.value #>> '{}' as value
         from api.sheet_instances i
         join api.records r on r.id = i.notebook_record_id
        cross join lateral jsonb_each(i.state->'localValues') v
        cross join lateral jsonb_each(v.value) c
        where r.title = $1
        order by v.key`,
      [name],
    )

    return rows.map((row) => row.value)
  })
}

/** Holds every call of one database function until it is released. */
async function holdReplies(page: Page, name: string) {
  let open = () => {}
  let called = () => {}
  const opened = new Promise<void>((resolve) => (open = resolve))
  const asked = new Promise<void>((resolve) => (called = resolve))

  await page.route(`**/rpc/${name}`, async (route) => {
    called()
    await opened
    await route.continue()
  })

  return { asked: () => asked, release: () => open() }
}

test('SHT-FAST-02 a value still being saved stays put when calculations redraw the sheet', async ({
  page,
}) => {
  const name = uniqueName('Fast typing')
  await signIn(page)
  await createExperiment(page, AAV9_PROJECT, name)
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

  const enter = async (value: string) => {
    await page.keyboard.type(value)
    await page.keyboard.press('Enter')
  }

  // The first value is saved, and its calculations are on their way.
  const calculations = await holdReplies(
    page,
    'read_sheet_instance_calculation_results',
  )

  await enter('v1')
  await calculations.asked()

  // The second is still being saved when those calculations redraw the sheet.
  const saves = await holdReplies(page, 'mutate_sheet_instance_local_state')
  await enter('v2')
  await saves.asked()
  const redrawn = page.waitForResponse(
    /read_sheet_instance_calculation_results/,
  )
  calculations.release()
  await redrawn
  await page.waitForTimeout(200)
  expect(await shownValues(page)).toEqual(['v1', 'v2'])

  // The next ones land in rows of their own, not on top of it.
  await enter('v3')
  await enter('v4')
  saves.release()

  expect(await shownValues(page)).toEqual(VALUES)
  await expect.poll(() => storedValues(name)).toEqual(VALUES)
  expect(await shownValues(page)).toEqual(VALUES)

  await page.reload()
  await waitForHydration(page)
  await expect.poll(() => shownValues(page)).toEqual(VALUES)
})
