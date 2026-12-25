import { expect, test } from 'playwright/test'

import {
  createUser,
  createWorkspace,
  open,
  pickRecord,
  signIn,
  signInAs,
  uniqueName,
  withAdminDb,
} from './helpers'

test.setTimeout(90_000)

test.use({ viewport: { width: 1280, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('ADMIN-13 the bell lists what needs me and leads to the inbox and its settings', async ({
  page,
}) => {
  await open(page, '/')
  await page.getByRole('button', { name: /^Notifications/ }).click()
  await expect(page.getByText('Mark all seen')).toBeVisible()
  await page.getByText('Notification settings').click()
  await expect(page).toHaveURL(/\/settings\/account\/notifications/)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Notifications/ }).click()
  await page.getByText('Open inbox').click()
  await expect(page).toHaveURL(/\/inbox/)
})

test('ADMIN-20 a person in two workspaces can switch between them', async ({
  page,
}) => {
  const person = await createUser(uniqueName('Switcher'))
  const first = uniqueName('First lab')
  const second = uniqueName('Second lab')
  await createWorkspace(person, first, { setUp: true })
  await createWorkspace(person, second, { setUp: true })
  await signInAs(page, person)
  await open(page, '/')
  const switcher = page.getByRole('button', { name: 'Switch workspace' })
  await switcher.click()
  const other = (await switcher.textContent())?.includes(first) ? second : first
  await page.getByRole('menuitem', { name: new RegExp(other) }).click()
  await expect(switcher).toContainText(other)
})

test('ADMIN-22 a record is shared with a client and previewed as that client', async ({
  page,
}) => {
  await open(page, '/settings/workspace/clients')
  const client = uniqueName('Client')
  await page.getByRole('button', { name: 'New client' }).click()
  await page.getByPlaceholder('e.g. Acme Biologics').fill(client)
  await page.getByRole('button', { name: 'Add client' }).click()
  await expect(page.getByRole('complementary', { name: client })).toBeVisible()

  const lent = await withAdminDb(async (db) => {
    const project = (
      await db.query<{ id: string; client_id: string | null }>(
        `SELECT p.id, p.client_id FROM api.projects p
          WHERE p.workspace_id = '00000000-0000-4000-8000-000000000300'
            AND EXISTS (SELECT 1 FROM api.records r
                         WHERE r.project_id = p.id AND r.status = 'approved'
                           AND r.deleted_at IS NULL)
          ORDER BY p.id LIMIT 1`,
      )
    ).rows[0]
    const created = (
      await db.query<{ id: string }>(
        `SELECT id FROM api.clients WHERE name = $1`,
        [client],
      )
    ).rows[0]
    await db.query(`UPDATE api.projects SET client_id = $2 WHERE id = $1`, [
      project?.id,
      created?.id,
    ])

    return project
  })

  try {
    await page.reload()
    await page.getByRole('row').filter({ hasText: client }).click()
    await pickRecord(
      page,
      page.getByRole('button', { name: 'Share an approved record' }),
      'first',
    )
    await page.getByRole('button', { name: 'Share', exact: true }).click()
    await page.getByRole('button', { name: 'Preview as client' }).click()
    await expect(
      page.getByRole('button', { name: 'Close preview' }),
    ).toBeVisible()
  } finally {
    await withAdminDb((db) =>
      db.query(`UPDATE api.projects SET client_id = $2 WHERE id = $1`, [
        lent?.id,
        lent?.client_id ?? null,
      ]),
    )
  }
})

test('REV-12 the evidence page of a signed revision offers the PDF and the package', async ({
  page,
}) => {
  const signedRevision = await withAdminDb(
    async (db) =>
      (
        await db.query<{ revision_id: string }>(
          `SELECT s.revision_id FROM api.signatures s
             JOIN api.records r ON r.id = s.record_id
            WHERE r.workspace_id = '00000000-0000-4000-8000-000000000300'
            ORDER BY s.signed_at LIMIT 1`,
        )
      ).rows[0]?.revision_id,
  )

  expect(signedRevision).toBeTruthy()
  await open(page, `/evidence/${signedRevision}`)

  await expect(page.getByText(/Signed · frozen revision/)).toBeVisible()
  await expect(
    page.getByRole('table', { name: 'Frozen revision content' }),
  ).toBeVisible()

  await expect(
    page.getByRole('button', { name: 'Download record (PDF)' }),
  ).toBeEnabled()
  await expect(
    page.getByRole('button', { name: 'Export data (zip)' }),
  ).toBeEnabled()
  await expect(
    page.getByRole('button', { name: 'Create amendment' }),
  ).toBeVisible()
})
