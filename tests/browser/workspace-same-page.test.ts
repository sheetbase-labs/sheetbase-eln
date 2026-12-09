import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'
import { open, signIn, waitForHydration } from './journeys/helpers'

test.use({ viewport: { width: 1800, height: 1000 }, deviceScaleFactor: 2 })

test.setTimeout(90_000)

const panes = (page: Page) =>
  page
    .getByRole('region', { name: 'Workspace', exact: true })
    .locator('[data-workspace-pane]')

const sidebarLink = (page: Page) =>
  page.locator('a[href="/samples"]:visible').first()

/**
 * Picks the sidebar link up and holds it over `point`, with the drop hint
 * showing. A drag begun the moment the page hydrates can be missed on a busy
 * machine, so a drag that raised no hint is let go and begun again.
 */
async function holdLinkOver(page: Page, point: { x: number; y: number }) {
  await expect(async () => {
    const link = await sidebarLink(page).boundingBox()

    if (!link) throw new Error('no link')
    await page.mouse.move(link.x + 10, link.y + link.height / 2)
    await page.mouse.down()
    await page.mouse.move(point.x - 40, point.y, { steps: 8 })
    await page.mouse.move(point.x, point.y, { steps: 8 })

    try {
      await expect(page.locator('.mx-drop')).toHaveCount(1, { timeout: 2_000 })
    } catch (error) {
      await page.mouse.up()
      throw error
    }
  }).toPass({ timeout: 20_000 })
}

async function dragOntoEdgeOnce(
  page: Page,
  edge: 'left' | 'right' | 'top' | 'bottom',
) {
  // A split animates the panes to their new size, so aim at where the first
  // pane has stopped, not where it was when the drag began.
  let box = await panes(page).first().boundingBox()

  await expect(async () => {
    const next = await panes(page).first().boundingBox()

    if (!next || !box) throw new Error('no pane')
    const moved = JSON.stringify(next) !== JSON.stringify(box)

    box = next

    if (moved) throw new Error('pane is still moving')
  }).toPass({ timeout: 10_000 })

  if (!box) throw new Error('no pane')

  // A pane taller than the window has its bottom edge off the screen, where a
  // drag can never raise a hint; aim at the part of the pane that shows.
  const view = page.viewportSize() ?? { width: 1280, height: 720 }
  const top = Math.max(box.y, 0)
  const bottom = Math.min(box.y + box.height, view.height)

  const point = {
    left: { x: box.x + 12, y: (top + bottom) / 2 },
    right: { x: box.x + box.width - 12, y: (top + bottom) / 2 },
    top: { x: box.x + box.width / 2, y: top + 12 },
    bottom: { x: box.x + box.width / 2, y: bottom - 12 },
  }[edge]

  await holdLinkOver(page, point)
  await page.mouse.up()
}

/**
 * A drop can land where the hint was for another zone and split nothing, so
 * the drag is begun again until the split has happened.
 */
async function dragOntoEdge(
  page: Page,
  edge: 'left' | 'right' | 'top' | 'bottom',
) {
  const before = await panes(page).count()

  await expect(async () => {
    if ((await panes(page).count()) > before) return

    await dragOntoEdgeOnce(page, edge)
    await expect(panes(page)).toHaveCount(before + 1, { timeout: 3_000 })
  }).toPass({ timeout: 40_000 })
}

test('the page already open can be opened again beside itself', async ({
  page,
}) => {
  await signIn(page)
  await open(page, '/samples')
  await waitForHydration(page)
  await expect(panes(page)).toHaveCount(1)

  await dragOntoEdge(page, 'right')
  await expect(panes(page)).toHaveCount(2)
  await dragOntoEdge(page, 'bottom')
  await expect(panes(page)).toHaveCount(3)
  await dragOntoEdge(page, 'left')
  await expect(panes(page)).toHaveCount(4)

  await sidebarLink(page).click({ modifiers: ['Alt'] })
  await expect(panes(page)).toHaveCount(5)
  await sidebarLink(page).click({ modifiers: ['Alt', 'Shift'] })
  await expect(panes(page)).toHaveCount(6)

  await expect(
    page.getByRole('heading', { name: 'Samples', exact: true }),
  ).toHaveCount(6)
})

test('each pane keeps its own filter', async ({ page }) => {
  await signIn(page)
  await open(page, '/samples')
  await waitForHydration(page)
  await dragOntoEdge(page, 'right')
  await expect(panes(page)).toHaveCount(2)

  const search = (index: number) =>
    panes(page).nth(index).getByRole('searchbox').first()

  await search(0).fill('zzz-no-match')
  await expect(search(0)).toHaveValue('zzz-no-match')
  await expect(search(1)).toHaveValue('')
})

test('no drop highlight shows where the drop would do nothing', async ({
  page,
}) => {
  await signIn(page)
  await open(page, '/samples')
  await waitForHydration(page)

  const box = await panes(page).first().boundingBox()

  if (!box) throw new Error('no pane')
  await holdLinkOver(page, {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
  })
  await expect(page.locator('.mx-drop')).toHaveCount(1)
  await expect(page.locator('.mx-drop')).not.toContainText('Cite here')
  await expect(page.locator('.mx-drop')).toContainText('Open beside')
  await page.mouse.up()

  await expect(panes(page)).toHaveCount(2)
})
