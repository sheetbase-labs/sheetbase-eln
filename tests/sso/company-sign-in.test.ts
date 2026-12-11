import { expect, test } from 'playwright/test'
import type { Browser, Page } from 'playwright/test'

import { withAdminDb } from '../browser/journeys/helpers'
import { putInGroup, takeOutOfGroup } from './keycloak'

// A lab signs in through its company identity provider (Keycloak here, standing
// in for Entra or Okta). One workspace, built up across the tests in order:
// the admin signs in and sets the workspace up, colleagues join it by their
// email domain with roles from their groups, and the failure cases are refused.
test.describe.configure({ mode: 'serial' })

const PASSWORD = 'sso-test-password'

interface Seen {
  workspace: string | null
  role: string | null
  source: string | null
}

async function membership(email: string): Promise<Seen> {
  return withAdminDb(async (db) => {
    const found = await db.query<Seen>(
      `select w.name as workspace, m.role, m.role_source as source
         from internal."user" u
         join api.workspace_memberships m on m.user_id = u.id
         join api.workspaces w on w.id = m.workspace_id
        where u.email = $1`,
      [email],
    )

    return found.rows[0] ?? { workspace: null, role: null, source: null }
  })
}

async function signInWith(
  page: Page,
  button: 'Keycloak' | 'Keycloak SAML',
  email: string,
) {
  await page.goto('/sign-in')
  await page
    .getByRole('button', { name: `Continue with ${button}`, exact: true })
    .click()
  await page.locator('#username').fill(email)
  await page.locator('#password').fill(PASSWORD)
  await page.locator('#kc-login').click()
}

async function signedInAs(
  browser: Browser,
  button: 'Keycloak' | 'Keycloak SAML',
  email: string,
) {
  const context = await browser.newContext()
  const page = await context.newPage()

  await signInWith(page, button, email)

  return { context, page }
}

async function expectHome(page: Page, workspace: string) {
  await expect(page).toHaveURL(/127\.0\.0\.1:3300\/(\?.*)?$/)
  await expect(page.getByText(workspace).first()).toBeVisible()
}

async function signOut(page: Page) {
  await page.locator('button[aria-label*="ccount"]').first().click()
  await page.getByText('Sign out', { exact: true }).first().click()
}

test('the sign-in page offers both company sign-ins', async ({ page }) => {
  await page.goto('/sign-in')
  await expect(
    page.getByRole('button', { name: 'Continue with Keycloak', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Continue with Keycloak SAML' }),
  ).toBeVisible()
})

test('the first person in signs in, owns a new workspace and lets the lab join', async ({
  browser,
}) => {
  const { context, page } = await signedInAs(
    browser,
    'Keycloak',
    'alice@lab.test',
  )

  await expectHome(page, "Alice Admin's workspace")
  expect(await membership('alice@lab.test')).toEqual({
    workspace: "Alice Admin's workspace",
    role: 'owner',
    source: 'manual',
  })

  await page.goto('/settings/workspace/members')
  await page.getByRole('button', { name: /^Add lab\.test/ }).click()
  await expect(page.getByText('Domains saved')).toBeVisible()

  for (const [group, role] of [
    ['lab-admins', 'Admin'],
    ['lab-scientists', 'Analyst'],
  ]) {
    await page.getByPlaceholder('For example, lab-scientists').fill(group)
    await page.getByRole('combobox').nth(1).selectOption({ label: role })
    await page.getByRole('button', { name: 'Add group' }).click()
    await expect(page.getByText(group, { exact: true })).toBeVisible()
  }

  await context.storageState({ path: 'test-results/sso-alice.json' })
  await context.close()
})

test('a colleague joins that workspace with the role their group gives', async ({
  browser,
}) => {
  const { context, page } = await signedInAs(
    browser,
    'Keycloak',
    'carol@lab.test',
  )

  await expectHome(page, "Alice Admin's workspace")
  expect(await membership('carol@lab.test')).toEqual({
    workspace: "Alice Admin's workspace",
    role: 'analyst',
    source: 'idp',
  })

  // Signing out ends the provider's session too, and brings the person back
  // to Sheetbase's own sign-in page rather than leaving them on the provider's.
  await signOut(page)
  await expect(page).toHaveURL(/127\.0\.0\.1:3300\/sign-in/)
  await page.goto('/settings/account/profile')
  await expect(page).toHaveURL(/\/sign-in/)

  // Back in: the same account and workspace, no second membership, and the
  // provider asks for the password again because its session ended.
  await signInWith(page, 'Keycloak', 'carol@lab.test')
  await expectHome(page, "Alice Admin's workspace")
  await withAdminDb(async (db) => {
    const rows = await db.query(
      `select 1 from api.workspace_memberships m
         join internal."user" u on u.id = m.user_id
        where u.email = 'carol@lab.test'`,
    )

    expect(rows.rowCount).toBe(1)
  })
  await context.close()
})

test('a change of group in the provider changes the role at the next sign-in', async ({
  browser,
}) => {
  await putInGroup('carol@lab.test', 'lab-admins')

  const { context, page } = await signedInAs(
    browser,
    'Keycloak',
    'carol@lab.test',
  )

  await expectHome(page, "Alice Admin's workspace")
  expect((await membership('carol@lab.test')).role).toBe('admin')
  await context.close()

  await takeOutOfGroup('carol@lab.test', 'lab-admins')

  const again = await signedInAs(browser, 'Keycloak', 'carol@lab.test')

  await expectHome(again.page, "Alice Admin's workspace")
  expect((await membership('carol@lab.test')).role).toBe('analyst')
  await again.context.close()
})

test('SAML: a new colleague joins the same workspace with their group role', async ({
  browser,
}) => {
  const { context, page } = await signedInAs(
    browser,
    'Keycloak SAML',
    'harry@lab.test',
  )

  await expectHome(page, "Alice Admin's workspace")
  expect(await membership('harry@lab.test')).toEqual({
    workspace: "Alice Admin's workspace",
    role: 'analyst',
    source: 'idp',
  })
  await context.close()
})

test('SAML refuses an address the sign-in does not cover', async ({
  browser,
}) => {
  const { context, page } = await signedInAs(
    browser,
    'Keycloak SAML',
    'ivan@other.test',
  )

  await expect(page).toHaveURL(/\/sign-in\?.*saml_domain_not_allowed/)
  await expect(
    page.getByText('That address is not one this company sign-in covers.'),
  ).toBeVisible()
  expect(await membership('ivan@other.test')).toEqual({
    workspace: null,
    role: null,
    source: null,
  })
  await context.close()
})

test('an address outside the domain gets its own workspace, not the lab’s', async ({
  browser,
}) => {
  const { context, page } = await signedInAs(
    browser,
    'Keycloak',
    'eve@other.test',
  )

  await expectHome(page, "Eve Outside's workspace")
  expect((await membership('eve@other.test')).role).toBe('owner')
  await context.close()
})

test('an unverified email address does not join the lab by its domain', async ({
  browser,
}) => {
  const { context, page } = await signedInAs(
    browser,
    'Keycloak',
    'frank@lab.test',
  )

  await expectHome(page, "Frank Unverified's workspace")
  await context.close()
})

test('a person the provider has switched off never gets in', async ({
  browser,
}) => {
  const context = await browser.newContext()
  const page = await context.newPage()

  await signInWith(page, 'Keycloak', 'dave@lab.test')
  await expect(page.getByText('Account is disabled')).toBeVisible()
  expect(await membership('dave@lab.test')).toEqual({
    workspace: null,
    role: null,
    source: null,
  })
  await context.close()
})

test('suspending someone in Sheetbase locks them out, live and at the next sign-in', async ({
  browser,
}) => {
  const carol = await signedInAs(browser, 'Keycloak', 'carol@lab.test')

  await expectHome(carol.page, "Alice Admin's workspace")

  const alice = await browser.newContext({
    storageState: 'test-results/sso-alice.json',
  })
  const admin = await alice.newPage()

  await admin.goto('/settings/workspace/members')
  await admin.getByText('Carol Chem').first().click()
  await admin.getByRole('button', { name: 'Suspend' }).click()
  await admin.getByRole('button', { name: 'Suspend' }).last().click()
  await expect
    .poll(async () =>
      withAdminDb(async (db) => {
        const rows = await db.query(
          `select suspended_at from api.workspace_memberships m
             join internal."user" u on u.id = m.user_id
            where u.email = 'carol@lab.test'`,
        )

        return rows.rows[0]?.suspended_at !== null
      }),
    )
    .toBe(true)

  await carol.page.goto('/')
  await expect(
    carol.page.getByText("Your access to Alice Admin's workspace is suspended"),
  ).toBeVisible()
  await carol.context.close()

  const next = await signedInAs(browser, 'Keycloak', 'carol@lab.test')

  await expect(
    next.page.getByText("Your access to Alice Admin's workspace is suspended"),
  ).toBeVisible()
  await next.context.close()
  await alice.close()
})
