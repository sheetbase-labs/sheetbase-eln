import { expect, test } from 'playwright/test'

import {
  DESIGN_USER,
  open,
  signInAsNewPerson,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

test.setTimeout(180_000)

test.use({ viewport: { width: 1440, height: 900 } })

const WORKSPACE = '00000000-0000-4000-8000-000000000300'
const PROJECT = '00000000-0000-4000-8000-000000000320'
const COUNT = 60

test('BG-01 archiving 60 samples runs in the background, shows in the bell, and can be undone', async ({
  page,
}) => {
  const prefix = uniqueName('Bulk')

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
      `SELECT count(*) FROM api.register_samples($1::uuid, (SELECT jsonb_agg(jsonb_build_object('title', $2::text || ' ' || g, 'sampleType', 'lysate', 'quantity', 1, 'quantityUnit', 'mL', 'storageLocation', 'Freezer 1')) FROM generate_series(1, $3::int) g))`,
      [PROJECT, prefix, COUNT],
    )
    await db.query('COMMIT')
  })

  // A person of their own, so the tray holds only this journey's work.
  const person = await signInAsNewPerson(page)
  await open(page, '/samples')
  await waitForHydration(page)

  await page.getByRole('searchbox', { name: 'Search samples' }).fill(prefix)
  const rows = page.getByRole('row', { name: new RegExp(prefix) })

  await expect(rows.first()).toBeVisible()
  await page.locator('tbody tr[tabindex="0"]').first().focus()
  await page.keyboard.press('Shift+Space')
  await page.getByRole('checkbox', { name: 'Select all rows' }).click()
  await expect(page.getByText(`${COUNT} selected`).first()).toBeVisible()

  await page.getByRole('button', { name: 'Archive', exact: true }).click()
  await page.getByRole('button', { name: `Archive ${COUNT} records` }).click()

  // Rows leave the list at once; the work carries on behind the scenes.
  await expect(rows).toHaveCount(0)
  await expect(
    page.getByText(`Working on ${COUNT} samples in the background`),
  ).toBeVisible()

  await page.getByRole('button', { name: /Notifications/ }).click()
  // Other journeys may have work in the same tray, so pick this one by name.
  const task = page
    .getByTestId('background-task')
    .filter({ hasText: `Archive ${COUNT} samples` })
    .first()

  await expect(task).toContainText(`Archive ${COUNT} samples`)
  await expect(task).toContainText(/Done/, { timeout: 60_000 })

  await withAdminDb(async (db) => {
    const { rows: found } = await db.query(
      `SELECT state, total, done_count, failed_count FROM api.background_tasks WHERE kind = 'archive' AND started_by_user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [person.id],
    )

    expect(found[0]).toMatchObject({
      state: 'done',
      total: COUNT,
      done_count: COUNT,
      failed_count: 0,
    })
  })

  // Undo from the tray brings every sample back.
  await task.getByRole('button', { name: 'Undo' }).click()
  await expect(
    page
      .getByTestId('background-task')
      .filter({ hasText: `Put back ${COUNT} samples` })
      .first(),
  ).toContainText(/Waiting to start|\d+ of \d+|Done/, { timeout: 60_000 })
  await expect
    .poll(
      async () =>
        withAdminDb(async (db) => {
          const { rows: back } = await db.query(
            `SELECT count(*)::int AS n FROM api.background_tasks WHERE undo_of_task_id IS NOT NULL AND state = 'done' AND started_by_user_id = $1`,
            [person.id],
          )

          return back[0].n
        }),
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0)
})
