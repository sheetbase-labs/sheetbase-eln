import { expect, test } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'

const MEMBER = '00000000-0000-4000-8000-000000000311'

const ADMIN_SECTIONS = [
  'General',
  'Members and roles',
  'Project access',
  'Audit and retention',
  'Diagnostics',
  'Usage',
  'Instruments and parsers',
  'Integrations',
]

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await signInAsDesignUser(page, MEMBER)
})

const REFUSAL = 'Your role can’t open this section'

test('the settings navigation offers a member no workspace administration', async ({
  page,
}) => {
  await page.goto('/settings/account/profile')
  const nav = page.getByRole('navigation', { name: 'Settings sections' })
  await expect(nav.getByRole('link', { name: 'Profile' })).toBeVisible()
  for (const label of ADMIN_SECTIONS) {
    await expect(
      nav.getByRole('link', { name: label }),
      `${label} is workspace administration`,
    ).toHaveCount(0)
  }

  for (const label of ['API and SDK', 'Notifications']) {
    await expect(nav.getByRole('link', { name: label })).toBeVisible()
  }
})

test('the usage figures are refused with a reason, not rendered', async ({
  page,
}) => {
  await page.goto('/settings/workspace/usage')
  await expect(
    page.getByRole('heading', { name: REFUSAL, level: 2 }),
  ).toBeVisible()
  await expect(
    page.getByText(
      'An admin chooses which roles can open each settings section.',
    ),
  ).toBeVisible()

  await expect(page.getByText('Seats', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(0)
})

test('workspace settings are not shown as an unsaveable form', async ({
  page,
}) => {
  await page.goto('/settings/workspace')
  await expect(
    page.getByRole('heading', {
      name: /Your role can’t open this section|Only admins can see workspace settings/,
      level: 2,
    }),
  ).toBeVisible()

  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(
    0,
  )
  await expect(page.getByLabel('Time zone')).toHaveCount(0)
  await expect(page.getByText('Record IDs')).toHaveCount(0)

  await expect(
    page.getByRole('button', { name: 'Open your profile settings' }),
  ).toBeVisible()
})

test('a member is offered no way to change the roster', async ({ page }) => {
  await page.goto('/settings/workspace/members')
  await expect(
    page.getByRole('heading', { name: REFUSAL, level: 2 }),
  ).toBeVisible()

  await expect(page.getByRole('table', { name: 'Members' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Invite people' })).toHaveCount(
    0,
  )
  await expect(page.getByRole('button', { name: 'Groups' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Manage / })).toHaveCount(0)
})
