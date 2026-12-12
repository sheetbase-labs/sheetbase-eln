import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { open, signIn, waitForHydration } from './helpers'

test.setTimeout(180_000)

test.use({ viewport: { width: 1440, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

const blue = (page: Page) => page.locator('[data-variant="primary"]:visible')

const topBar = (page: Page) => page.getByTestId('new-primary')

const headers = (page: Page) => page.getByRole('columnheader')

async function middle(target: ReturnType<Page['locator']>): Promise<number> {
  const box = await target.boundingBox()

  if (!box) throw new Error('Not on screen')

  return box.y + box.height / 2
}

test('a list has one blue button, the top bar create', async ({ page }) => {
  for (const path of ['/datasets', '/experiments', '/samples', '/materials']) {
    await open(page, path)
    await waitForHydration(page)
    await expect(headers(page).first()).toBeVisible()
    await expect(topBar(page)).toHaveAttribute('data-variant', 'primary')
    await expect(blue(page), path).toHaveCount(1)
  }
})

test('on a record the top bar steps back, so the page action is the one blue', async ({
  page,
}) => {
  await open(page, '/experiments')
  await waitForHydration(page)
  await page
    .getByRole('row')
    .filter({ hasText: 'EXP-0142' })
    .getByRole('link', { name: 'EXP-0142' })
    .first()
    .click()
  await expect(page).toHaveURL(/\/experiments\//)
  await expect(topBar(page)).toHaveAttribute('data-variant', 'secondary')
  // The step card loads after the header; wait for it so a late second blue
  // cannot slip past a count taken too early.
  await expect(page.getByTestId('current-step-card')).toBeVisible()
  await expect(blue(page)).toHaveCount(1)
  await expect(blue(page).first()).not.toHaveAttribute(
    'data-testid',
    'new-primary',
  )
})

test('the Agent page offers New chat and Settings members offers Invite people from the top bar', async ({
  page,
}) => {
  await open(page, '/agent')
  await waitForHydration(page)
  await expect(topBar(page)).toHaveAccessibleName('New chat')
  await expect(topBar(page)).toHaveAttribute('data-variant', 'primary')

  await open(page, '/settings/workspace/members')
  await waitForHydration(page)
  await expect(topBar(page)).toHaveAccessibleName('Invite people')
  await expect(page.getByRole('button', { name: 'Invite people' })).toHaveCount(
    1,
  )
  await topBar(page).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()

  await open(page, '/settings/workspace/general')
  await waitForHydration(page)
  await expect(topBar(page)).toHaveAttribute('data-variant', 'secondary')
})

test('a list has no empty band above its tabs: its actions sit on the tab row', async ({
  page,
}) => {
  await open(page, '/experiments')
  await waitForHydration(page)
  const repeating = page.getByRole('button', { name: 'Repeating' })
  await expect(repeating).toBeVisible()
  const tab = page
    .getByRole('navigation', { name: 'Experiment views' })
    .getByRole('link')
    .first()
  await expect(tab).toBeVisible()
  const row = Math.abs((await middle(repeating)) - (await middle(tab)))
  expect(row).toBeLessThan(14)
})

test('the Materials table runs to the right edge with no gap', async ({
  page,
}) => {
  await open(page, '/materials')
  await waitForHydration(page)
  await expect(headers(page).first()).toBeVisible()

  const gap = await page.evaluate(() => {
    const table = document.querySelector('table')
    const scroller = table?.closest('[data-slot="data-grid-scrollable"]')

    const last = [...document.querySelectorAll('th')]
      .filter((th) => th.getBoundingClientRect().width > 0)
      .at(-1)

    if (!table || !last) return null

    const edge = (scroller ?? table).getBoundingClientRect().right

    return Math.round(edge - last.getBoundingClientRect().right)
  })

  expect(gap).not.toBeNull()

  expect(gap ?? 999).toBeLessThanOrEqual(2)
})
