import { expect, test } from 'playwright/test'

import { open, signIn } from './journeys/helpers'

test.use({ viewport: { width: 1440, height: 900 } })

test.setTimeout(90_000)

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('a released sample does not sit in an open workflow stage', async ({
  page,
}) => {
  await open(page, '/samples/SMP-2231')

  // The header says Released, so the workflow panel says the run is finished
  // rather than naming an earlier stage as the current one.
  await expect(page.getByText('Released').first()).toBeVisible({
    timeout: 30_000,
  })
  await expect(page.getByText(/Harvest lot release finished/)).toBeVisible()
})

test('a published pipeline does not label its side panel Draft', async ({
  page,
}) => {
  await open(page, '/pipelines/PL-0014')
  await expect(page.getByText(/Published v\d+/).first()).toBeVisible({
    timeout: 30_000,
  })

  await expect(
    page.getByRole('heading', { name: 'Draft', exact: true }),
  ).toHaveCount(0)
})

test('Home never says nothing happened beside work that did', async ({
  page,
}) => {
  await open(page, '/')
  await expect(
    page.getByRole('heading', { name: 'Continue working' }),
  ).toBeVisible({ timeout: 30_000 })

  await expect(page.getByText('No activity recorded yet')).toHaveCount(0)
})

test('a dataset marks one problem in one colour in the header and in Checks', async ({
  page,
}) => {
  await open(page, '/datasets/DS-0311')
  await expect(page.getByText(/out of range/).first()).toBeVisible({
    timeout: 30_000,
  })
  await expect(page.getByText('Checks').first()).toBeVisible()

  // Red in the header and red in Checks; amber would be a second opinion.
  await expect(
    page.locator('main [data-slot="status"] > span.text-warning'),
  ).toHaveCount(0)

  expect(
    await page.locator('main [data-slot="status"] > span.text-danger').count(),
  ).toBeGreaterThanOrEqual(2)
})
