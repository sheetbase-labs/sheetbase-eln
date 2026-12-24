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
  const project = await createProject(page, uniqueName('Queued saves'))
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

async function pasteColumn(page: Page, values: string[]) {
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
  }, values.join('\n'))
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

async function typeDown(page: Page, count: number) {
  for (let i = 0; i < count; i++) {
    await page.keyboard.type(`v${i}`)
    await page.keyboard.press('Enter')
  }
}

test('SHT-QUEUE-01 a pasted block, then typing straight after it, keeps every value in order while the server is slow', async ({
  page,
}) => {
  const id = await blankSheet(page)

  await page.route(SAVE, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await route.continue()
  })
  await page.locator('.append-row').click()
  await pasteColumn(page, ['P0', 'P1', 'P2', 'P3', 'P4'])
  await expect(page.getByRole('gridcell', { name: /^P4/ })).toBeVisible()
  await page.locator('.append-row').click()
  await typeDown(page, 8)

  const expected = [
    'P0',
    'P1',
    'P2',
    'P3',
    'P4',
    ...Array.from({ length: 8 }, (_, i) => `v${i}`),
  ]

  await expect
    .poll(() => storedColumn(id), { timeout: 60_000 })
    .toEqual(expected)
})

test('SHT-QUEUE-02 a refused save in the middle of fast typing says why and loses nothing else', async ({
  page,
}) => {
  const id = await blankSheet(page)
  let saves = 0

  await page.route(SAVE, async (route) => {
    saves += 1

    const mine = saves

    await new Promise((resolve) => setTimeout(resolve, 800))

    if (mine === 5)
      return route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Refused on purpose.' }),
      })

    return route.continue()
  })
  await page.locator('.append-row').click()
  await typeDown(page, 12)

  // The refused value stays in its cell, marked as not saved with the reason.
  const refused = page.getByRole('gridcell', { name: /^v4/ })

  await expect(refused).toBeVisible()

  const mark = refused.locator('[data-write-mark="failed"]')

  await expect(mark).toHaveAttribute('title', /Refused on purpose\./)

  // Every other value was kept, in the order typed, and v4 is not stored.
  const others = Array.from({ length: 12 }, (_, i) => `v${i}`).filter(
    (value) => value !== 'v4',
  )

  await expect.poll(() => storedColumn(id), { timeout: 60_000 }).toEqual(others)

  // Later saves have landed and it is still there.
  await expect(refused).toBeVisible()
  await expect(mark).toBeVisible()

  // Trying again saves it and the mark goes.
  await mark.click()
  await expect(mark).toHaveCount(0)
  await expect
    .poll(async () => (await storedColumn(id)).sort(), { timeout: 60_000 })
    .toEqual(Array.from({ length: 12 }, (_, i) => `v${i}`).sort())
})
