import { expect, test } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'

const CLIENT = '00000000-0000-4000-8000-000000000316'

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await signInAsDesignUser(page, CLIENT)
})

for (const path of [
  '/settings/account/profile',
  '/settings/workspace',
  '/settings/workspace/members',
  '/settings/workspace/usage',
]) {
  test(`${path} opens the client portal, not workspace administration`, async ({
    page,
  }) => {
    await page.goto(path)
    await expect(
      page.getByRole('heading', { name: 'Client portal', level: 1 }),
    ).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Portal' })).toBeVisible()

    await expect(
      page.getByRole('heading', { name: 'Your access' }),
    ).toBeVisible()

    await expect(
      page.getByRole('navigation', { name: 'Settings sections' }),
    ).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: 'Save changes' }),
    ).toHaveCount(0)
    await expect(page.getByLabel('Time zone')).toHaveCount(0)
    await expect(page.getByRole('table', { name: 'Members' })).toHaveCount(0)

    await expect(page.getByText('Priya S.')).toHaveCount(0)
    await expect(page.getByText('Mei L.')).toHaveCount(0)
    await expect(page.getByText('Seats', { exact: true })).toHaveCount(0)
  })
}

test('the portal is the client’s own surface and states its limits', async ({
  page,
}) => {
  await page.goto('/client-portal')

  await expect(page.getByRole('heading', { name: 'Your access' })).toBeVisible()
  await expect(
    page.getByText('Read and download approved records, message the team'),
  ).toBeVisible()
  await expect(
    page.getByText('See drafts, raw data or other clients'),
  ).toBeVisible()
  await expect(page.getByText('Client view preview')).toHaveCount(0)

  await expect(page.getByText('EXP-0138')).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Open PDF' }).first(),
  ).toBeVisible()
})
