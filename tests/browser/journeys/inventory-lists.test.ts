import { expect, test } from 'playwright/test'
import type { Locator, Page } from 'playwright/test'

import { DESIGN_USER, open, signIn, withAdminDb } from './helpers'

test.setTimeout(120_000)
test.use({ viewport: { width: 1440, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

async function rowsLoaded(page: Page): Promise<void> {
  await expect(page.getByRole('row').nth(1)).toBeVisible()
  await expect(page.getByRole('row', { name: 'Loading...' })).toHaveCount(0)
}

async function dataRows(page: Page): Promise<number> {
  return (await page.getByRole('row').count()) - 1
}

async function tabCount(page: Page, name: string): Promise<number> {
  const tab = page
    .getByRole('link', { name: new RegExp(`^${name}\\b`) })
    .or(page.getByRole('tab', { name: new RegExp(`^${name}\\b`) }))
    .first()

  await expect(tab).toHaveText(/\d/)

  const text = await tab.innerText()

  return Number(text.replace(/\D+/g, ' ').trim().split(' ').at(-1))
}

async function inspect(page: Page, inspector: Locator): Promise<void> {
  await rowsLoaded(page)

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

test('INV-01 Materials: New material is the + door, Receive lot adds stock to the selected material', async ({
  page,
}) => {
  await open(page, '/materials')
  await rowsLoaded(page)
  await expect(page.getByTestId('new-primary')).toHaveText(/New material/)
  await expect(page.getByRole('button', { name: 'Receive lot' })).toBeVisible()

  await expect(page.getByRole('button', { name: 'Register lot' })).toHaveCount(
    0,
  )
  await expect(page.getByRole('link', { name: /^Orders/ })).toBeVisible()

  const row = page.getByRole('row').nth(1)
  const lotId = (await row.getByRole('link').first().innerText()).trim()

  const lotUuid = (await row.getByRole('link').first().getAttribute('href'))
    ?.split('/')
    .at(-1)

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

  await expect(dialog.getByRole('button', { name: /^Material/ })).toContainText(
    lotId,
  )
  await dialog.getByLabel(/^Quantity/).fill('1')
  await dialog.getByRole('button', { name: 'Receive', exact: true }).click()
  await expect(dialog).toBeHidden()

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
  // A few samples come from a pasted list or a CSV/TSV file; a whole lab's
  // exports come in through the move-in page (admins see it here too).
  await page.getByRole('menuitem', { name: 'Paste a list or file' }).click()
  await expect(page).toHaveURL(/bulk=true/)
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(
    page.getByRole('dialog').getByText('Or choose a CSV or TSV file'),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page).not.toHaveURL(/bulk=true/)

  // Name the row by its id, so a list that re-orders (a saved sort arriving,
  // another journey adding a sample) can't move the click or the check to
  // another row. Pick a seeded sample by searching for it: the newest rows
  // belong to other journeys, and background-bulk archives them while this
  // one has one ticked, which clears the tick.
  await page.getByRole('searchbox', { name: 'Search samples' }).fill('A-100')
  const first = page
    .getByRole('row')
    .filter({ hasText: /SMP-\d+/ })
    .filter({ hasText: 'A-100 filtrate' })
    .first()

  await expect(first).toBeVisible()
  const id = (await first.innerText()).match(/SMP-\d+/)?.[0]

  expect(id).toBeTruthy()
  await page
    .getByRole('row')
    .filter({ hasText: id! })
    .click({ modifiers: ['Control'] })
  await expect(
    page.getByRole('checkbox', { name: `Select ${id}` }),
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

  await expect(
    page.getByRole('columnheader', { name: 'Registry' }),
  ).toBeVisible()
  const all = await tabCount(page, 'All')
  expect(all).toBeGreaterThan(0)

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
  await expect(page).toHaveURL(/\/shipments\/SHP-\d+/)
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

  await page.getByRole('row').nth(1).click()
  await expect(page).toHaveURL(/\/records\/[0-9a-f-]{36}/)
})

test('INV-02b Samples: with a saved sort, a Ctrl-click ticks the row that was clicked', async ({
  page,
}) => {
  // The table puts rows in its own order, which can differ from the order
  // they were read in; a tick once landed on the row at the same position in
  // the read order instead. The sort is saved after signing in, which clears
  // what earlier journeys left for this person.
  await withAdminDb(async (db) => {
    await db.query(
      `insert into api.list_views(user_id, list_key, sorting)
       values ($1, 'samples', '[{"id":"name","desc":false}]')
       on conflict (user_id, list_key) do update set sorting = excluded.sorting`,
      [DESIGN_USER],
    )
  })

  try {
    await open(page, '/samples')
    await rowsLoaded(page)
    // Rows that show a sample; the table also holds spacer rows that don't.
    const samples = page.getByRole('row').filter({ hasText: /SMP-\d+/ })

    // The saved order has arrived once the rows stop moving.
    await expect(samples.nth(2)).toBeVisible()
    await expect
      .poll(async () => samples.first().innerText(), { intervals: [500] })
      .toBe(await samples.first().innerText())

    const id = (await samples.nth(1).innerText()).match(/SMP-\d+/)?.[0]

    expect(id).toBeTruthy()
    // Found by its ID, not its place: other journeys change samples at the
    // same time and the list follows their changes live. Their samples sort
    // after the seeded "A-100 filtrate" ones, so the top rows stay put.
    const clicked = samples.filter({ hasText: new RegExp(`${id}(?!\\d)`) })
    await clicked.click({ modifiers: ['Control'] })
    await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(1)
    await expect(
      page.getByRole('checkbox', { name: `Select ${id}` }),
    ).toBeChecked()

    // From the keyboard: Shift+Space ticks the focused row, the one shown
    // there and not the one at that place in the read order. Plain Space
    // peeks it instead and ticks nothing.
    const focusedId = (await samples.nth(2).innerText()).match(/SMP-\d+/)?.[0]

    const focused = samples.filter({
      hasText: new RegExp(`${focusedId}(?!\\d)`),
    })

    await focused.focus()
    await page.keyboard.press('Space')
    // Escape closes the peek, but before the peek is open it clears the
    // ticks instead, so wait for the peek itself.
    await expect(
      page.getByRole('dialog', { name: `Peek ${focusedId}` }),
    ).toBeVisible()
    await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(
      page.getByRole('dialog', { name: `Peek ${focusedId}` }),
    ).toBeHidden()
    await focused.focus()
    await page.keyboard.press('Shift+Space')
    await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(2)
    await expect(
      page.getByRole('checkbox', { name: `Select ${focusedId}` }),
    ).toBeChecked()
  } finally {
    await withAdminDb(async (db) => {
      await db.query(
        "delete from api.list_views where user_id = $1 and list_key = 'samples'",
        [DESIGN_USER],
      )
    })
  }
})
