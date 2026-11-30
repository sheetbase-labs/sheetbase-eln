/**
 * The inventory lists (Samples, Materials, Registry, Instruments, Shipments,
 * Plates, Incidents) after the UI justification pass: one door for each job, no
 * second way to filter, views that are not filters set apart, and every action
 * that moved still doing its work. Each journey checks the state after each step,
 * not only that a control appears.
 */
import { expect, test } from 'playwright/test'
import type { Locator, Page } from 'playwright/test'

import { open, pickRecord, signIn } from './helpers'

test.setTimeout(120_000)
test.use({ viewport: { width: 1440, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

/** Wait until the list shows rows rather than its loading placeholder. */
async function rowsLoaded(page: Page): Promise<void> {
  await expect(page.getByRole('row').nth(1)).toBeVisible()
  await expect(page.getByRole('row', { name: 'Loading...' })).toHaveCount(0)
}

/** The data rows on screen, without the header row. */
async function dataRows(page: Page): Promise<number> {
  return (await page.getByRole('row').count()) - 1
}

/** The number a tab shows beside its name, once the count has loaded. */
async function tabCount(page: Page, name: string): Promise<number> {
  const tab = page
    .getByRole('link', { name: new RegExp(`^${name}\\b`) })
    .or(page.getByRole('tab', { name: new RegExp(`^${name}\\b`) }))
    .first()

  await expect(tab).toHaveText(/\d/)

  const text = await tab.innerText()

  return Number(text.replace(/\D+/g, ' ').trim().split(' ').at(-1))
}

/** Put a list row's record in the inspector, whether or not it opens itself. */
async function inspect(page: Page, inspector: Locator): Promise<void> {
  await rowsLoaded(page)

  // The inspector waits to be asked, and a row click opens the record, so
  // the first row is picked by link, as `?selected=` does.
  await expect(inspector).toBeHidden()
  const href = await page
    .getByRole('row')
    .nth(1)
    .getByRole('link')
    .first()
    .getAttribute('href')
  const url = new URL(page.url())
  url.searchParams.set('selected', href?.split('/').at(-1) ?? '')
  await open(page, `${url.pathname}${url.search}`)
  await expect(inspector).toBeVisible()
}

test('INV-01 Materials: one Receive lot door, a lot is chosen in the dialog and its stock rises', async ({
  page,
}) => {
  await open(page, '/materials')
  await rowsLoaded(page)
  await expect(page.getByRole('button', { name: 'Receive lot' })).toBeVisible()
  // Registering and receiving are one action, and Orders and Spend are other
  // views, not filters of the lots.
  await expect(page.getByRole('button', { name: 'Register lot' })).toHaveCount(
    0,
  )
  await expect(page.getByRole('link', { name: /^Orders/ })).toBeVisible()

  // The lot to receive into: the first row, named by its ID and its link.
  const row = page.getByRole('row').nth(1)
  const lotId = (await row.getByRole('link').first().innerText()).trim()

  const lotUuid = (await row.getByRole('link').first().getAttribute('href'))
    ?.split('/')
    .at(-1)

  // Its stock, before: read from the lot's own inspector.
  await open(page, `/materials?selected=${lotUuid}`)
  const inspector = page.getByRole('complementary', { name: 'Material lot' })
  await expect(
    inspector.getByRole('button', { name: 'Receive stock' }),
  ).toBeVisible()
  await expect(inspector.getByRole('link', { name: 'Open lot' })).toHaveCount(0)
  const stock = inspector.getByText(/^\d+(\.\d+)? of \d+/).first()
  const before = await stock.innerText()

  await page.getByRole('button', { name: 'Receive lot' }).click()
  const dialog = page.getByRole('dialog', { name: 'Receive lot' })
  // It starts on a new lot, with that lot's form.
  await expect(dialog.getByLabel(/^Material/)).toBeVisible()
  await pickRecord(
    page,
    dialog.getByRole('button', { name: /^Lot/ }),
    new RegExp(lotId),
  )
  // Choosing a lot in stock swaps the form for the quantity received.
  await expect(dialog.getByLabel(/^Material/)).toHaveCount(0)
  await dialog.getByLabel(/^Quantity/).fill('1')
  await dialog.getByRole('button', { name: 'Receive', exact: true }).click()
  await expect(dialog).toBeHidden()

  // The stock the inspector states has changed.
  await expect.poll(async () => stock.innerText()).not.toBe(before)
})

test('INV-02 Samples: one Import door with two ways in, labels print from the selection', async ({
  page,
}) => {
  await open(page, '/samples')
  await rowsLoaded(page)
  await expect(page.getByRole('button', { name: 'Print labels' })).toHaveCount(
    0,
  )
  await expect(page.getByRole('button', { name: 'Paste a list' })).toHaveCount(
    0,
  )

  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(
    page.getByRole('menuitem', { name: 'Import a file' }),
  ).toBeVisible()
  await page.getByRole('menuitem', { name: 'Paste a list' }).click()
  await expect(page).toHaveURL(/bulk=true/)
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page).not.toHaveURL(/bulk=true/)

  // Ticking a row brings Print labels into the selection bar, and it opens.
  await page
    .getByRole('row')
    .nth(1)
    .click({ modifiers: ['Control'] })
  await expect(
    page.getByRole('checkbox', { name: /^Select SMP-/ }).first(),
  ).toBeChecked()
  await page.getByRole('button', { name: 'Print labels' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('INV-03 Registry: no status select, no empty type tab, no all-Active column', async ({
  page,
}) => {
  await open(page, '/registry')
  await rowsLoaded(page)
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Compound/ })).toHaveCount(0)
  await expect(page.getByRole('columnheader', { name: 'Status' })).toHaveCount(
    0,
  )
  // The All tab names each entry's registry.
  await expect(
    page.getByRole('columnheader', { name: 'Registry' }),
  ).toBeVisible()
  const all = await tabCount(page, 'All')
  expect(all).toBeGreaterThan(0)

  // A type's own tab narrows the rows to it and drops the Registry column.
  await page.getByRole('tab', { name: /^AAV vector/ }).click()
  await expect(
    page.getByRole('columnheader', { name: 'Registry' }),
  ).toHaveCount(0)
  expect(await dataRows(page)).toBe(await tabCount(page, 'AAV vector'))
})

test('INV-04 Instruments: no filter row, retire from the menu and back', async ({
  page,
}) => {
  await open(page, '/instruments')
  await expect(page.getByLabel('Filter by type')).toHaveCount(0)
  await expect(page.getByLabel('Filter by how data gets in')).toHaveCount(0)
  await expect(page.getByLabel('Filter by calibration')).toHaveCount(0)
  // Usage is a view, set apart from the filter tabs.
  await expect(page.getByRole('link', { name: /^Usage/ })).toBeVisible()

  const retiredBefore = await tabCount(page, 'Retired')
  const allBefore = await tabCount(page, 'All')

  const inspector = page.getByRole('complementary', {
    name: 'Instrument details',
  })
  await inspect(page, inspector)
  await expect(
    inspector.getByRole('link', { name: 'Open record' }),
  ).toHaveCount(0)
  await expect(inspector.getByRole('combobox')).toHaveCount(0)
  await expect(
    inspector.getByRole('link', { name: 'Parser and imports' }),
  ).toHaveCount(0)

  await inspector.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Retire instrument' }).click()
  await expect.poll(() => tabCount(page, 'Retired')).toBe(retiredBefore + 1)
  await expect.poll(() => tabCount(page, 'All')).toBe(allBefore - 1)

  // Put it back through the Retired tab.
  await page.getByRole('link', { name: /^Retired/ }).click()
  await expect(page).toHaveURL(/tab=retired/)
  await rowsLoaded(page)
  const retiredId = (
    await page
      .getByRole('row')
      .nth(1)
      .getByRole('link')
      .first()
      .getAttribute('href')
  )
    ?.split('/')
    .at(-1)
  await open(page, `/instruments?tab=retired&selected=${retiredId}`)
  await expect(inspector).toBeVisible()
  await inspector.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Reinstate instrument' }).click()
  await expect.poll(() => tabCount(page, 'Retired')).toBe(retiredBefore)
})

test('INV-05 Shipments: direction is a column filter, a row opens its shipment', async ({
  page,
}) => {
  await open(page, '/shipments')
  await rowsLoaded(page)
  await expect(page.getByRole('combobox', { name: 'Direction' })).toHaveCount(0)
  await expect(
    page.getByRole('columnheader', { name: 'Direction' }),
  ).toBeVisible()
  const all = await tabCount(page, 'All')
  expect(all).toBeGreaterThan(0)
  await page.getByRole('tab', { name: /^All/ }).click()
  expect(await dataRows(page)).toBe(all)

  await page.getByRole('row').nth(1).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('INV-06 Plates: Potency, Quality and Worklists sit apart from Runs', async ({
  page,
}) => {
  await open(page, '/plates')
  await rowsLoaded(page)
  const tabs = page.getByRole('tablist')
  const names = await tabs.getByRole('tab').allInnerTexts()
  expect(names[0]).toMatch(/^Runs/)
  await expect(tabs.getByRole('tab', { name: /^Potency/ })).toBeVisible()
  await expect(tabs.getByRole('tab', { name: /^Worklists/ })).toBeVisible()
  // No run has a Z′ in the seed, so the column is gone rather than blank.
  await expect(page.getByRole('columnheader', { name: 'Z′' })).toHaveCount(0)
  await tabs.getByRole('tab', { name: /^Worklists/ }).click()
  await expect(tabs.getByRole('tab', { name: /^Worklists/ })).toHaveAttribute(
    'aria-selected',
    'true',
  )
})

test('INV-07 Incidents: Open, Closed and All tabs add up, and the button says what it reports', async ({
  page,
}) => {
  await open(page, '/incidents')
  await rowsLoaded(page)
  await expect(
    page.getByRole('button', { name: 'Report incident' }),
  ).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveCount(0)

  const open_ = await tabCount(page, 'Open')
  const closed = await tabCount(page, 'Closed')
  const all = await tabCount(page, 'All')
  expect(open_ + closed).toBe(all)
  expect(await dataRows(page)).toBe(open_)

  await page.getByRole('tab', { name: /^Closed/ }).click()
  await expect.poll(async () => await dataRows(page)).toBe(closed)
  await page.getByRole('tab', { name: /^All/ }).click()
  await expect.poll(async () => await dataRows(page)).toBe(all)

  // A row opens its incident.
  await page.getByRole('row').nth(1).click()
  await expect(page).toHaveURL(/\/models\/.+\/records\//)
})
