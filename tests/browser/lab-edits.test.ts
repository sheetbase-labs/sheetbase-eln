import { randomUUID } from 'node:crypto'

import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'
import { waitForHydration } from './journeys/helpers'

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

  await page.getByRole('button', { name }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Name' })
    .fill(`${name} B`)
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect
    .poll(state)
    .toEqual([{ name: `${name} B`, status: 'active', resource_type: 'room' }])

  await page.getByRole('button', { name: `${name} B` }).click()
  await page.getByRole('menuitem', { name: 'Archive' }).click()
  await expect.poll(async () => (await state())[0]?.status).toBe('inactive')

  await page.getByRole('button', { name: `${name} B` }).click()
  await page.getByRole('menuitem', { name: 'Restore' }).click()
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

  await page.getByPlaceholder('Supplier code, old ID…').fill(alias)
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
    .getByRole('textbox', { name: 'Sending to / coming from' })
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
