import { expect, test } from 'playwright/test'

import {
  createExperiment,
  createProject,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

test.setTimeout(180_000)

test.use({ viewport: { width: 1280, height: 900 } })

test('REV-05 submitting a notebook with a sheet checks the sheet saves itself, names it and uses the date picker', async ({
  page,
}) => {
  await signIn(page)
  const project = await createProject(page, uniqueName('Submit sheets'))

  const recordId = await createExperiment(
    page,
    project,
    uniqueName('Sheet run'),
  )

  await waitForHydration(page)

  await page.getByRole('button', { name: 'Start experiment' }).click()
  const starting = page.getByRole('dialog')

  if (await starting.count()) {
    await starting.getByRole('button', { name: /^start/i }).click()
  }

  await page.locator('[contenteditable="true"]').first().click()
  await page.keyboard.type('Titre doubled at 72 h.')

  await page
    .getByRole('button', { name: /^Insert block after/ })
    .first()
    .click()
  await page.getByRole('combobox', { name: /Insert block/ }).fill('Sheet')
  await page
    .getByRole('option', { name: /^Sheet\b/ })
    .first()
    .click()
  await expect(page.getByText('Sheet 1', { exact: true }).first()).toBeVisible()

  // Type a value straight into the sheet and submit without waiting: the
  // dialog has to wait for that edit to land, not ask the author about it.
  await page.getByText('New run — type a condition or paste rows').click()
  await page.keyboard.type('Run A')
  await page.keyboard.press('Enter')

  await page
    .getByRole('button', { name: 'Submit for review', exact: true })
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()

  // The sheet is named by its title, not an id fragment, and nothing asks
  // the author to check it by hand.
  await expect(dialog.getByRole('link', { name: 'Sheet 1' })).toBeVisible()
  await expect(dialog.getByText(/Sheet [0-9a-f]{8}/)).toHaveCount(0)
  await expect(dialog.getByText(/can’t see edits inside a sheet/)).toHaveCount(
    0,
  )
  await expect(dialog.getByText(/on the Results tab/)).toHaveCount(0)
  const checks = dialog.getByTestId('submission-readiness')
  await expect(checks.getByText('Sheets are saved')).toBeVisible()
  await expect(checks.getByText('Saving your latest sheet edits')).toHaveCount(
    0,
    { timeout: 30_000 },
  )

  // The shared date picker, not the browser's mm/dd/yyyy field.
  await expect(dialog.locator('input[type="date"]')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Review due date' }).click()
  await page
    .getByRole('button', { name: /15(st|nd|rd|th)/ })
    .first()
    .click()
  await expect(
    dialog.getByRole('button', { name: 'Review due date' }),
  ).not.toContainText('Project default')

  await dialog.getByRole('checkbox').first().check()
  const send = dialog.getByRole('button', { name: 'Submit', exact: true })
  await expect(send).toBeEnabled({ timeout: 30_000 })
  await send.click()
  await expect(page).toHaveURL(/\/review\/[0-9a-f-]{36}/)

  // What was submitted: the review exists with a due date, and the frozen
  // copy carries the value typed into the sheet just before submitting.
  await expect
    .poll(() =>
      withAdminDb(async (client) => {
        const found = await client.query<{
          state: string
          due: boolean
          frozen: string
        }>(
          `select s.state, s.due_at is not null as due,
                  (select count(*) from api.revision_sheet_evidence r
                    where r.revision_id = s.revision_id
                      and to_jsonb(r)::text like '%Run A%')::text as frozen
             from api.review_submissions s
            where s.record_id = $1
            order by s.created_at desc limit 1`,
          [recordId],
        )

        const row = found.rows.at(0)

        return row ? `${row.state}|${row.due}|${row.frozen}` : 'none'
      }),
    )
    .toMatch(/^[a-z_]+\|true\|[1-9]/)

  // The sheet's own page holds still too while the review is open.
  const sheetId = await withAdminDb(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      'select id from api.sheet_instances where notebook_record_id = $1',
      [recordId],
    )

    return rows[0].id
  })

  await open(page, `/sheets/${sheetId}`)
  await expect(page.getByText('Read-only', { exact: true })).toBeVisible()
  await expect(page.getByText(/^New run/)).toHaveCount(0)
})
