/**
 * The lists after the UI audit: one journey per list, each asserting what a
 * person sees and what state it leaves behind, not only that a control exists.
 */
import { expect, test } from 'playwright/test'
import type { Locator, Page } from 'playwright/test'

import { open, signIn, uniqueName, withAdminDb } from './helpers'

test.setTimeout(180_000)

test.use({ viewport: { width: 1440, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

/** The names of a list's view tabs, in the order they are drawn. */
async function viewNames(nav: Locator): Promise<string[]> {
  const links = await nav.getByRole('link').allInnerTexts()

  return links.map((name) => name.replace(/\s*\d[\d,]*$/, '').trim())
}

const headers = (page: Page) => page.getByRole('columnheader')

test('Projects: the default tab is Current, Lead has no doubled dash, and there is no ⋯ menu', async ({
  page,
}) => {
  await open(page, '/projects')
  const nav = page.getByRole('navigation', { name: 'Project views' })
  await expect(nav).toBeVisible()
  expect(await viewNames(nav)).toEqual([
    'Current',
    'Mine',
    'In progress',
    'In review',
    'Archived',
  ])
  await expect(nav.getByRole('link', { name: /^Current/ })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(page.getByRole('button', { name: 'More options' })).toHaveCount(
    0,
  )

  // Archived is its own view: it lists the archived projects the Current
  // view leaves out, and its count is the number of rows.
  await expect(page.getByRole('cell', { name: 'PRJ-0159' })).toHaveCount(0)
  const archived = nav.getByRole('link', { name: /^Archived/ })
  const archivedCount = Number((await archived.innerText()).replace(/\D/g, ''))
  await archived.click()
  await expect(page).toHaveURL(/tab=archived/)
  await expect(page.getByRole('cell', { name: 'PRJ-0159' })).toBeVisible()
  await expect(page.getByRole('row')).toHaveCount(archivedCount + 1)

  // A project nobody leads reads as one dash, never "— —".
  await open(page, '/projects')
  await expect(headers(page).first()).toBeVisible()
  await expect(page.getByText('— —')).toHaveCount(0)
})

test('Experiments: four view tabs, no Open issues column, no Status column under a status grouping', async ({
  page,
}) => {
  await open(page, '/experiments')
  const nav = page.getByRole('navigation', { name: 'Experiment views' })
  await expect(nav).toBeVisible()
  expect(await viewNames(nav)).toEqual(['Open', 'Mine', 'All', 'Archived'])

  // The open list is grouped by status, so the bands say it and the column
  // does not repeat it. There is no Open issues column at all.
  await expect(
    page.getByText('In progress').locator('visible=true').first(),
  ).toBeVisible()
  await expect(headers(page).filter({ hasText: /^Status$/ })).toHaveCount(0)
  await expect(headers(page).filter({ hasText: 'Open issues' })).toHaveCount(0)

  // Next step shows only what is the viewer's to do.
  await expect(page.getByText('Waiting for review')).toHaveCount(0)
  await expect(page.getByText('Review it').first()).toBeVisible()

  // A row with an issue says so under its title.
  await expect(page.getByText(/\d+ open issues?/).first()).toBeVisible()

  // Ungrouped, the Status column comes back.
  await page.getByRole('button', { name: /^Group/ }).click()
  await page.getByRole('menuitem', { name: /None|No grouping/i }).click()
  await expect(headers(page).filter({ hasText: /^Status$/ })).toHaveCount(1)

  // Mine narrows the list to the viewer's own experiments.
  await nav.getByRole('link', { name: /^Mine/ }).click()
  await expect(page).toHaveURL(/tab=mine/)
  await expect(nav.getByRole('link', { name: /^Mine/ })).toHaveAttribute(
    'aria-current',
    'page',
  )

  // An older link that names a status tab still works and shows that tab.
  await open(page, '/experiments?tab=inreview')
  const old = page.getByRole('navigation', { name: 'Experiment views' })
  expect(await viewNames(old)).toEqual([
    'Open',
    'Mine',
    'All',
    'Archived',
    'In review',
  ])
  await expect(old.getByRole('link', { name: /^In review/ })).toHaveAttribute(
    'aria-current',
    'page',
  )
})

test('Requests: one kind of request hides the Form column, and your own requests have no Handle button', async ({
  page,
}) => {
  await open(page, '/requests')
  await expect(headers(page).first()).toBeVisible()
  // The seeded workspace has one kind of request, so a Form column would read
  // the same on every row.
  await expect(headers(page).filter({ hasText: /^Form$/ })).toHaveCount(0)

  // Someone who handles requests sees Handle on the ones waiting for them.
  await page.getByRole('tab', { name: /^To handle/ }).click()
  await expect(page.getByRole('tab', { name: /^To handle/ })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(
    page.getByRole('button', { name: 'Handle' }).first(),
  ).toBeVisible()

  // Your own requests are not yours to handle.
  await page.getByRole('tab', { name: /^My requests/ }).click()
  await expect(page.getByRole('tab', { name: /^My requests/ })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(page.getByRole('button', { name: 'Handle' })).toHaveCount(0)
})

test('Datasets: Import data is the one create action and Connect instrument is gone', async ({
  page,
}) => {
  await open(page, '/datasets')
  await expect(headers(page).first()).toBeVisible()
  const importData = page.getByText('Import data', { exact: true }).first()
  await expect(importData).toBeVisible()
  await expect(page.getByText('Connect instrument')).toHaveCount(0)
  await importData.click()
  await expect(page).toHaveURL(/\/import/)
})

test('Analysis: the Kind column is plain words with no status dot', async ({
  page,
}) => {
  await open(page, '/analysis')
  const kind = headers(page).filter({ hasText: 'Kind' })
  await expect(kind).toHaveCount(1)
  const cell = page.getByRole('row').nth(1).getByRole('cell').nth(2)
  await expect(cell).not.toBeEmpty()
  await expect(cell.locator('[data-slot="status"]')).toHaveCount(0)
})

test('Pipelines: the top bar New offers templates, and a template carries into the new pipeline', async ({
  page,
}) => {
  await open(page, '/pipelines')
  const actions = page.locator('[data-list-actions]')
  await expect(actions).toBeVisible()

  const names = (await actions.locator('a, button').allInnerTexts())
    .map((name) => name.trim())
    .filter(Boolean)

  // The top bar's New makes the pipeline: the list header carries no button of its own.
  expect(names).not.toContain('New pipeline')
  expect(names).not.toContain('Start from a template')

  await page.getByTestId('new-primary').click()
  const dialog = page.getByRole('dialog')
  const start = dialog.getByLabel('Start from')
  await expect(start).toHaveValue('')

  // Picking a template names the pipeline for it.
  await start.selectOption({ index: 1 })
  const name = await dialog.getByLabel(/^name/i).inputValue()
  expect(name.length).toBeGreaterThan(0)
  const unique = uniqueName(name)
  await dialog.getByLabel(/^name/i).fill(unique)
  await dialog.getByLabel(/^key/i).fill(`journey_${Date.now().toString(36)}`)
  await dialog.getByRole('button', { name: 'Create pipeline' }).click()

  // It lands on the new pipeline's steps, which now exists.
  await expect(page).toHaveURL(/\/pipelines\/[0-9a-f-]{36}\/steps/)
  const id = new URL(page.url()).pathname.split('/')[2] ?? ''

  const stored = await withAdminDb(async (db) => {
    const { rows } = await db.query<{ name: string }>(
      'select name from api.pipeline_definitions where id = $1',
      [id],
    )

    return rows[0]?.name
  })

  expect(stored).toBe(unique)
})

test('Protocols: one word for a live protocol, in the tab and in the Status column', async ({
  page,
}) => {
  await open(page, '/protocols')
  await expect(page.getByRole('link', { name: /^Effective/ })).toBeVisible()
  await expect(page.getByText('Effective').nth(1)).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Active' })).toHaveCount(0)
})

test('Templates: two tabs, and a template with no published version is a draft', async ({
  page,
}) => {
  await open(page, '/templates')
  const nav = page.getByRole('navigation', { name: 'Template lists' })
  await expect(nav).toBeVisible()
  expect(await viewNames(nav)).toEqual(['Active', 'Retired'])

  // No row says "v1 draft" beside an Active status.
  const rows = page.getByRole('row')

  await expect(rows.nth(1)).toBeVisible()
  // Read every row in one go: the list re-renders as it loads, and a row
  // counted a moment ago may be gone by the time it is read one by one.
  for (const text of await rows.allInnerTexts()) {
    if (/v\d+ draft/.test(text)) expect(text).not.toMatch(/\bActive\b/)
  }

  await nav.getByRole('link', { name: /^Retired/ }).click()
  await expect(page).toHaveURL(/tab=retired/)
})

test('Models: one ID column, plain type names, and no Published tab', async ({
  page,
}) => {
  await open(page, '/models')
  await expect(headers(page).first()).toBeVisible()
  await expect(headers(page).filter({ hasText: 'Record IDs' })).toHaveCount(0)
  await expect(headers(page).filter({ hasText: /^Type$/ })).toHaveCount(1)
  await expect(page.getByText('Kind of thing')).toHaveCount(0)
  await expect(page.getByText('Kind of result')).toHaveCount(0)
  await expect(page.getByText('Built in').first()).toBeVisible()

  const nav = page.getByRole('navigation', { name: 'Model lists' })
  expect(await viewNames(nav)).toEqual(['All', 'Drafts', 'Retired'])
})
