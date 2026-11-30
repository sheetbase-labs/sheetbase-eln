import { expect, test } from 'playwright/test'
import {
  open,
  pickRecord,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './journeys/helpers'

test.use({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 })
test.setTimeout(90_000)

const region = (page: import('playwright/test').Page) =>
  page.getByRole('region', { name: 'Workspace', exact: true })

async function menu(
  page: import('playwright/test').Page,
  pane: import('playwright/test').Locator,
  item: RegExp,
) {
  await pane.getByRole('button', { name: /^More actions for/ }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

test('splits compose a grid of real pages and survive a reload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 2560, height: 1800 })
  await signIn(page)
  await open(page, '/samples')
  // The pane menus take clicks only once the page has hydrated; a click
  // before that is lost and the menu never opens.
  await waitForHydration(page)
  const workspace = region(page)
  const panes = workspace.locator('[data-workspace-pane]')
  await expect(panes).toHaveCount(1)

  // One pane: nothing to number, nothing to close.
  const onlyHeader = panes.nth(0).locator('[data-pane-header]')
  await expect(
    onlyHeader.getByRole('button', { name: /^Focus pane/ }),
  ).toHaveCount(0)
  await expect(
    onlyHeader.getByRole('button', { name: /^Close .* pane$/ }),
  ).toHaveCount(0)
  await onlyHeader.getByRole('button', { name: /^More actions for/ }).click()
  await expect(page.getByRole('menuitem', { name: 'Close pane' })).toHaveCount(
    0,
  )
  await page.keyboard.press('Escape')

  await menu(page, panes.nth(0), /^Split right/)
  // Two panes: each is numbered and can close.
  await expect(
    onlyHeader.getByRole('button', { name: /^Focus pane 1/ }),
  ).toBeVisible()
  await expect(
    panes
      .nth(1)
      .locator('[data-pane-header]')
      .getByRole('button', { name: /^Close .* pane$/ }),
  ).toBeVisible()
  await menu(page, panes.nth(0), /^Split below/)
  await menu(page, panes.nth(2), /^Split below/)
  await expect(panes).toHaveCount(4)
  await expect(
    workspace.getByRole('heading', { name: 'Samples', exact: true }),
  ).toHaveCount(4)
  const visible = () =>
    panes.evaluateAll((elements) =>
      elements.every((element) => {
        const box = element.getBoundingClientRect()
        return (
          box.width >= 280 &&
          box.height >= 280 &&
          box.right <= innerWidth &&
          box.bottom <= innerHeight
        )
      }),
    )
  await expect.poll(visible).toBe(true)
  // The workspace mounts after hydration, so wait for it before counting.
  await page.reload()
  await waitForHydration(page)
  await expect(panes).toHaveCount(4)
  await expect.poll(visible).toBe(true)
})

test('layout presets rearrange panes without losing any of them', async ({
  page,
}) => {
  await signIn(page)
  await open(page, '/samples')
  const workspace = region(page)
  const panes = workspace.locator('[data-workspace-pane]')
  await menu(page, panes.nth(0), /^Split right/)
  await menu(page, panes.nth(0), /^Split right/)
  await expect(panes).toHaveCount(3)
  await workspace
    .getByRole('group', { name: 'Layout presets' })
    .getByRole('button', { name: /rows/i })
    .first()
    .click()
  await expect(panes).toHaveCount(3)
  await expect
    .poll(async () => {
      const boxes = await panes.evaluateAll((elements) =>
        elements.map((element) => element.getBoundingClientRect().x),
      )
      return new Set(boxes.map(Math.round)).size
    })
    .toBe(1)
})

test('actual pages stay independent through splitting, navigation, resizing and reload', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const dataset = await withAdminDb(async (db) => {
    const result = await db.query<{ id: string; name: string }>(
      `select id, name from api.datasets where workspace_id = '00000000-0000-4000-8000-000000000300' and lifecycle = 'active' order by name limit 1`,
    )
    const row = result.rows[0]
    if (!row) throw new Error('Seeded dataset required')
    return row
  })
  await signIn(page)
  await open(page, `/datasets/${dataset.id}`)
  const workspace = region(page)
  await expect(workspace).toBeVisible()
  const panes = workspace.locator('[data-workspace-pane]')
  await menu(page, panes.nth(0), /^Split right/)
  await expect(panes).toHaveCount(2)
  await expect
    .poll(async () => {
      const first = await panes.nth(0).boundingBox()
      const second = await panes.nth(1).boundingBox()
      return Boolean(
        first &&
        second &&
        second.x >= first.x + first.width - 2 &&
        Math.abs(second.y - first.y) < 2 &&
        second.x + second.width <= 1600,
      )
    })
    .toBe(true)
  for (const index of [0, 1]) {
    await expect(
      panes
        .nth(index)
        .getByRole('heading', { name: dataset.name, exact: true }),
    ).toBeVisible()
  }

  const separator = workspace.getByLabel('Resize panes')
  const initialWidth = (await panes.nth(0).boundingBox())!.width
  await separator.focus()
  await page.keyboard.press('ArrowRight')
  await expect
    .poll(async () => (await panes.nth(0).boundingBox())!.width)
    .toBeGreaterThan(initialWidth)

  // Sidebar navigation drives the focused pane only.
  await page.getByRole('link', { name: 'Samples', exact: true }).click()
  await expect(
    workspace
      .locator('[data-workspace-pane][data-workspace-focused]')
      .getByRole('heading', { name: 'Samples', exact: true }),
  ).toBeVisible()
  await expect(
    workspace.getByRole('heading', { name: dataset.name, exact: true }),
  ).toHaveCount(1)

  // Maximise is the header's button; the More menu does not repeat it.
  await panes
    .nth(0)
    .getByRole('button', { name: /^More actions for/ })
    .click()
  await expect(page.getByRole('menuitem', { name: /^Maximise/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  const header = panes.nth(0).locator('[data-pane-header]')
  await header.getByRole('button', { name: 'Maximise', exact: true }).click()
  await header
    .getByRole('button', { name: 'Restore layout', exact: true })
    .click()
  await page.reload()
  await waitForHydration(page)
  await expect(panes).toHaveCount(2)

  // Narrow viewports show one pane with number chips to switch.
  await page.setViewportSize({ width: 600, height: 900 })
  await expect(
    workspace.getByRole('group', { name: 'Panes', exact: true }),
  ).toBeVisible()
  await page.setViewportSize({ width: 1600, height: 1000 })
  await expect(panes.nth(0)).toBeVisible()
  await expect(panes.nth(1)).toBeVisible()

  await panes
    .nth(1)
    .getByRole('button', { name: /^Close .* pane$/ })
    .click()
  await expect(panes).toHaveCount(1)
  expect(errors).toEqual([])
})

test('unsaved chart edits ask Save, Discard or Cancel before a pane closes', async ({
  page,
}) => {
  const datasetId = await withAdminDb(async (db) => {
    const result = await db.query<{ id: string }>(
      `select id from api.datasets where workspace_id = '00000000-0000-4000-8000-000000000300' and name = 'ELISA capsid titre and turbidity' and lifecycle = 'active' limit 1`,
    )
    if (!result.rows[0]) throw new Error('Seeded ELISA dataset required')
    return result.rows[0].id
  })
  await signIn(page)
  await open(page, `/analysis/new?dataset=${datasetId}`)
  const workspace = region(page)
  await expect(
    workspace.getByRole('heading', { name: 'Analysis Studio', exact: true }),
  ).toBeVisible()
  const panes = workspace.locator('[data-workspace-pane]')
  await menu(page, panes.nth(0), /^Split right/)
  await expect(panes).toHaveCount(2)
  const field = panes.nth(1).getByLabel('Y axis field', { exact: true })
  const original = await field.getAttribute('data-value')
  await pickRecord(page, field, 'Turbidity')
  expect(await field.getAttribute('data-value')).not.toBe(original)
  await expect(
    panes.nth(0).getByLabel('Y axis field', { exact: true }),
  ).toHaveAttribute('data-value', original ?? '')
  await panes
    .nth(1)
    .getByRole('button', { name: 'Close Analysis Studio pane' })
    .click()
  // Closing asks what to do with the unsaved chart; Cancel keeps the pane.
  const prompt = page.getByRole('alertdialog', { name: 'Save your changes?' })
  await expect(prompt).toBeVisible()
  await prompt.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(panes).toHaveCount(2)
  // The header offers Save too; saving clears the unsaved state.
  await panes
    .nth(1)
    .getByRole('group', { name: 'Unsaved changes' })
    .getByRole('button', { name: 'Save', exact: true })
    .click()
  await expect(
    page.getByText('Analysis view saved', { exact: true }),
  ).toBeVisible()
  await expect(
    panes.nth(1).getByRole('group', { name: 'Unsaved changes' }),
  ).toHaveCount(0)
  await panes
    .nth(1)
    .getByRole('button', { name: 'Close Analysis Studio pane' })
    .click()
  await expect(panes).toHaveCount(1)

  // Discard from the close prompt throws the edit away and closes the pane.
  await menu(page, panes.nth(0), /^Split right/)
  await expect(panes).toHaveCount(2)
  await pickRecord(
    page,
    panes.nth(1).getByLabel('Y axis field', { exact: true }),
    'Turbidity',
  )
  await panes
    .nth(1)
    .getByRole('button', { name: 'Close Analysis Studio pane' })
    .click()
  await prompt.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(panes).toHaveCount(1)
})

test("the browser's Back and Forward step the focused pane through its pages", async ({
  page,
}) => {
  await signIn(page)
  await open(page, '/samples')
  const workspace = region(page)
  const pane = workspace.locator('[data-workspace-pane]').first()
  await expect(
    pane.getByRole('heading', { name: 'Samples', exact: true }),
  ).toBeVisible()
  // The sidebar link also carries a badge ("Datasets 3 errors"), so match its start.
  await page
    .getByRole('navigation', { name: 'Main', exact: true })
    .getByRole('link', { name: /^Datasets/ })
    .click()
  await expect(
    pane.getByRole('heading', { name: 'Datasets', exact: true }),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/datasets/)

  await page.goBack()
  await expect(
    pane.getByRole('heading', { name: 'Samples', exact: true }),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/samples/)

  await page.goForward()
  await expect(
    pane.getByRole('heading', { name: 'Datasets', exact: true }),
  ).toBeVisible()
})
