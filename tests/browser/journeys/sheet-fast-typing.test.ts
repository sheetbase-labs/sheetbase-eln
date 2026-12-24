import { expect, test } from 'playwright/test'

import {
  createExperiment,
  signIn,
  uniqueName,
  waitForHydration,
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
