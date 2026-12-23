import { expect, test } from 'playwright/test'

import { DESIGN_USER, open, signIn, uniqueName, withAdminDb } from './helpers'

test.setTimeout(120_000)

test.use({ viewport: { width: 1440, height: 1000 } })

const WORKSPACE = '00000000-0000-4000-8000-000000000300'

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

async function addField(
  label: string,
  name: string,
  description: string | null = 'Measured in the lab.',
) {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ id: string }>(
      `insert into api.record_field_definitions
         (workspace_id, kind, field_name, label, display_order, logical_type, description, lifecycle, created_by_user_id)
       values ($1, 'sample', $2, $3,
         (select coalesce(max(display_order), 0) + 1 from api.record_field_definitions where workspace_id = $1),
         'decimal', $5, 'active', $4)
       returning id`,
      [WORKSPACE, name, label, DESIGN_USER, description],
    )

    return rows[0].id
  })
}

const stored = (id: string) =>
  withAdminDb(
    async (db) =>
      (
        await db.query<{
          unit: { symbol: string } | null
          description: string | null
          label: string
        }>(
          'select unit, description, label from api.record_field_definitions where id = $1',
          [id],
        )
      ).rows[0],
  )

test('a lab fixes a unit written in a field name, undoes it, and leaves another alone', async ({
  page,
}) => {
  const stamp = Date.now().toString(36)
  const label = `Titre ${stamp} (mM)`
  const idle = `Reading ${stamp} (rpm)`
  const fieldId = await addField(label, `titre_${stamp}`)
  const idleId = await addField(idle, `reading_${stamp}`)

  await open(page, '/settings/lab/data-check')

  const row = page.getByRole('row').filter({ hasText: label })
  await expect(row).toBeVisible()

  // One click sets the unit and keeps everything else.
  await row.getByRole('button', { name: 'Set unit' }).click()
  await expect
    .poll(() => stored(fieldId).then((f) => f.unit))
    .toEqual({ symbol: 'mM' })
  expect((await stored(fieldId)).label).toBe(label)
  await expect(page.getByRole('row').filter({ hasText: label })).toHaveCount(0)

  // Undo puts it back.
  await page.getByRole('button', { name: 'Undo' }).first().click()
  await expect.poll(() => stored(fieldId).then((f) => f.unit)).toBeNull()
  await expect(page.getByRole('row').filter({ hasText: label })).toBeVisible()

  // Leaving one alone keeps it out of the list, and it stays out after a reload.
  const other = page.getByRole('row').filter({ hasText: idle })
  await other.getByRole('button', { name: 'Leave as it is' }).click()
  await expect(page.getByRole('row').filter({ hasText: idle })).toHaveCount(0)
  await expect
    .poll(() =>
      withAdminDb(
        async (db) =>
          (
            await db.query(
              'select 1 from api.data_check_dismissals where subject_id = $1',
              [idleId],
            )
          ).rowCount,
      ),
    )
    .toBe(1)
  await open(page, '/settings/lab/data-check')
  await expect(page.getByRole('row').filter({ hasText: idle })).toHaveCount(0)

  // It can be shown again.
  await page.getByRole('tab', { name: /Left as they are/ }).click()
  await page
    .getByRole('row')
    .filter({ hasText: idle })
    .getByRole('button', { name: 'Show again' })
    .click()
  await expect
    .poll(() =>
      withAdminDb(
        async (db) =>
          (
            await db.query(
              'select 1 from api.data_check_dismissals where subject_id = $1',
              [idleId],
            )
          ).rowCount,
      ),
    )
    .toBe(0)
})

test('a field with no description gets one written by the scientist', async ({
  page,
}) => {
  const stamp = Date.now().toString(36)
  const label = uniqueName('Yield note').replace(/\s/g, ' ')
  const fieldId = await addField(label, `yield_${stamp}`, null)
  await withAdminDb((db) =>
    db.query(
      'update api.record_field_definitions set unit = \'{"symbol":"g"}\' where id = $1',
      [fieldId],
    ),
  )

  await open(page, '/settings/lab/data-check')

  await page
    .getByRole('row')
    .filter({ hasText: label })
    .getByRole('button', { name: 'Describe it' })
    .click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('What it means').fill('Mass of product, in grams.')
  await dialog.getByRole('button', { name: 'Save description' }).click()
  await expect
    .poll(() => stored(fieldId).then((f) => f.description))
    .toBe('Mass of product, in grams.')
  expect((await stored(fieldId)).unit).toEqual({ symbol: 'g' })
})
