import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createExperiment,
  createProject,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

test.setTimeout(120_000)
test.use({ viewport: { width: 1280, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

async function newNotebook(page: Page, prefix: string): Promise<void> {
  const path = await createProject(page, uniqueName(prefix))
  await createExperiment(page, path, uniqueName(`${prefix} run`))
  await waitForHydration(page)
}

test('a comment is written, edited and deleted by its author', async ({
  page,
}) => {
  await newNotebook(page, 'Comment edits')
  await page.locator('[contenteditable="true"]').first().click()
  await page.keyboard.type('Was the incubator at 37 °C?')
  await page
    .getByRole('button', { name: /^Comments on block/ })
    .first()
    .click()

  const comments = page.getByRole('dialog').getByRole('region', {
    name: 'Record comments',
  })

  await comments.getByLabel('New comment body').fill('Was it 37 degrees?')
  await comments.getByRole('button', { name: 'Add comment' }).click()
  await expect(comments.getByText('Was it 37 degrees?')).toBeVisible()
  await expect(comments.getByText('edited')).toHaveCount(0)

  await comments.getByRole('button', { name: 'Edit', exact: true }).click()
  await comments.getByLabel('Edit comment').fill('Was it 37 °C or 36 °C?')
  await comments.getByRole('button', { name: 'Save' }).click()
  await expect(comments.getByText('Was it 37 °C or 36 °C?')).toBeVisible()
  await expect(comments.getByText(/· edited/)).toBeVisible()

  const stored = await withAdminDb((db) =>
    db.query<{ body: string; edited_at: string | null }>(
      `select body, edited_at from api.comments where body like 'Was it 37 °C or 36%'`,
    ),
  )

  expect(stored.rows).toHaveLength(1)
  expect(stored.rows[0].edited_at).not.toBeNull()

  await comments.getByRole('button', { name: 'Delete', exact: true }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete' })
    .click()
  await expect(comments.getByText('This comment was deleted.')).toBeVisible()
  await expect(comments.getByText('Was it 37 °C or 36 °C?')).toHaveCount(0)

  const gone = await withAdminDb((db) =>
    db.query<{ body: string; deleted_at: string | null }>(
      `select body, deleted_at from api.comments where id in (
         select id from api.comments where deleted_at is not null
         order by deleted_at desc limit 1)`,
    ),
  )

  expect(gone.rows[0].body).toBe('This comment was deleted.')
  expect(gone.rows[0].deleted_at).not.toBeNull()

  await page.reload()
  await waitForHydration(page)
})

const WORKSPACE = '00000000-0000-4000-8000-000000000300'

test('a group is renamed and keeps its members', async ({ page }) => {
  const before = uniqueName('Group')
  const after = uniqueName('Renamed')

  const groupId = await withAdminDb(async (db) => {
    const made = await db.query<{ id: string }>(
      `insert into api.workspace_groups(workspace_id, name) values ($1, $2) returning id`,
      [WORKSPACE, before],
    )

    await db.query(
      `insert into api.workspace_group_memberships(workspace_id, group_id, user_id)
       select $1, $2, user_id from api.workspace_memberships where workspace_id = $1 limit 2`,
      [WORKSPACE, made.rows[0].id],
    )

    return made.rows[0].id
  })

  await open(page, '/settings/workspace/members')
  await page
    .locator('[data-slot="button"]', { hasText: 'Groups' })
    .first()
    .click()

  const dialog = page.getByRole('dialog', { name: 'Workspace groups' })

  await dialog.getByRole('button', { name: 'Group to manage' }).click()
  await page.getByRole('option', { name: before }).click()
  await dialog.getByLabel('Name', { exact: true }).fill(after)
  await dialog.getByRole('button', { name: 'Rename' }).click()
  await expect(page.getByText('Group renamed')).toBeVisible()

  const stored = await withAdminDb(async (db) => ({
    group: (
      await db.query<{ name: string }>(
        `select name from api.workspace_groups where id = $1`,
        [groupId],
      )
    ).rows[0],
    members: (
      await db.query(
        `select 1 from api.workspace_group_memberships where group_id = $1`,
        [groupId],
      )
    ).rowCount,
  }))

  expect(stored.group.name).toBe(after)
  expect(stored.members).toBe(2)

  await page.reload()
  await waitForHydration(page)
  await page
    .locator('[data-slot="button"]', { hasText: 'Groups' })
    .first()
    .click()
  await page
    .getByRole('dialog', { name: 'Workspace groups' })
    .getByRole('button', { name: 'Group to manage' })
    .click()
  await expect(page.getByRole('option', { name: after })).toBeVisible()
  await expect(page.getByRole('option', { name: before })).toHaveCount(0)
})

test('a client is renamed, archived and brought back', async ({ page }) => {
  const original = uniqueName('Client')
  const renamed = uniqueName('Renamed client')
  await open(page, '/settings/workspace/clients')
  await page.getByRole('button', { name: 'New client' }).click()
  await page.getByPlaceholder('e.g. Acme Biologics').fill(original)
  await page.getByRole('button', { name: 'Add client' }).click()

  const picker = page.getByRole('combobox', { name: 'Client' })

  await expect(picker.locator('option:checked')).toContainText(original)

  const row = () =>
    withAdminDb(
      async (db) =>
        (
          await db.query<{ name: string; archived_at: string | null }>(
            `select name, archived_at from api.clients where name in ($1, $2)`,
            [original, renamed],
          )
        ).rows[0],
    )

  await page.getByRole('button', { name: 'Rename', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Name').fill(renamed)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Rename', exact: true })
    .click()
  await expect(picker.locator('option:checked')).toContainText(renamed)
  expect((await row()).name).toBe(renamed)

  await page.getByRole('button', { name: 'Archive', exact: true }).click()
  await expect(page.getByText('Client archived')).toBeVisible()
  await expect(picker.locator('option', { hasText: renamed })).toHaveCount(0)
  expect((await row()).archived_at).not.toBeNull()

  await page.getByLabel('Show archived').click()
  await expect(
    picker.locator('option', { hasText: `${renamed} (archived)` }),
  ).toHaveCount(1)

  const clientId = await withAdminDb(
    async (db) =>
      (
        await db.query<{ id: string }>(
          `select id from api.clients where name = $1`,
          [renamed],
        )
      ).rows[0].id,
  )

  await picker.selectOption(clientId)
  await page.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(page.getByText('Client restored')).toBeVisible()
  await expect(
    picker.locator('option', { hasText: `${renamed} (archived)` }),
  ).toHaveCount(0)
  expect((await row()).archived_at).toBeNull()
})

test('records are added to a hold that is already in place', async ({
  page,
}) => {
  const name = uniqueName('Hold')

  const holdId = await withAdminDb(async (db) => {
    await db.query(
      `update api.workspace_settings set retention_enabled = true where workspace_id = $1`,
      [WORKSPACE],
    )

    return (
      await db.query<{ id: string }>(
        `insert into api.legal_holds(workspace_id, name, created_by_user_id)
         values ($1, $2, '00000000-0000-4000-8000-000000000310') returning id`,
        [WORKSPACE, name],
      )
    ).rows[0].id
  })

  await open(page, '/settings/lab/retention')

  const row = page.getByRole('row', { name: new RegExp(name) })

  await row.getByRole('button', { name: `More for ${name}` }).click()
  await page.getByRole('menuitem', { name: 'Add records' }).click()

  const picker = page.getByRole('dialog', { name: `Add records to ${name}` })

  // Pick a seeded record by name. Whatever sits first in the list depends on
  // what other journeys have just made, moved or removed.
  await picker.getByRole('combobox').fill('EXP-0127')

  const first = picker.getByRole('option', { name: /EXP-0127/ }).first()
  await expect(first).toBeVisible()
  const identifier = (await first.textContent()) ?? ''

  await first.click()
  await picker.getByRole('button', { name: /^Add 1 record/ }).click()
  await expect(page.getByText(`1 record added to ${name}`)).toBeVisible()

  const held = await withAdminDb((db) =>
    db.query<{ identifier: string }>(
      `select r.identifier from api.legal_hold_records h
         join api.records r on r.id = h.record_id where h.hold_id = $1`,
      [holdId],
    ),
  )

  expect(held.rows).toHaveLength(1)
  expect(identifier).toContain(held.rows[0].identifier)
  await expect(row).toContainText('1')

  // Adding the same record again says so, and changes nothing.
  await expect(picker).toBeHidden()

  // The list refreshes after an add, so retry opening until the picker shows.
  await expect(async () => {
    await page.keyboard.press('Escape')
    await row.getByRole('button', { name: `More for ${name}` }).click()
    await page
      .getByRole('menuitem', { name: 'Add records' })
      .click({ timeout: 2000 })
    await expect(picker).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 20_000 })

  await picker.getByRole('combobox').fill('EXP-0127')
  await picker
    .getByRole('option', { name: /EXP-0127/ })
    .first()
    .click()
  await picker.getByRole('button', { name: /^Add 1 record/ }).click()
  await expect(
    page.getByText(`${name} already covers those records`),
  ).toBeVisible()

  const again = await withAdminDb((db) =>
    db.query(`select 1 from api.legal_hold_records where hold_id = $1`, [
      holdId,
    ]),
  )

  expect(again.rowCount).toBe(1)
})
