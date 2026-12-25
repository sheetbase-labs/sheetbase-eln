import { expect, test } from 'playwright/test'

import { DESIGN_USER_IDS } from '../../visual/design-states'
import { signInAsDesignUser } from '../../visual/sign-in'

test.use({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' })

test.beforeEach(async ({ page }) => {
  await signInAsDesignUser(page, DESIGN_USER_IDS.gareth!)
  await page.goto('/samples/SMP-2252')
  await expect(
    page.getByRole('heading', { level: 1, name: 'C-150 filtrate, train B' }),
  ).toBeVisible({ timeout: 30_000 })
})

test('says the sample once, with Withdraw first and the rest under ⋯', async ({
  page,
}) => {
  const meta = page.locator('[data-record-page] [data-page-meta]')

  await expect(meta.locator('[data-record-id]')).toHaveText('SMP-2252')
  expect(await meta.locator('[data-record-fact]').count()).toBeLessThan(5)
  await expect(
    page.getByRole('button', { name: 'Withdraw volume…' }),
  ).toBeVisible()
  await expect(
    page
      .locator('[data-pane-page-actions]')
      .getByRole('button', { name: 'Follow' }),
  ).toBeVisible({ timeout: 20_000 })

  await page.getByRole('button', { name: 'More sample actions' }).click()
  await expect(
    page.getByRole('menuitem', { name: 'Move', exact: true }),
  ).toBeVisible()
  await page.keyboard.press('Escape')
})

test('ends the tabs on History and keeps the label beside them', async ({
  page,
}) => {
  const tabs = page.locator('[data-record-page] [data-page-tabs] a')

  await expect(tabs.last()).toHaveText('History')

  const side = page.locator('[data-local-inspector]')

  await expect(side.getByRole('heading', { name: 'Label' })).toBeVisible()
  await expect(side.getByRole('heading', { name: 'Activity' })).toBeVisible()
})

test('a sample with no activity still fills Details with its own empty sections', async ({
  page,
}) => {
  await page.goto('/samples/SMP-2253')

  const body = page.locator('[data-record-page-body]')

  for (const name of ['Withdrawals', 'Results', 'Derived samples'])
    await expect(body.getByRole('heading', { name })).toBeVisible({
      timeout: 20_000,
    })

  await expect(body.getByText('None yet.')).toHaveCount(3)
  await expect(body).not.toContainText('No withdrawals, results or derived')
})
