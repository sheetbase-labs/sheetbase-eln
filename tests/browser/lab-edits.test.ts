import { randomUUID } from 'node:crypto'

import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'
import { pickRecord, waitForHydration } from './journeys/helpers'

config({ path: ['.env.local', '.env'] })

const DESIGN_USER = '00000000-0000-4000-8000-000000000310'

async function rows<T>(sql: string, params: unknown[]): Promise<T[]> {
  const db = new Client({
    connectionString: process.env.MIGRATION_DATABASE_URL,
  })

  await db.connect()

  try {
    return (await db.query(sql, params)).rows as T[]
  } finally {
    await db.end()
  }
}

async function rpc(page: Page, name: string, body: object): Promise<unknown> {
  return page.evaluate(
    async ([fn, payload]) => {
      const response = await fetch(`/api/db/rpc/${fn}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (!response.ok) throw new Error(await response.text())

      return response.json()
    },
    [name, body] as const,
  )
}

test.use({ viewport: { width: 1600, height: 900 } })

async function menuItem(page: Page, trigger: string, item: string) {
  await expect(async () => {
    await page.getByRole('button', { name: trigger }).click()
    await page.getByRole('menuitem', { name: item }).click({ timeout: 2000 })
  }).toPass({ timeout: 15_000 })
}

test.beforeEach(async ({ page }) => {
  await signInAsDesignUser(page, DESIGN_USER)
})

test('a room is added, renamed, archived and restored from settings', async ({
  page,
}) => {
  const code = `R${randomUUID().slice(0, 6)}`
  const name = `Cold room ${code}`

  const state = () =>
    rows<{ name: string; status: string; resource_type: string }>(
      'select name, status, resource_type from api.calendar_resources where code = $1',
      [code],
    )

  await page.goto('/settings/lab/instruments')
  await waitForHydration(page)

  await page.getByRole('button', { name: 'Add', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: 'Add a room, hood or bench' })
  await dialog.getByRole('textbox', { name: 'Name' }).fill(name)
  await dialog.getByRole('textbox', { name: 'Code' }).fill(code)
  await dialog.getByRole('combobox', { name: 'Kind' }).selectOption('room')
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()

  await expect
    .poll(state)
    .toEqual([{ name, status: 'active', resource_type: 'room' }])
  await expect(page.getByText(name, { exact: true })).toBeVisible()

  await menuItem(page, name, 'Edit')
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Name' })
    .fill(`${name} B`)
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect
    .poll(state)
    .toEqual([{ name: `${name} B`, status: 'active', resource_type: 'room' }])

  await menuItem(page, `${name} B`, 'Archive')
  await expect.poll(async () => (await state())[0]?.status).toBe('inactive')

  await menuItem(page, `${name} B`, 'Restore')
  await expect.poll(async () => (await state())[0]?.status).toBe('active')
})

test('an instrument’s details are edited from its page', async ({ page }) => {
  const [instrument] = await rows<{
    id: string
    name: string
    vendor: string | null
  }>(
    'select id, name, vendor from api.instruments where retired_at is null order by created_at limit 1',
    [],
  )

  const vendor = `Maker ${randomUUID().slice(0, 6)}`

  try {
    await page.goto(`/instruments/${instrument.id}`)
    await waitForHydration(page)
    await page.getByRole('button', { name: 'Edit', exact: true }).click()

    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox', { name: 'Make' }).fill(vendor)
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()

    await expect
      .poll(async () => {
        const [row] = await rows<{ vendor: string }>(
          'select vendor from api.instruments where id = $1',
          [instrument.id],
        )

        return row.vendor
      })
      .toBe(vendor)
    await expect(page.getByText(vendor, { exact: true }).first()).toBeVisible()
  } finally {
    await rows('update api.instruments set vendor = $2 where id = $1', [
      instrument.id,
      instrument.vendor,
    ])
  }
})

test('a record gains and loses an also-known-as name', async ({ page }) => {
  const [sample] = await rows<{ id: string }>(
    "select id from api.records where kind = 'sample' limit 1",
    [],
  )

  const alias = `OLD-${randomUUID().slice(0, 6)}`

  const stored = () =>
    rows<{ alias: string }>(
      'select alias from api.record_aliases where record_id = $1 and alias = $2',
      [sample.id, alias],
    )

  await page.goto(`/samples/${sample.id}`)
  await waitForHydration(page)

  const addAnother = page.getByRole('button', { name: 'Add another name' })
  const nameField = page.getByPlaceholder('Supplier code, old ID…')

  // The page may still be settling when the button first shows, so press it
  // again until the field is there.
  await expect(async () => {
    if (await addAnother.isVisible()) await addAnother.click({ timeout: 2000 })
    await expect(nameField).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 20_000 })

  // Typing, not fill(): Playwright's scroll into view stalls in the inspector
  // under the page's smooth scrolling.
  await nameField.focus()
  await page.keyboard.type(alias)
  await page.keyboard.press('Enter')
  await expect.poll(stored).toHaveLength(1)
  await expect(page.getByText(alias, { exact: true })).toBeVisible()

  await page.getByRole('button', { name: `Remove ${alias}` }).click()
  await expect.poll(stored).toHaveLength(0)
})

test('a shipment’s details are edited and a cleared field stays cleared', async ({
  page,
}) => {
  const counterparty = `Lab ${randomUUID().slice(0, 6)}`
  await page.goto('/shipments')
  await waitForHydration(page)

  await rpc(page, 'create_shipment', {
    p_direction: 'outbound',
    p_counterparty: counterparty,
    p_items: [{ title: 'Vial', quantity: 2, unit: 'ea' }],
    p_carrier: 'FedEx',
    p_tracking_reference: 'TRK-1',
  })

  const stored = () =>
    rows<{ counterparty: string; carrier: string | null; status: string }>(
      'select counterparty, carrier, status from api.shipments where counterparty = $1 or counterparty = $2',
      [counterparty, `${counterparty} B`],
    )

  await page.reload()
  await waitForHydration(page)
  await page.getByText(counterparty, { exact: true }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()

  const dialog = page.getByRole('dialog')
  await dialog
    .getByRole('textbox', { name: /^(Sending to|Coming from)/ })
    .fill(`${counterparty} B`)
  await dialog.getByRole('textbox', { name: 'Carrier' }).fill('')
  await dialog.getByRole('button', { name: 'Save changes' }).click()

  await expect
    .poll(stored)
    .toEqual([
      { counterparty: `${counterparty} B`, carrier: null, status: 'draft' },
    ])
})

test('a repeating booking is edited and its upcoming bookings are made again', async ({
  page,
}) => {
  const title = `Weekly ${randomUUID().slice(0, 6)}`

  const [instrument] = await rows<{ id: string }>(
    'select id from api.instruments where retired_at is null and out_of_service_at is null order by created_at limit 1',
    [],
  )

  const start = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)

  await page.goto('/schedule')
  await waitForHydration(page)

  await rpc(page, 'create_recurring_schedule', {
    p_kind: 'booking',
    p_title: title,
    p_frequency: 'weekly',
    p_starts_on: start,
    p_timezone: 'UTC',
    p_interval_count: 1,
    p_weekdays: [1, 2, 3, 4, 5, 6, 7],
    p_max_occurrences: 60,
    p_resource_id: instrument.id,
    p_start_time: '09:00',
    p_end_time: '10:00',
  })

  const schedule = () =>
    rows<{ title: string; interval_count: number; max_occurrences: number }>(
      'select title, interval_count, max_occurrences from api.recurring_schedules where title like $1',
      [`${title}%`],
    )

  await page.reload()
  await waitForHydration(page)
  await page.getByRole('button', { name: 'Repeating', exact: true }).click()
  await page.getByRole('button', { name: `Actions for ${title}` }).click()
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: `Edit ${title}` })
  await dialog.getByRole('textbox', { name: 'Name' }).fill(`${title} B`)
  await dialog.getByRole('spinbutton', { name: 'Times' }).fill('40')
  await dialog.getByRole('button', { name: 'Save changes' }).click()

  await expect
    .poll(schedule)
    .toEqual([{ title: `${title} B`, interval_count: 1, max_occurrences: 40 }])
})

test('a box position is set aside, freed, and a sample is taken out of its position', async ({
  page,
}) => {
  const [box] = await rows<{ id: string }>(
    "select id from api.storage_boxes where name = 'Box 15'",
    [],
  )

  const position = (label: string) =>
    rows<{ status: string; occupied_record_id: string | null }>(
      'select status, occupied_record_id from api.storage_positions where box_id = $1 and label = $2',
      [box.id, label],
    )

  await page.goto('/settings/lab/storage')
  await waitForHydration(page)
  await page.getByText('Fridge F-2', { exact: true }).click()
  await page.keyboard.press('ArrowRight')
  await page.getByText('Shelf 3', { exact: true }).click()
  await page.keyboard.press('ArrowRight')
  await page.getByText('Rack 1', { exact: true }).click()
  await page.keyboard.press('ArrowRight')
  await page.getByText('Box 15', { exact: true }).click()

  await page.getByRole('button', { name: 'Position B1' }).click()
  await page.getByRole('menuitem', { name: 'Set aside (quarantined)' }).click()
  await expect
    .poll(async () => (await position('B1'))[0].status)
    .toBe('quarantined')

  await page.getByRole('button', { name: 'Position B1' }).click()
  await page.getByRole('menuitem', { name: 'Mark available' }).click()
  await expect
    .poll(async () => (await position('B1'))[0].status)
    .toBe('available')

  const [taken] = await position('A1')
  expect(taken.status).toBe('occupied')

  await page.getByRole('button', { name: /^Position A1/ }).click()
  await page.getByRole('menuitem', { name: /^Take .* out$/ }).click()
  await page.getByRole('button', { name: 'Take out', exact: true }).click()
  await expect
    .poll(async () => (await position('A1'))[0])
    .toEqual({ status: 'available', occupied_record_id: null })
})

test('a plate layout is saved from the new run dialog and starts the next one', async ({
  page,
}) => {
  const name = `Layout ${randomUUID().slice(0, 6)}`

  const text =
    'well,role,sample,concentration,unit,dilution\nA1,negative,,,,\nA2,positive,,,,'

  const stored = () =>
    rows<{ name: string }>(
      'select name from api.plate_layout_templates where name = $1',
      [name],
    )

  await page.goto('/plates')
  await waitForHydration(page)
  await page.getByRole('button', { name: 'New plate run' }).click()

  const dialog = page.getByRole('dialog', { name: 'New plate run' })
  await dialog.locator('select').first().selectOption({ index: 1 })
  await dialog.locator('textarea[rows="3"]').fill(text)
  await dialog.getByRole('button', { name: 'Save this layout' }).click()
  await dialog.getByRole('textbox', { name: 'Layout name' }).fill(name)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(stored).toEqual([{ name }])

  await page.reload()
  await waitForHydration(page)
  await page.getByRole('button', { name: 'New plate run' }).click()

  const next = page.getByRole('dialog', { name: 'New plate run' })
  await next
    .getByRole('combobox', { name: 'Start from a saved layout' })
    .selectOption({ label: name })
  await expect(next.locator('textarea[rows="3"]')).toHaveValue(text)
})

test('a room added in settings can be booked from the Schedule', async ({
  page,
}) => {
  const code = `B${randomUUID().slice(0, 6)}`
  const name = `Hood ${code}`
  const title = `Booking ${code}`

  await page.goto('/settings/lab/instruments')
  await waitForHydration(page)
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  const add = page.getByRole('dialog', { name: 'Add a room, hood or bench' })
  await add.getByRole('textbox', { name: 'Name' }).fill(name)
  await add.getByRole('textbox', { name: 'Code' }).fill(code)
  await add.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText(name, { exact: true })).toBeVisible()

  await page.goto('/schedule')
  await waitForHydration(page)
  await expect(page.getByText(name, { exact: true }).first()).toBeVisible()

  await page.getByRole('button', { name: 'Book instrument' }).click()

  const dialog = page.getByRole('dialog')
  await pickRecord(
    page,
    dialog.getByRole('button', { name: /Instrument or room/ }),
    new RegExp(name),
  )
  await dialog.getByRole('textbox', { name: /What/ }).fill(title)
  await dialog.getByRole('button', { name: 'Book', exact: true }).click()

  await expect
    .poll(async () => {
      const found = await rows<{ resource: string }>(
        'select r.name as resource from api.calendar_bookings b join api.calendar_resources r on r.id = b.resource_id where b.title = $1',
        [title],
      )

      return found.map((row) => row.resource)
    })
    .toEqual([name])
})
