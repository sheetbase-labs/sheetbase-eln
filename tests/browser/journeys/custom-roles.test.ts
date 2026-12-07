import { expect, test } from 'playwright/test'

import { open, signIn, uniqueName, withAdminDb } from './helpers'

test.setTimeout(150_000)
test.use({ viewport: { width: 1600, height: 1000 } })

const WORKSPACE = '00000000-0000-4000-8000-000000000300'

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('a custom role is made, set up, given to someone, and deleted once nobody holds it', async ({
  page,
}) => {
  const roleName = uniqueName('Lab technician')
  const personName = uniqueName('Role person')
  const userId = `role-${Date.now().toString(36)}`

  await withAdminDb(async (db) => {
    await db.query(
      `insert into internal."user"(id, name, email, "emailVerified")
       values ($1, $2, $1 || '@role.test', true)`,
      [userId, personName],
    )
    await db.query(
      `insert into api.workspace_memberships(workspace_id, user_id, role)
       values ($1, $2, 'scientist')`,
      [WORKSPACE, userId],
    )
  })

  // Make the role.
  await open(page, '/settings/workspace/roles')
  await page.getByRole('button', { name: 'New role' }).click()

  const form = page.getByRole('dialog')

  await form.getByLabel('Name').fill(roleName)
  await form.getByLabel('Starts from').selectOption('reviewer')
  await form.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByText('Role created')).toBeVisible()
  await expect(
    page.getByRole('row', { name: new RegExp(roleName) }).first(),
  ).toBeVisible()

  const made = await withAdminDb((db) =>
    db.query<{ id: string; base_role: string }>(
      `select id, base_role from api.custom_roles where workspace_id = $1 and name = $2`,
      [WORKSPACE, roleName],
    ),
  )

  expect(made.rows).toHaveLength(1)
  expect(made.rows[0].base_role).toBe('reviewer')

  const roleId = made.rows[0].id

  // Set what it can open and do: its own column appears in both tables.
  await page.getByLabel(`Audit and retention, ${roleName}`).selectOption('view')
  await expect(page.getByText('Saved').first())
    .toBeVisible()
    .catch(() => {})
  await page
    .getByLabel(new RegExp(`, ${roleName}$`))
    .first()
    .waitFor()

  await expect
    .poll(async () => {
      const rows = await withAdminDb((db) =>
        db.query<{ area: string; level: string }>(
          `select area, level from api.settings_access where workspace_id = $1 and role = $2`,
          [WORKSPACE, `custom:${roleId}`],
        ),
      )

      return rows.rows
    })
    .toEqual([{ area: 'audit', level: 'view' }])

  // Give it to someone.
  await open(page, '/settings/workspace/members')
  await page.getByText(personName).first().click()
  await page.getByRole('button', { name: 'Change role' }).click()

  const dialog = page.getByRole('dialog', { name: /Change role/ })

  await dialog.getByLabel('Role').selectOption(`custom:${roleId}`)
  await dialog.getByRole('button', { name: 'Change role' }).click()
  await expect(page.getByText('Role changed')).toBeVisible()

  const held = await withAdminDb((db) =>
    db.query<{ role: string; custom_role_id: string }>(
      `select role, custom_role_id from api.workspace_memberships where workspace_id = $1 and user_id = $2`,
      [WORKSPACE, userId],
    ),
  )

  expect(held.rows[0]).toEqual({ role: 'reviewer', custom_role_id: roleId })
  await expect(page.getByText(`${roleName} (Reviewer)`)).toBeVisible()

  // It cannot be deleted while held.
  await open(page, '/settings/workspace/roles')
  await page.getByRole('button', { name: `Delete ${roleName}` }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete' })
    .click()
  await expect(page.getByText(/still hold this role/)).toBeVisible()

  // Take it away, then delete it.
  await withAdminDb((db) =>
    db.query(
      `update api.workspace_memberships set custom_role_id = null where user_id = $1`,
      [userId],
    ),
  )
  await page.reload()
  await page.getByRole('button', { name: `Delete ${roleName}` }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete' })
    .click()
  await expect(page.getByText('Role deleted')).toBeVisible()

  const gone = await withAdminDb((db) =>
    db.query(
      `select 1 from api.custom_roles where id = $1
       union all select 1 from api.settings_access where role = $2`,
      [roleId, `custom:${roleId}`],
    ),
  )

  expect(gone.rowCount).toBe(0)
})
