import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { open, signIn, uniqueName, withAdminDb } from './helpers'

test.setTimeout(180_000)
test.use({ viewport: { width: 1440, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

const primary = (page: Page) => page.getByTestId('new-primary')

const panes = (page: Page) =>
  page
    .getByRole('region', { name: 'Workspace', exact: true })
    .locator('[data-workspace-pane]')

interface MaterialRow {
  id: string
  identifier: string
  quantity: number | null
  supplier: string | null
  unit: string | null
}

async function materialNamed(title: string): Promise<MaterialRow | null> {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<MaterialRow>(
      `select id, identifier,
              (properties->>'quantity')::numeric::float8 as quantity,
              properties->>'supplier' as supplier,
              properties->>'unit' as unit
         from api.records
        where kind = 'material' and title = $1`,
      [title],
    )

    return rows[0] ?? null
  })
}

test('MAT-NEW-01 a new material is added from the + button, then more stock is received onto it', async ({
  page,
}) => {
  const name = uniqueName('Journey buffer')

  await open(page, '/materials')
  await expect(page.getByRole('row').nth(1)).toBeVisible()

  // The + names what it makes on this page, and the header keeps Receive lot
  // for stock of a material the lab already holds.
  await expect(primary(page)).toHaveText(/New material/)
  await expect(page.getByRole('button', { name: 'Receive lot' })).toBeVisible()

  // Nothing is made until the form is valid.
  await primary(page).click()
  const dialog = page.getByRole('dialog', { name: 'New material' })
  await dialog.getByRole('button', { name: 'Add material' }).click()
  await expect(dialog.getByText('Enter the material name.')).toBeVisible()
  await expect(
    dialog.getByText('Enter a quantity greater than zero.'),
  ).toBeVisible()
  expect(await materialNamed(name)).toBeNull()

  await dialog.getByRole('textbox', { name: /^Material/ }).fill(name)
  await dialog.getByRole('textbox', { name: /^Supplier/ }).fill('Journey Labs')
  await dialog.getByRole('spinbutton', { name: /^Quantity/ }).fill('5')
  await dialog.getByRole('textbox', { name: /^Unit/ }).fill('mL')
  await dialog.getByRole('button', { name: 'Add material' }).click()
  await expect(dialog).toBeHidden()

  // It exists with the details that were typed...
  await expect.poll(async () => (await materialNamed(name))?.quantity).toBe(5)

  const created = await materialNamed(name)
  expect(created?.supplier).toBe('Journey Labs')
  expect(created?.unit).toBe('mL')

  // ...and the page lands on it, in the inspector.
  await expect(page).toHaveURL(new RegExp(`selected=${created?.id}`))
  const inspector = page.getByRole('complementary', { name: 'Material lot' })
  await expect(inspector.getByText(name)).toBeVisible()

  // Receive lot adds stock to that same material rather than making another.
  await page.getByRole('button', { name: 'Receive lot' }).click()
  const receive = page.getByRole('dialog', { name: 'Receive lot' })
  await expect(
    receive.getByRole('button', { name: /^Material/ }),
  ).toContainText(created?.identifier ?? '')
  await receive.getByRole('spinbutton', { name: /^Quantity/ }).fill('3')
  await receive.getByRole('button', { name: 'Receive', exact: true }).click()
  await expect(receive).toBeHidden()

  await expect.poll(async () => (await materialNamed(name))?.quantity).toBe(8)

  const count = await withAdminDb(async (db) => {
    const { rows } = await db.query<{ n: number }>(
      "select count(*)::int as n from api.records where kind = 'material' and title = $1",
      [name],
    )

    return rows[0]?.n
  })

  expect(count).toBe(1)

  // Its own page opens from the list.
  await open(page, `/materials/${created?.id}`)
  await expect(page.getByRole('heading', { name })).toBeVisible()
})

test('MAT-NEW-02 the old model address for a material opens the New material form', async ({
  page,
}) => {
  await open(page, '/models/material/records/new')
  await expect(page).toHaveURL(/\/materials/)
  await expect(page.getByRole('dialog', { name: 'New material' })).toBeVisible()
})

interface ShipmentRow {
  number: number
  status: string
  carrier: string | null
  condition_note: string | null
  cancel_reason: string | null
}

async function shipmentWith(counterparty: string): Promise<ShipmentRow | null> {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<ShipmentRow>(
      `select number, status, carrier, condition_note, cancel_reason
         from api.shipments where counterparty = $1`,
      [counterparty],
    )

    return rows[0] ?? null
  })
}

async function itemArrived(counterparty: string): Promise<boolean | null> {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ received: boolean | null }>(
      `select i.received
         from api.shipment_items i
         join api.shipments s on s.id = i.shipment_id
        where s.counterparty = $1`,
      [counterparty],
    )

    return rows[0]?.received ?? null
  })
}

async function newDraftShipment(
  page: Page,
  counterparty: string,
  direction: 'inbound' | 'outbound',
): Promise<void> {
  await open(page, '/shipments')
  await primary(page).click()
  const dialog = page.getByRole('dialog', { name: 'New shipment' })
  await dialog
    .getByRole('combobox', { name: 'Direction' })
    .selectOption(direction)
  await dialog
    .getByRole('textbox', { name: /^(Sending to|Coming from)/ })
    .fill(counterparty)
  await dialog
    .getByRole('textbox', { name: /^Carrier/ })
    .fill('Journey Express')
  await dialog.getByRole('button', { name: 'Add a line' }).click()
  await dialog.getByRole('textbox', { name: 'What' }).fill('Journey vial')
  await dialog.getByRole('textbox', { name: 'Amount' }).fill('2')
  await dialog.getByRole('button', { name: 'Save shipment' }).click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(async () => (await shipmentWith(counterparty))?.status)
    .toBe('draft')
}

test('SHP-PAGE-01 a shipment has its own page: open it from the list, send it, edit it, receive it', async ({
  page,
}) => {
  const counterparty = uniqueName('Journey Lab')

  await newDraftShipment(page, counterparty, 'inbound')
  const made = await shipmentWith(counterparty)
  const reference = `SHP-${String(made?.number).padStart(4, '0')}`

  // The list row opens a page with an address, not a pop-up.
  await page
    .getByPlaceholder(/Search shipments/)
    .first()
    .fill(counterparty)
  const row = page.getByRole('row', { name: new RegExp(counterparty) })
  await expect(row).toBeVisible()
  await row.getByText(counterparty).click()
  await expect(page).toHaveURL(new RegExp(`/shipments/${reference}$`))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: counterparty })).toBeVisible()
  await expect(page.getByText('Being packed')).toBeVisible()
  await expect(page.getByRole('row', { name: /Journey vial/ })).toBeVisible()

  // Send it: the draft becomes in transit, on the page and in the database.
  await page.getByRole('button', { name: 'Mark on its way' }).click()
  await expect(page.getByText('In transit').first()).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Receive', exact: true }),
  ).toBeVisible()
  expect((await shipmentWith(counterparty))?.status).toBe('in_transit')

  // Edit it: the carrier changes and the Details tab shows it.
  await page.getByRole('button', { name: 'More shipment actions' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  const edit = page.getByRole('dialog', { name: `Edit ${reference}` })
  await edit.getByRole('textbox', { name: /^Carrier/ }).fill('Changed Courier')
  await edit.getByRole('button', { name: 'Save changes' }).click()
  await expect(edit).toBeHidden()
  await expect
    .poll(async () => (await shipmentWith(counterparty))?.carrier)
    .toBe('Changed Courier')
  await page.getByRole('tab', { name: 'Details' }).click()
  await expect(page.getByText('Changed Courier').first()).toBeVisible()

  // Receive it with the vial missing: the manifest records what did not arrive.
  await page.getByRole('button', { name: 'Receive', exact: true }).click()
  const receive = page.getByRole('dialog', { name: `Receive ${reference}` })
  await receive.getByRole('checkbox', { name: 'Arrived' }).uncheck()
  await receive
    .getByRole('textbox', { name: /How did it arrive/ })
    .fill('Box was crushed')
  await receive.getByRole('button', { name: 'Confirm receipt' }).click()
  await expect(receive).toBeHidden()

  await expect
    .poll(async () => (await shipmentWith(counterparty))?.status)
    .toBe('received')
  expect((await shipmentWith(counterparty))?.condition_note).toBe(
    'Box was crushed',
  )
  expect(await itemArrived(counterparty)).toBe(false)
  await expect(
    page.getByRole('button', { name: 'Receive', exact: true }),
  ).toHaveCount(0)
  await page.getByRole('tab', { name: /^Manifest/ }).click()
  await expect(page.getByText('Not arrived')).toBeVisible()

  // The same page opens straight from its address, and from search.
  await open(page, `/shipments/${reference}`)
  await expect(page.getByRole('heading', { name: counterparty })).toBeVisible()

  await open(page, `/search?q=${encodeURIComponent(counterparty)}`)
  const hit = page.getByRole('link', { name: new RegExp(counterparty) }).first()
  await expect(hit).toBeVisible()
  await hit.click()
  await expect(page).toHaveURL(new RegExp(`/shipments/${reference}$`))
})

test('SHP-PAGE-02 a shipment ID is a link that peeks and opens beside, and a draft can be cancelled', async ({
  page,
}) => {
  const counterparty = uniqueName('Journey Cancel')

  await newDraftShipment(page, counterparty, 'outbound')
  const made = await shipmentWith(counterparty)
  const reference = `SHP-${String(made?.number).padStart(4, '0')}`

  await page
    .getByPlaceholder(/Search shipments/)
    .first()
    .fill(counterparty)
  const link = page.getByRole('link', { name: reference })
  await expect(link).toHaveAttribute('href', `/shipments/${reference}`)

  // The list is replaced once more when the typed search comes back from the
  // server, which drops focus and closes a peek opened just before it. Hover,
  // focus and press again until the peek stays, as a person would.
  const peek = page.getByRole('dialog', { name: `Peek ${reference}` })

  await expect(async () => {
    await link.hover()
    await link.focus()
    await page.keyboard.press('Space')
    await expect(peek).toBeVisible({ timeout: 2000 })
  }).toPass()

  await expect(peek.getByText(counterparty)).toBeVisible()
  await expect(peek.getByText('Sending')).toBeVisible()
  await page.keyboard.press('Escape')

  // Alt-click opens it in a second pane.
  await expect(panes(page)).toHaveCount(1)
  await link.click({ modifiers: ['Alt'] })
  await expect(panes(page)).toHaveCount(2)
  await expect(
    panes(page).nth(1).getByRole('heading', { name: counterparty }),
  ).toBeVisible()

  // Cancel it from its own page, with a reason.
  await open(page, `/shipments/${reference}`)
  await page.getByRole('button', { name: 'More shipment actions' }).click()
  await page.getByRole('menuitem', { name: 'Cancel shipment' }).click()
  const cancel = page.getByRole('dialog', { name: `Cancel ${reference}` })
  await cancel.getByRole('textbox').fill('Sent by mistake')
  await cancel.getByRole('button', { name: 'Cancel it' }).click()
  await expect(cancel).toBeHidden()

  await expect
    .poll(async () => (await shipmentWith(counterparty))?.status)
    .toBe('cancelled')
  expect((await shipmentWith(counterparty))?.cancel_reason).toBe(
    'Sent by mistake',
  )
  await expect(
    page.getByText('This shipment was cancelled: Sent by mistake'),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: /^Mark/ })).toHaveCount(0)
})

test('SHP-PAGE-03 a shipment that does not exist says so, and + on a shipment page opens a new one', async ({
  page,
}) => {
  await open(page, '/shipments/SHP-9999')
  await expect(page.getByText('Shipment not found').first()).toBeVisible()

  await open(page, '/shipments/SHP-0007')
  await expect(
    page.getByRole('heading', { name: 'Progen Biotechnik' }),
  ).toBeVisible()
  await primary(page).click()
  await expect(page).toHaveURL(/\/shipments$/)
  await expect(page.getByRole('dialog', { name: 'New shipment' })).toBeVisible()
})
