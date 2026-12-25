import { expect, test } from 'playwright/test'

import {
  DESIGN_USER,
  createProject,
  signIn,
  uniqueName,
  withAdminDb,
} from './helpers'

test.setTimeout(300_000)

test.use({ viewport: { width: 1440, height: 900 } })

const WORKSPACE = '00000000-0000-4000-8000-000000000300'
const COUNT = 201

test('BG-02 a project over 200 experiments exports in the background and downloads from the bell', async ({
  page,
}) => {
  await signIn(page)

  const path = await createProject(page, uniqueName('Big export'))
  const projectId = path.split('/').at(-1) ?? ''

  await withAdminDb(async (db) => {
    await db.query('BEGIN')
    await db.query('SET LOCAL ROLE authenticated')
    await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({
        role: 'authenticated',
        sub: DESIGN_USER,
        workspace_id: WORKSPACE,
      }),
    ])
    await db.query(
      `SELECT api.create_record($1::uuid, 'experiment', 'Export experiment ' || g, 'draft', ARRAY[]::text[], '{}'::jsonb) FROM generate_series(1, $2::int) g`,
      [projectId, COUNT],
    )
    await db.query('COMMIT')
  })

  await page.reload()

  // The plain download refuses a project this big, so the button starts it
  // in the background instead.
  await page.getByRole('button', { name: 'More actions', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Export as .eln' }).click()
  await expect(
    page.getByText(`Exporting ${COUNT} experiments in the background`),
  ).toBeVisible()

  await page.getByRole('button', { name: /Notifications/ }).click()

  const task = page
    .getByTestId('background-task')
    .filter({ hasText: `Export ${COUNT} experiments` })
    .first()

  await expect(task).toContainText(`Export ${COUNT} experiments as .eln`)
  await expect(task).toContainText(/Ready to download/, { timeout: 240_000 })

  const download = page.waitForEvent('download')

  await task.getByRole('button', { name: 'Download' }).click()

  const file = await download

  expect(file.suggestedFilename()).toMatch(/\.eln$/)

  // The file is kept a week: past that the bell says so and offers a new export.
  await withAdminDb(async (db) => {
    await db.query(
      `UPDATE api.background_tasks SET result_expires_at = now() - interval '1 minute' WHERE kind = 'export_project' AND params->>'project_id' = $1`,
      [projectId],
    )
  })
  await page.reload()
  await page.getByRole('button', { name: /Notifications/ }).click()

  const expired = page
    .getByTestId('background-task')
    .filter({ hasText: `Export ${COUNT} experiments` })
    .first()

  await expect(expired).toContainText('Expired')
  await expect(expired.getByRole('button', { name: 'Download' })).toHaveCount(0)
  await expired.getByRole('button', { name: 'Export again' }).click()
  await expect(
    page
      .getByTestId('background-task')
      .filter({ hasText: `Export ${COUNT} experiments` })
      .first(),
  ).toContainText(/Waiting to start|\d+ of \d+|Ready/)
})
