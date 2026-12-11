import { randomUUID } from 'node:crypto'

import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'
import { waitForHydration } from './journeys/helpers'

config({ path: ['.env.local', '.env'] })

const DESIGN_USER = '00000000-0000-4000-8000-000000000310'

test.use({ viewport: { width: 1600, height: 900 } })
test.setTimeout(90_000)

test.beforeEach(async ({ page }) => {
  await signInAsDesignUser(page, DESIGN_USER)

  // Names this file added on an earlier run; the sample starts with none.
  const db = new Client({
    connectionString: process.env.MIGRATION_DATABASE_URL,
  })

  await db.connect()

  try {
    await db.query("delete from api.record_aliases where alias like 'Old ID %'")
  } finally {
    await db.end()
  }
})

async function aliasesOf(recordId: string): Promise<string[]> {
  const db = new Client({
    connectionString: process.env.MIGRATION_DATABASE_URL,
  })

  await db.connect()

  try {
    const result = await db.query(
      'select alias from api.record_aliases where record_id = $1',
      [recordId],
    )

    return result.rows.map((row: { alias: string }) => row.alias)
  } finally {
    await db.end()
  }
}

test('a registry record offers to register another of the same kind, not a new model', async ({
  page,
}) => {
  await page.goto('/registry')
  await waitForHydration(page)
  await page.getByText('VEC-0005', { exact: true }).first().click()
  await expect(page).toHaveURL(/\/models\/aav_vector\/records\//)

  const create = page.getByTestId('new-primary')

  await expect(create).toHaveAccessibleName('Register')

  await create.click()
  await expect(page).toHaveURL(/\/models\/aav_vector\/records\/new/)
})

test('a sample with no history shows no empty sections and a quiet way to add another name', async ({
  page,
}) => {
  await page.goto('/samples')
  await waitForHydration(page)
  await page.getByText('SMP-2253', { exact: true }).first().click()
  await expect(page).toHaveURL(/\/samples\/[0-9a-f-]{36}$/)

  const sampleId = page.url().split('/').pop() ?? ''

  await expect(page.getByText('No withdrawals recorded')).toHaveCount(0)
  await expect(page.getByText('No derived samples recorded')).toHaveCount(0)
  await expect(page.getByText('No other names')).toHaveCount(0)

  const name = `Old ID ${randomUUID().slice(0, 6)}`

  await page.getByRole('button', { name: 'Add another name' }).click()

  const field = page.getByRole('textbox', { name: 'Add a name' })

  await expect(field).toBeFocused()
  await page.keyboard.type(name)
  await page.keyboard.press('Enter')

  await expect(page.getByText(name, { exact: true })).toBeVisible()
  await expect.poll(() => aliasesOf(sampleId)).toContain(name)
})

test('an instrument with a valid calibration is bookable and reports its intake plainly', async ({
  page,
}) => {
  await page.goto('/instruments')
  await waitForHydration(page)
  await page
    .getByText('INS-0003', { exact: true })
    .locator('visible=true')
    .first()
    .click()
  await expect(page).toHaveURL(/\/instruments\/[0-9a-f-]{36}$/)

  await expect(
    page.getByRole('button', { name: 'Book', exact: true }),
  ).toBeVisible()
  await expect(page.getByText('Healthy')).toHaveCount(0)
})

test('a shipment names who it goes to or comes from for the direction chosen', async ({
  page,
}) => {
  await page.goto('/shipments')
  await waitForHydration(page)
  await page.getByTestId('new-primary').click()

  const dialog = page.getByRole('dialog', { name: 'New shipment' })

  await expect(dialog.getByText(/^Sending to/)).toBeVisible()
  await dialog
    .getByRole('combobox', { name: 'Direction' })
    .selectOption('inbound')
  await expect(dialog.getByText(/^Coming from/)).toBeVisible()
  await expect(dialog.getByText('Sending to / coming from')).toHaveCount(0)
})

async function recordsNamed(
  title: string,
): Promise<{ project_id: string | null }[]> {
  const db = new Client({
    connectionString: process.env.MIGRATION_DATABASE_URL,
  })

  await db.connect()

  try {
    const result = await db.query(
      'select project_id from api.records where title = $1',
      [title],
    )

    return result.rows as { project_id: string | null }[]
  } finally {
    await db.end()
  }
}

test('a sample and a material lot are registered without a project', async ({
  page,
}) => {
  const sample = `No-project sample ${randomUUID().slice(0, 6)}`
  const lot = `No-project lot ${randomUUID().slice(0, 6)}`

  await page.goto('/samples')
  await waitForHydration(page)
  await page.getByTestId('new-primary').click()

  const sampleDialog = page.getByRole('dialog', { name: 'Register sample' })

  await sampleDialog.getByRole('textbox', { name: 'Name' }).fill(sample)
  await sampleDialog.getByRole('button', { name: 'Register sample' }).click()
  await expect.poll(() => recordsNamed(sample)).toHaveLength(1)
  expect((await recordsNamed(sample))[0].project_id).toBeNull()

  await page.goto('/materials')
  await waitForHydration(page)
  await page.getByTestId('new-primary').click()

  const lotDialog = page.getByRole('dialog', { name: 'New material' })

  await lotDialog.getByRole('textbox', { name: /Material/ }).fill(lot)
  await lotDialog.getByRole('spinbutton', { name: /Quantity/ }).fill('3')
  await lotDialog.getByRole('button', { name: 'Add material' }).click()
  await expect.poll(() => recordsNamed(lot)).toHaveLength(1)
  expect((await recordsNamed(lot))[0].project_id).toBeNull()
})

test('the lot expiry opens the shared date picker, not the browser one', async ({
  page,
}) => {
  await page.goto('/materials')
  await waitForHydration(page)
  await page.getByTestId('new-primary').click()

  const dialog = page.getByRole('dialog', { name: 'New material' })

  await expect(dialog.locator('input[type="date"]')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Expiry' }).click()
  await expect(page.getByRole('grid').first()).toBeVisible()
})
