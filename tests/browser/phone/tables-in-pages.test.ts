import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { signIn, waitForHydration, waitForSettled } from '../journeys/helpers'
import { PHONE } from './phone'

test.use({ ...PHONE })

test.setTimeout(120_000)

async function open(page: Page, path: string) {
  await signIn(page)
  await page.goto(path)
  await waitForHydration(page)
  await waitForSettled(page)
}

test('Settings, Sidebar: every page keeps its tick box on a phone', async ({
  page,
}) => {
  await open(page, '/settings/lab/sidebar')

  const row = page
    .locator('[data-phone-rows] > li')
    .filter({ hasText: 'Instruments' })

  await expect(row.getByRole('checkbox')).toBeInViewport({ ratio: 1 })
  await expect(row).toContainText('Lab')
})

test('A history shows who, when and what without scrolling sideways', async ({
  page,
}) => {
  await open(page, '/samples/SMP-2252/history')

  const list = page.locator('[data-phone-rows]').first()

  await expect(list.locator('> li').first()).toBeVisible()

  const spill = await list.evaluate((el) => el.scrollWidth - el.clientWidth)

  expect(spill).toBeLessThanOrEqual(1)
})

test('Shipments: a late one says so, and its number says what it counts', async ({
  page,
}) => {
  await open(page, '/shipments')

  const late = page
    .locator('[data-phone-rows] > li')
    .filter({ hasText: 'SHP-0004' })

  await expect(late).toContainText(/Expected.*Late/)
  await expect(late).toContainText(/Manifest\s*\d/)
})

test('A shipment shows its whole manifest without scrolling sideways', async ({
  page,
}) => {
  await open(page, '/shipments/SHP-0004')

  const manifest = page.getByRole('list', { name: 'Manifest' })

  await expect(manifest.locator('> li').first()).toContainText('3 vials')
  await expect(manifest.locator('> li').first()).toContainText(
    '100 µL per vial',
  )

  const spill = await manifest.evaluate((el) => el.scrollWidth - el.clientWidth)

  expect(spill).toBeLessThanOrEqual(1)
})
