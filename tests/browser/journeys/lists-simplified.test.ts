import { expect, test } from 'playwright/test'
import type { Locator, Page } from 'playwright/test'

import {
  open,
  signIn,
  signInAsNewPerson,
  uniqueName,
  withAdminDb,
} from './helpers'

test.setTimeout(180_000)

test.use({ viewport: { width: 1440, height: 900 } })

// A person of their own: lists remember their sort and filters per person, and
// other journeys' pages, signed in as the design user, save over that. The two
// specs marked DESIGN_USER_ONLY read what is assigned to the design user.
const DESIGN_USER_ONLY = {
  annotation: { type: 'design-user', description: 'reads their assignments' },
}

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.annotations.some((a) => a.type === 'design-user')) {
    await signIn(page)
  } else {
    await signInAsNewPerson(page)
  }
})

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
  expect(await viewNames(nav)).toEqual(['Current', 'Mine', 'Archived'])
  await expect(nav.getByRole('link', { name: /^Current/ })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(page.getByRole('button', { name: 'More options' })).toHaveCount(
    0,
  )

  await expect(page.getByRole('cell', { name: 'PRJ-0159' })).toHaveCount(0)
  const archived = nav.getByRole('link', { name: /^Archived/ })
  const archivedCount = Number((await archived.innerText()).replace(/\D/g, ''))
  await archived.click()
  await expect(page).toHaveURL(/tab=archived/)
  await expect(page.getByRole('cell', { name: 'PRJ-0159' })).toBeVisible()
  await expect(page.getByRole('row')).toHaveCount(archivedCount + 1)

  await open(page, '/projects')
  await expect(headers(page).first()).toBeVisible()
  await expect(page.getByText('— —')).toHaveCount(0)
})

test(
  'Experiments: four view tabs, no Open issues column, no Status column under a status grouping',
  DESIGN_USER_ONLY,
  async ({ page }) => {
    await open(page, '/experiments')
    const nav = page.getByRole('navigation', { name: 'Experiment views' })
    await expect(nav).toBeVisible()
    expect(await viewNames(nav)).toEqual(['Open', 'Mine', 'All', 'Archived'])

    await expect(
      page.getByText('In progress').locator('visible=true').first(),
    ).toBeVisible()
    await expect(headers(page).filter({ hasText: /^Status$/ })).toHaveCount(0)
    await expect(headers(page).filter({ hasText: 'Open issues' })).toHaveCount(
      0,
    )

    await expect(page.getByText('Waiting for review')).toHaveCount(0)
    await expect(page.getByText('Review it').first()).toBeVisible()

    await expect(page.getByText(/\d+ open issues?/).first()).toBeVisible()

    await page.getByRole('button', { name: /^Group/ }).click()
    await page.getByRole('menuitem', { name: /None|No grouping/i }).click()
    await expect(headers(page).filter({ hasText: /^Status$/ })).toHaveCount(1)

    await nav.getByRole('link', { name: /^Mine/ }).click()
    await expect(page).toHaveURL(/tab=mine/)
    await expect(nav.getByRole('link', { name: /^Mine/ })).toHaveAttribute(
      'aria-current',
      'page',
    )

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
  },
)

test(
  'Requests: one kind of request hides the Form column, and your own requests have no Handle button',
  DESIGN_USER_ONLY,
  async ({ page }) => {
    await open(page, '/requests')
    await expect(headers(page).first()).toBeVisible()

    await expect(headers(page).filter({ hasText: /^Form$/ })).toHaveCount(0)

    await page.getByRole('tab', { name: /^To handle/ }).click()
    await expect(page.getByRole('tab', { name: /^To handle/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(
      page.getByRole('button', { name: 'Handle' }).first(),
    ).toBeVisible()

    await page.getByRole('tab', { name: /^My requests/ }).click()
    await expect(
      page.getByRole('tab', { name: /^My requests/ }),
    ).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('button', { name: 'Handle' })).toHaveCount(0)
  },
)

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

  expect(names).not.toContain('New pipeline')
  expect(names).not.toContain('Start from a template')

  await page.getByTestId('new-primary').click()
  const dialog = page.getByRole('dialog')
  const start = dialog.getByLabel('Start from')
  await expect(start).toHaveValue('')

  await start.selectOption({ index: 1 })
  const name = await dialog.getByLabel(/^name/i).inputValue()
  expect(name.length).toBeGreaterThan(0)
  const unique = uniqueName(name)
  await dialog.getByLabel(/^name/i).fill(unique)
  await dialog
    .getByLabel(/^short name for the api/i)
    .fill(`journey_${Date.now().toString(36)}`)
  await dialog.getByRole('button', { name: 'Create pipeline' }).click()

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

  const rows = page.getByRole('row')

  await expect(rows.nth(1)).toBeVisible()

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
  // The list opens grouped by type, so the type names head the groups.
  await expect(page.getByRole('button', { name: 'Group: Type' })).toBeVisible()
  await expect(
    page.getByRole('row', { name: /^Record type \d+$/ }),
  ).toBeVisible()
  await expect(page.getByText('Kind of thing')).toHaveCount(0)
  await expect(page.getByText('Kind of result')).toHaveCount(0)

  const nav = page.getByRole('navigation', { name: 'Model lists' })
  expect(await viewNames(nav)).toEqual(['All', 'Drafts', 'Retired'])

  // Built-in types are the last group, and a long list draws only the rows near
  // the screen, so look one up instead of counting on a short list.
  await page.getByRole('searchbox', { name: 'Search models' }).fill('sample')
  await expect(page.getByRole('row', { name: /^Built in \d+$/ })).toBeVisible()
})

test('Samples: a quick filter changes from one status to another, and back to any', async ({
  page,
}) => {
  await open(page, '/samples')
  const pills = page.getByRole('group', { name: 'Quick filters' })
  const shown = page.locator('tbody tr[data-row-id]')

  for (const status of ['Stored', 'Not placed', 'Released']) {
    await pills.getByRole('button', { name: /^Status/ }).click()
    await page.getByRole('menuitem', { name: status, exact: true }).click()
    await expect(
      pills.getByRole('button', { name: `Status: ${status}` }),
    ).toBeVisible()
    await expect(shown.first()).toContainText(status)
    await expect(shown.filter({ hasNotText: status })).toHaveCount(0)
    await expect(page.getByText(`Status is ${status}`)).toHaveCount(0)
  }

  await pills.getByRole('button', { name: /^Status/ }).click()
  await page.getByRole('menuitem', { name: 'Any', exact: true }).click()
  await expect(
    pills.getByRole('button', { name: 'Status', exact: true }),
  ).toBeVisible()
  await expect(shown.filter({ hasText: 'Stored' }).first()).toBeVisible()
})

test('Experiments: groups are named and quick filters are in reach on a laptop', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1180, height: 760 })
  await open(page, '/experiments')

  const bands = page.locator('button[data-band]')

  await expect(bands.first()).toBeInViewport()
  await expect(bands.first()).toHaveText(/[A-Za-z].*\d/)

  // The filters share the toolbar's line with Filter, not one of their own.
  const pill = page
    .getByRole('group', { name: 'Quick filters' })
    .getByRole('button', { name: 'Status', exact: true })

  const button = page.getByRole('button', { name: 'Filter', exact: true })

  await expect(pill).toBeVisible()

  const [a, b] = await Promise.all([pill.boundingBox(), button.boundingBox()])

  expect(Math.abs((a?.y ?? 0) - (b?.y ?? 100))).toBeLessThan(6)
})

test('Materials: the date column says Expires and colours only what is close', async ({
  page,
}) => {
  await open(page, '/materials')
  await expect(
    page.getByRole('columnheader', { name: 'Expires' }),
  ).toBeVisible()

  const dates = page.locator('tbody tr[data-row-id]')

  await expect(dates.first()).toBeVisible()
  // A lot months from its date is plain text, with no status dot.
  await expect(
    dates.filter({ hasNot: page.locator('[data-slot=status]') }).first(),
  ).toBeVisible()
})

test('Saved searches: tabs say who can see them, like every other list', async ({
  page,
}) => {
  await open(page, '/saved-searches')
  await page.getByRole('tab', { name: /^Only you/ }).click()
  await expect(
    page.locator('tbody tr[data-row-id]').filter({ hasText: 'Everyone' }),
  ).toHaveCount(0)
})

test('Materials and Shipments keep their dates on a 1280 px screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await open(page, '/materials')
  await expect(headers(page).filter({ hasText: /^Expires$/ })).toBeInViewport()
  await expect(headers(page).filter({ hasText: /^Stock$/ })).toBeInViewport()

  await open(page, '/shipments')
  await expect(headers(page).filter({ hasText: /^Expected$/ })).toBeInViewport()
})
