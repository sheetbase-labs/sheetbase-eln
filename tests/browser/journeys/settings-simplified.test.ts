import { expect, test } from 'playwright/test'

import { open, signIn } from './helpers'

test.setTimeout(90_000)

test.use({ viewport: { width: 1280, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('members states the count once and does not restate my role', async ({
  page,
}) => {
  await open(page, '/settings/workspace/members')
  await expect(
    page.getByRole('heading', { name: 'Members and roles' }),
  ).toBeVisible()
  await expect(page.getByText(/^Your role is/)).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Invite people' }),
  ).toBeVisible()
})

test('profile shows role and username as plain text, not disabled inputs', async ({
  page,
}) => {
  await open(page, '/settings/account/profile')
  await expect(page.getByLabel('Role')).toHaveCount(0)
  await expect(page.getByText('Owner', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Full name' })).toBeEnabled()
})

test('electronic signatures no longer point at My signature in prose', async ({
  page,
}) => {
  await open(page, '/settings/workspace/signatures')
  await expect(
    page.getByRole('heading', { name: 'Electronic signatures' }),
  ).toBeVisible()
  await expect(page.getByText(/Your own signature is under/)).toHaveCount(0)
})

test('the audit log keeps Export and Check now, without Refresh', async ({
  page,
}) => {
  await open(page, '/settings/workspace/audit')
  await expect(page.getByRole('button', { name: /^Export CSV/ })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Retention policy' }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Refresh' })).toHaveCount(0)
})

test('instruments and parsers keeps the policy and parsers, not a second instruments list', async ({
  page,
}) => {
  await open(page, '/settings/lab/instruments')
  await expect(
    page.getByRole('heading', { name: 'Instruments and parsers' }),
  ).toBeVisible()
  await expect(
    page.getByText('Data from instruments that aren’t ready'),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Open instruments' }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('link', { name: 'Manage connections' }),
  ).toHaveCount(0)
})

test('lab watchers send findings to the inbox instead of listing them', async ({
  page,
}) => {
  await open(page, '/settings/account/watchers')
  await expect(page.getByText('Open findings')).toHaveCount(0)
  await page.getByText('See findings in your Inbox').click()
  await expect(page).toHaveURL(/\/inbox/)
})

test('sheet layouts are listed in Lab setup and each opens its own page', async ({
  page,
}) => {
  await open(page, '/settings/lab/instruments')
  await page.getByRole('link', { name: 'Sheet layouts' }).click()
  await expect(page).toHaveURL(/\/settings\/lab\/sheet-layouts/)
  await expect(
    page.getByRole('heading', { name: 'Sheet layouts', exact: true }),
  ).toBeVisible()

  // Either the layouts of this lab, or a plain note on how to make one. The
  // list is read after the page opens, so wait for one of the two before
  // choosing: counting the rows first found none while it was still loading.
  const rows = page.getByRole('row').filter({ hasText: /In use|Retired/ })
  const none = page.getByText('No sheet layouts yet')

  await expect(rows.first().or(none)).toBeVisible()

  if (await rows.count()) {
    await rows.first().click()
    await expect(page).toHaveURL(/\/sheet-definitions\//)
    await expect(
      page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', {
        name: 'Sheet layouts',
      }),
    ).toBeVisible()
  } else {
    await expect(none).toBeVisible()
  }
})
