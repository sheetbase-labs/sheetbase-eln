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

async function archivedAt(identifier: string): Promise<string | null> {
  const db = new Client({
    connectionString: process.env.MIGRATION_DATABASE_URL,
  })

  await db.connect()

  try {
    const result = await db.query(
      'select archived_at from api.records where identifier = $1',
      [identifier],
    )

    return result.rows[0]?.archived_at ?? null
  } finally {
    await db.end()
  }
}

test('a registry entry opens on the shared record page, registers another from the top +, and retires and restores', async ({
  page,
}) => {
  await page.goto('/registry')
  await waitForHydration(page)
  await page.getByText('VEC-0005', { exact: true }).first().click()
  await expect(page).toHaveURL(/\/records\/[0-9a-f-]{36}\/notebook$/)
  const recordUrl = page.url()

  // The same page as every other kind: tabs, no page-level buttons.
  for (const tab of ['Details', 'Notebook', 'History'])
    await expect(page.getByRole('tab', { name: tab })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Lineage' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'All records' })).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'New AAV vector' }),
  ).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'New AAV vector' })).toHaveCount(
    0,
  )

  // The one + is context aware: it registers another of this kind.
  const create = page.getByTestId('new-primary')

  await expect(create).toHaveAccessibleName('Register')
  await expect(create).toHaveAttribute(
    'href',
    /\/models\/aav_vector\/records\/new/,
  )

  // Each event is listed once on the History tab.
  await page.getByRole('tab', { name: 'History' }).click()
  await expect(
    page
      .getByRole('region', { name: 'Record history' })
      .getByText('Created a registry entry', { exact: true }),
  ).toHaveCount(1)
  await page.getByRole('tab', { name: 'Details' }).click()

  // Retire is in the ⋯ menu, asks first, and the entry says so once retired.
  expect(await archivedAt('VEC-0005')).toBeNull()
  await page.getByRole('button', { name: 'More record actions' }).click()
  await page.getByRole('menuitem', { name: 'Retire' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Retire' }).click()
  await expect(
    page.getByText('This entry is retired. It keeps its number and lineage.'),
  ).toBeVisible()
  await expect.poll(() => archivedAt('VEC-0005')).not.toBeNull()
  await page.getByRole('button', { name: 'More record actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Retire' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)

  await page.getByRole('button', { name: 'Restore' }).click()
  await expect(page.getByText('This entry is retired.')).toHaveCount(0)
  await expect.poll(() => archivedAt('VEC-0005')).toBeNull()

  // The old address still lands on the shared page.
  const id = recordUrl.split('/').at(-2) ?? ''

  await page.goto(`/models/aav_vector/records/${id}`)
  await expect(page).toHaveURL(recordUrl)

  await expect(page.getByTestId('new-primary')).toHaveAttribute(
    'href',
    /\/models\/aav_vector\/records\/new/,
  )
  await page.getByTestId('new-primary').click()
  await expect(page).toHaveURL(/\/models\/aav_vector\/records\/new/)
})

test('a sample with no history shows no empty sections and takes another name from its menu', async ({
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

  await page.getByRole('button', { name: 'More sample actions' }).click()
  await page.getByRole('menuitem', { name: 'Add another name' }).click()

  const field = page
    .getByRole('dialog', { name: 'Add another name' })
    .getByRole('textbox', { name: 'Name' })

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
