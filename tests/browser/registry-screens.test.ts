/**
 * The registry surface is one implementation.
 *
 * Nine list screens used to hand-roll the same `ui/table` body; every one of
 * them now renders the shared grid
 * (`src/components/inventory/registry-grid.tsx`). This spec walks all nine
 * on the design seed and asserts what the consolidation promises: the grid is
 * the table (`data-slot=data-grid-table`), it renders the tab's rows, it
 * carries the screen's accessible name, and a screen whose rows drive an
 * inspector gives its rows a keyboard control the bespoke body never had. A screen
 * left on the old markup fails here rather than in review.
 *
 * Geometry is deliberately not asserted per screen: it was measured against the
 * pre-swap build at 1440x900 (see the record's row 8), and a pixel assertion
 * here would fail on any future, legitimate density change.
 */
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { DESIGN_USER_IDS } from '../visual/design-states'
import { signInAsDesignUser } from '../visual/sign-in'

/** Every registry list screen, with the name its table carries. */
const SCREENS: { path: string; label: string; selectable: boolean }[] = [
  { path: '/protocols', label: 'Protocols', selectable: true },
  { path: '/datasets', label: 'Datasets', selectable: true },
  { path: '/experiments', label: 'Experiments', selectable: false },
  { path: '/samples', label: 'Samples', selectable: true },
  { path: '/materials', label: 'Material lots', selectable: true },
  { path: '/instruments', label: 'Instruments', selectable: true },
  { path: '/models', label: 'Models', selectable: true },
  { path: '/templates', label: 'Templates', selectable: true },
  { path: '/pipelines', label: 'Pipelines', selectable: true },
]

const table = (page: Page) => page.locator('table[data-slot=data-grid-table]')

test('every registry list screen renders the shared grid', async ({ page }) => {
  // One sign-in then a visit to every list: more than the default budget.
  test.slow()
  // The design seed's users share the fixture; one sign-in covers every route.
  await signInAsDesignUser(page, DESIGN_USER_IDS.gareth!)

  for (const screen of SCREENS) {
    await page.goto(screen.path)

    const grid = table(page)
    await expect(grid, `${screen.path} renders the shared grid`).toHaveCount(1)
    await expect(grid, `${screen.path} names its table`).toHaveAccessibleName(
      screen.label,
    )

    // The screen either has the tab's rows or says why it has none. Which of
    // the two depends on the signed-in user's project access in the seed, so
    // the assertion is that the grid resolved into one of them; the rows
    // themselves are asserted per screen in `registry-grid.test.ts` and in the
    // routes' own tests.
    const firstRow = page.locator('tbody tr[data-index]').first()
    const emptyOrRows = page
      .locator('tbody tr[data-index], [role=status]')
      .first()
    await expect(emptyOrRows, `${screen.path} resolves its body`).toBeVisible({
      timeout: 20_000,
    })

    // A selectable row is its own keyboard control; there is no checkbox
    // column, and a screen whose rows navigate has no tab stop on them.
    const stops = page.locator('tbody tr[data-index][tabindex="0"]')
    if (!screen.selectable) {
      await expect(
        stops,
        `${screen.path} has no row keyboard control`,
      ).toHaveCount(0)
    } else if ((await firstRow.count()) > 0) {
      await expect(
        stops,
        `${screen.path} offers row keyboard control`,
      ).toHaveCount(1)
    }
  }
})

test('a list says its count once, and its inspector waits to be asked', async ({
  page,
}) => {
  // Wide enough for the inspector to sit beside the list.
  await page.setViewportSize({ width: 1440, height: 900 })
  await signInAsDesignUser(page, DESIGN_USER_IDS.gareth!)
  await page.goto('/protocols')

  const rows = page.locator('tbody tr[data-index]')
  const footer = page.locator('[data-slot=table-footer]')
  const inspector = page.getByLabel('Protocol summary')
  await expect(rows.first()).toBeVisible({ timeout: 20_000 })
  const total = await rows.count()
  expect(total).toBeGreaterThan(1)

  // The tab counts the rows: no count in the header, no footer, and no
  // inspector until a row is picked.
  await expect(
    page.locator('main header').getByText(/^\d+ protocols?$/),
  ).toHaveCount(0)
  await expect(footer).toHaveCount(0)
  await expect(inspector).toHaveCount(0)

  // A search that hides rows makes the footer speak, and Show all undoes it.
  const id = (await rows.first().locator('td').first().innerText()).trim()
  await page.getByRole('searchbox', { name: 'Search protocols' }).fill(id)
  await expect(rows).toHaveCount(1)
  await expect(footer).toContainText(`${total - 1} hidden by filter`)
  await footer.getByRole('button', { name: 'Show all' }).click()
  await expect(footer).toHaveCount(0)
  await expect(rows).toHaveCount(total)
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBeNull()

  // A row click opens the protocol itself; the inspector shows a row that a
  // link names. Its title opens the protocol; there is no Open button beside
  // it and no "1 selected" in the footer.
  const href = await rows
    .first()
    .locator('a[href^="/protocols/"]')
    .first()
    .getAttribute('href')
  expect(href).toBeTruthy()
  const protocolId = href!.split('/')[2]!.split(/[?#]/)[0]!
  await page.goto(`/protocols?selected=${protocolId}`)
  await expect(inspector).toBeVisible({ timeout: 20_000 })
  const title = inspector.getByRole('link').first()
  await expect(title).toHaveAttribute('href', `/protocols/${protocolId}`)
  await expect(
    inspector.getByRole('button', { name: 'Open', exact: true }),
  ).toHaveCount(0)
  await expect(
    inspector.getByRole('link', { name: 'Open', exact: true }),
  ).toHaveCount(0)
  await expect(page.getByText('1 selected')).toHaveCount(0)
  await title.click()
  await expect(page).toHaveURL(/\/protocols\/[^/?]+/)

  // The record's header keeps Pin to the sidebar (the only way onto the
  // sidebar's pinned list), has no second AI button and no Editing badge:
  // editing is the normal state of what a person can change.
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Pin to the sidebar' }).first(),
  ).toBeVisible()
  // The pane's own pin says what it does, so the two never read as one.
  await expect(
    page.getByRole('button', { name: 'Keep on the shelf' }).first(),
  ).toBeVisible()
  await expect(page.getByTestId('ask-ai-button')).toHaveCount(0)
  await expect(page.locator('[data-pane-mode=editing]')).toHaveCount(0)
})
