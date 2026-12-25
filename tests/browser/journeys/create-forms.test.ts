import { expect, test } from 'playwright/test'
import type { Locator, Page } from 'playwright/test'

import {
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

async function openForm(
  page: Page,
  path: string,
  button: string,
): Promise<Locator> {
  await open(page, path)
  await waitForHydration(page)
  const dialog = page.getByRole('dialog')

  await expect(async () => {
    if (!(await dialog.isVisible()))
      await page
        .getByRole('button', { name: button })
        .first()
        .click({ timeout: 2000 })
    await expect(dialog).toBeVisible({ timeout: 3000 })
  }).toPass({ timeout: 30_000 })

  return dialog
}

async function savedAt(title: string) {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ status: string; fields: string }>(
      `SELECT status, custom_fields::text AS fields
         FROM api.records WHERE title = $1`,
      [title],
    )

    return rows
  })
}

test('FORM-01 an empty form says what is missing and saves nothing until it is there', async ({
  page,
}) => {
  const dialog = await openForm(page, '/incidents', 'Report incident')
  const name = dialog.getByRole('textbox', { name: /^Name/ })
  const create = dialog.getByRole('button', { name: 'Create incident' })

  await create.click()
  await expect(dialog.getByRole('alert')).toHaveText(['Enter a name'])
  await expect(name).toBeFocused()

  const title = uniqueName('Freezer door open')
  await name.fill(title)
  await dialog
    .getByRole('textbox', { name: 'What happened' })
    .fill('Left open overnight.\nThe alarm did not ring.')
  await dialog
    .getByRole('combobox', { name: 'Severity' })
    .selectOption({ label: 'Major' })
  await create.click()

  await expect(page).toHaveURL(/\/records\/[0-9a-f-]{36}/)
  const [saved] = await savedAt(title)
  expect(JSON.parse(saved.fields)).toMatchObject({
    summary: 'Left open overnight.\nThe alarm did not ring.',
    severity: 'major',
  })
})

test('FORM-02 a request asks for its priority as a choice', async ({
  page,
}) => {
  const dialog = await openForm(page, '/requests', 'New request')
  const title = uniqueName('Titre two samples')
  await dialog.getByRole('textbox', { name: /In a few words/ }).fill(title)
  await dialog
    .getByRole('combobox', { name: 'Priority' })
    .selectOption({ label: 'High' })
  await dialog.getByRole('button', { name: 'Send request' }).click()

  await expect(page.getByText(/^Request .+ sent$/)).toBeVisible()
  const [saved] = await savedAt(title)
  expect(JSON.parse(saved.fields)).toMatchObject({ priority: 'high' })
})

test('FORM-03 a booking takes a day from another month and a typed time', async ({
  page,
}) => {
  const dialog = await openForm(page, '/schedule', 'Book instrument')
  await dialog.getByRole('button', { name: 'Date' }).click()
  await page.getByRole('button', { name: /next month/i }).click()
  await page.getByRole('button', { name: /\b15(th)?\b/ }).click()

  const from = dialog.getByRole('combobox', { name: 'From' })
  await from.fill('6.45pm')
  await from.press('Tab')
  await expect(from).toHaveValue(/^(18:45|6:45 pm)$/i)

  await dialog.getByRole('button', { name: 'Book', exact: true }).click()
  await expect(dialog.getByRole('alert')).toHaveText([
    'Say what it is for',
    'Choose an instrument or room',
  ])
})

test('SCAN-01 on a desktop a scanned code is typed straight in, one after another', async ({
  page,
}) => {
  await open(page, '/scan')
  await waitForHydration(page)
  const code = page.getByRole('textbox', { name: /Scan or type an ID/ })
  await expect(code).toBeFocused()
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeVisible()

  await page.keyboard.type('SMP-2231')
  await page.keyboard.press('Enter')
  const found = page.getByRole('region', { name: 'Scanned record' })
  await expect(found).toContainText('SMP-2231')

  await page.keyboard.type('SMP-2240')
  await page.keyboard.press('Enter')
  await expect(found).toContainText('SMP-2240')
})
