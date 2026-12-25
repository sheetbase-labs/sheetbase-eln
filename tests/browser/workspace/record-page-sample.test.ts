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

test('a new sample opens on how much, where, from what and what to do next', async ({
  page,
}) => {
  await page.goto('/samples/SMP-2253')

  const body = page.locator('[data-record-page-body]')
  const fact = (label: string) =>
    body
      .locator('dl > div')
      .filter({ has: page.getByText(label, { exact: true }) })

  await expect(fact('Amount left')).toContainText('15 mL', { timeout: 20_000 })
  await expect(fact('Amount left')).toContainText('None used or reserved')
  await expect(fact('Stored in')).toContainText('Box 14, B3')
  await expect(fact('Came from')).toContainText('Batch C-150')
  await expect(fact('For')).toContainText('AAV9 process transfer')

  // Nothing has happened to it: one line says so, not three empty headings.
  await expect(
    body.getByText('No withdrawals, results or derived samples yet.'),
  ).toBeVisible()
  await expect(body.getByRole('heading', { name: 'Withdrawals' })).toHaveCount(
    0,
  )

  for (const [button, dialog] of [
    ['Make aliquots', /Aliquot SMP-2253/],
    ['Reserve', /Reserve/],
    ['Move', /Move SMP-2253/],
  ] as const) {
    await body.getByRole('button', { name: button, exact: true }).click()
    await expect(page.getByRole('dialog', { name: dialog })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }

  await body.getByRole('button', { name: 'New experiment' }).click()
  await expect(page).toHaveURL(/\/experiments\/new\?.*sample=/)
})

test('a used sample shows what is left, reserved and where it came from', async ({
  page,
}) => {
  await page.goto('/samples/SMP-2231')

  const body = page.locator('[data-record-page-body]')

  await expect(
    body.getByText('1,600 mL free · 3,000 mL reserved · 10,400 mL used'),
  ).toBeVisible({ timeout: 20_000 })
  await expect(body.getByRole('link', { name: 'SMP-2226' })).toBeVisible()
  await expect(body.getByRole('link', { name: 'EXP-0145' })).toBeVisible()
  await expect(body.getByRole('heading', { name: 'Withdrawals' })).toBeVisible()
})
