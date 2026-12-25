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

test.setTimeout(180_000)

test.use({ viewport: { width: 1280, height: 900 } })

const SAVE = '**/rpc/mutate_sheet_instance_local_state'

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

async function blankSheet(page: Page): Promise<string> {
  const project = await createProject(page, uniqueName('New row enter'))
  const projectId = project.split('/').pop() ?? ''

  await open(page, `/sheets/new?project=${projectId}`)
  await page.getByRole('button', { name: /create blank sheet/i }).click()
  await expect(page).toHaveURL(/\/sheets\/[0-9a-f-]{36}/)
  await waitForHydration(page)
  await page.getByRole('button', { name: 'New column…' }).click()
  await page.getByPlaceholder('Column name').fill('Sample')
  await page.getByPlaceholder('Column name').press('Enter')
  await expect(page.getByRole('columnheader', { name: /Sample/ })).toBeVisible()

  return new URL(page.url()).pathname.split('/').pop() ?? ''
}

async function shownColumn(page: Page): Promise<string[]> {
  const cells = await page.getByRole('gridcell').allInnerTexts()

  return cells.map((text) => text.trim()).filter((text) => /^v\d+$/.test(text))
}

async function storedColumn(id: string): Promise<string[]> {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{
      state: {
        localFields: { label: string; fieldId: string }[]
        localValues: Record<string, Record<string, string>>
      }
    }>('select state from api.sheet_instances where id = $1', [id])

    const state = rows[0].state

    const field =
      state.localFields.find((f) => f.label === 'Sample')?.fieldId ?? ''

    return Object.values(state.localValues).map((row) => row[field] ?? '')
  })
}

async function typeWithPauses(page: Page, count: number, pauseMs: number) {
  await page.locator('.append-row').click()

  for (let i = 0; i < count; i++) {
    await page.keyboard.type(`v${i}`)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(pauseMs)
  }
}

const EXPECTED = Array.from({ length: 6 }, (_, i) => `v${i}`)

test('SHT-ENTER-01 typing, Enter, a pause and typing again keeps every value in its own row', async ({
  page,
}) => {
  const id = await blankSheet(page)

  await typeWithPauses(page, EXPECTED.length, 1200)

  await expect.poll(() => shownColumn(page)).toEqual(EXPECTED)
  await expect.poll(() => storedColumn(id)).toEqual(EXPECTED)

  await page.reload()
  await waitForHydration(page)
  await expect.poll(() => shownColumn(page)).toEqual(EXPECTED)
})

test('SHT-ENTER-02 the same with a slow server: rows show at once and match what is stored', async ({
  page,
}) => {
  const id = await blankSheet(page)

  await page.route(SAVE, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await route.continue()
  })
  await typeWithPauses(page, EXPECTED.length, 300)

  // Drawn before the slow saves can have come back, one row each.
  await expect
    .poll(() => shownColumn(page), { timeout: 2000 })
    .toEqual(EXPECTED)
  await expect.poll(() => storedColumn(id)).toEqual(EXPECTED)

  await page.unrouteAll({ behavior: 'wait' })
  await page.reload()
  await waitForHydration(page)
  await expect.poll(() => shownColumn(page)).toEqual(EXPECTED)
})
