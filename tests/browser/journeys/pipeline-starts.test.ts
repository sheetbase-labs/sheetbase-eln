import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { open, signIn, uniqueName, withAdminDb } from './helpers'

test.setTimeout(180_000)
test.use({ viewport: { width: 1280, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

async function newPipeline(page: Page, name: string): Promise<string> {
  await open(page, '/pipelines')
  await page.getByRole('button', { name: 'New pipeline' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/^key/i).fill(`starts_${Date.now().toString(36)}`)
  await dialog.getByLabel(/^name/i).fill(name)
  await dialog.getByRole('button', { name: 'Create pipeline' }).click()
  await expect(page).toHaveURL(/\/pipelines\/[0-9a-f-]{36}(\/steps)?$/)

  return new URL(page.url()).pathname.split('/')[2] ?? ''
}

const savedRules = (id: string) =>
  withAdminDb(async (db) => {
    const found = await db.query<{ start_rules: Record<string, unknown> }>(
      'select start_rules from api.pipeline_definitions where id = $1',
      [id],
    )

    return found.rows[0]?.start_rules ?? {}
  })

test('Starts and runs saves as you change, edits a daily start in place and lists only the actions the pipeline uses', async ({
  page,
}) => {
  const id = await newPipeline(page, uniqueName('Starts journey'))

  await withAdminDb((db) =>
    db.query(
      `insert into api.pipeline_schedules (workspace_id, definition_id, kind, spec)
       select workspace_id, id, 'daily', '{"dailyAt":"09:10","timeZone":"Europe/London"}'::jsonb
         from api.pipeline_definitions where id = $1`,
      [id],
    ),
  )

  await open(page, `/pipelines/${id}/starts`)
  await expect(page.getByRole('heading', { name: 'Reads as' })).toBeVisible()

  // The board has no Save / Discard buttons: rules save as you change.
  await expect(page.getByRole('button', { name: 'Save rules' })).toHaveCount(0)

  // A pipeline with no ELN action steps shows no policy rows.
  await expect(
    page.getByText('This pipeline doesn’t change anything in the ELN'),
  ).toBeVisible()
  await expect(page.getByRole('group', { name: /What .* may do/ })).toHaveCount(
    0,
  )

  // Step 1: change the batching wait; it saves by itself.
  const wait = page.getByLabel('Wait', { exact: true })
  await wait.fill('7')
  await expect(page.getByText('Rules saved').first()).toBeVisible()
  await expect.poll(async () => (await savedRules(id)).waitMinutes).toBe(7)

  // Step 2: change the missed-runs rule.
  await page.getByLabel('Missed runs').selectOption('skip')
  await expect.poll(async () => (await savedRules(id)).missedRuns).toBe('skip')

  // Step 3: both survive a reload.
  await page.reload()
  await expect(page.getByLabel('Wait', { exact: true })).toHaveValue('7')
  await expect(page.getByLabel('Missed runs')).toHaveValue('skip')

  // Step 4: edit the daily start's time in the row.
  const time = page.getByLabel('Schedule time')
  await expect(time).toHaveValue('09:10')
  await time.fill('07:45')
  await time.press('Enter')
  await expect(page.getByText('Schedule saved').first()).toBeVisible()
  await expect
    .poll(async () =>
      withAdminDb(async (db) => {
        const found = await db.query<{ spec: { dailyAt?: string } }>(
          'select spec from api.pipeline_schedules where definition_id = $1',
          [id],
        )

        return found.rows[0]?.spec.dailyAt
      }),
    )
    .toBe('07:45')

  // Step 5: an invalid time is refused and the row keeps the saved time.
  await page.getByLabel('Schedule time').fill('25:99')
  await page.getByLabel('Schedule time').press('Enter')
  await expect(page.getByLabel('Schedule time')).toHaveValue('07:45')

  // Step 6: Undo on the saved toast puts the previous rule back.
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, {
    timeout: 15_000,
  })
  await page.getByLabel('Wait', { exact: true }).fill('3')
  await page.getByRole('button', { name: 'Undo', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(async () => (await savedRules(id)).waitMinutes).toBe(7)
  await expect(page.getByLabel('Wait', { exact: true })).toHaveValue('7')
})
