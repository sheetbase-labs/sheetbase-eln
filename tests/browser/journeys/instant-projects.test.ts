import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createProject,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'
import { pickDay } from '../pick-day'

// Saves on the shared instant path (src/lib/instant) in the projects area:
// the screen changes the moment someone acts, the save runs behind it, and a
// refusal is taken back with the reason shown and the typing kept.

test.setTimeout(180_000)

test.use({ viewport: { width: 1440, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

// Holds matching saves on the server for `ms`, so the test can look at the
// screen while it is still saving.
async function slow(page: Page, pattern: RegExp, ms: number): Promise<void> {
  await page.route(pattern, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    await route.fulfill({ response: await route.fetch() })
  })
}

async function addMilestone(page: Page, title: string, due: string) {
  await page
    .getByRole('button', { name: /^Add (a )?milestone/ })
    .first()
    .click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/^Name/).fill(title)
  await pickDay(
    page,
    dialog.getByRole('button', { name: 'Due date', exact: true }),
    due,
  )
  await dialog.getByRole('button', { name: 'Add milestone' }).click()
  await expect(dialog).toBeHidden()
}

const dueOf = (title: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<{ due: string; status: string }>(
      `select to_char(due_at at time zone 'UTC', 'YYYY-MM-DD') as due, status
         from api.study_tasks where title = $1`,
      [title],
    )

    return rows[0]
  })

test('INSTANT-P01 a milestone date moves at once, and a refused move comes back with the reason and the typing', async ({
  page,
}) => {
  const title = uniqueName('Instant milestone')
  const path = await createProject(page, uniqueName('Instant plan'))
  await open(page, `${path}/milestones`)
  await addMilestone(page, title, '2026-10-05')
  await page
    .getByRole('button', { name: new RegExp(title) })
    .first()
    .click()

  // Accepted: the dialog closes and the new date shows well before the server
  // answers (2.5 s here).
  await slow(page, /\/rpc\/move_study_task_due/, 2500)
  await page.getByRole('button', { name: 'Move date…' }).click()
  const dialog = page.getByRole('dialog')
  await pickDay(
    page,
    dialog.getByRole('button', { name: 'New date', exact: true }),
    '2026-10-20',
  )
  await dialog
    .getByPlaceholder('e.g. Material release slipped a week')
    .fill('Material release slipped')

  const saved = page.waitForResponse(/\/rpc\/move_study_task_due/)
  await dialog.getByRole('button', { name: 'Move date' }).click()
  await expect(dialog).toBeHidden({ timeout: 1000 })
  await expect(page.getByText(/20 Oct/).first()).toBeVisible({ timeout: 1000 })
  expect((await saved).ok()).toBe(true)
  await expect.poll(async () => (await dueOf(title)).due).toBe('2026-10-20')
  await expect(page.getByText('Date changed').first()).toBeVisible()

  // Refused: the old date comes back, the reason shows and the dialog
  // reopens with what was typed.
  await page.unroute(/\/rpc\/move_study_task_due/)
  await page.route(/\/rpc\/move_study_task_due/, (route) =>
    route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 'SB005',
        message: 'bad date',
      }),
    }),
  )
  await page.getByRole('button', { name: 'Move date…' }).click()
  await pickDay(
    page,
    page
      .getByRole('dialog')
      .getByRole('button', { name: 'New date', exact: true }),
    '2026-11-03',
  )
  await page
    .getByRole('dialog')
    .getByPlaceholder('e.g. Material release slipped a week')
    .fill('Second attempt')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Move date' })
    .click()

  await expect(page.getByText(/task input is invalid/i).first()).toBeVisible()
  await expect(
    page
      .getByRole('dialog')
      .getByPlaceholder('e.g. Material release slipped a week'),
  ).toHaveValue('Second attempt')
  expect((await dueOf(title)).due).toBe('2026-10-20')
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

test('INSTANT-P02 a request decision shows at once, and a refused one comes back with the note', async ({
  page,
}) => {
  const title = uniqueName('Instant request')
  await open(page, '/requests?tab=all')
  await waitForHydration(page)
  const what = page.getByRole('textbox', { name: /In a few words/ })

  await expect(async () => {
    if (!(await what.isVisible()))
      await page
        .getByRole('button', { name: 'New request' })
        .first()
        .click({ timeout: 2000 })
    await expect(what).toBeVisible({ timeout: 3000 })
  }).toPass({ timeout: 30_000 })
  await what.fill(title)
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByText(/^Request .+ sent$/)).toBeVisible({
    timeout: 30_000,
  })

  await open(page, '/requests?tab=triage')
  await waitForHydration(page)
  await page.getByRole('searchbox').fill(title)
  const row = page.getByRole('row', { name: new RegExp(title) })
  await expect(row).toBeVisible({ timeout: 30_000 })

  // Refused first: back to Requested, reason shown, note kept.
  await page.route(/\/rpc\/decide_request/, (route) =>
    route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({
        code: '22023',
        message: 'this request is already declined',
      }),
    }),
  )
  await row.getByRole('button', { name: /Handle/ }).click()
  await page.getByLabel(/^Note for/).fill('Not this week')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Decline' })
    .click()
  await expect(page.getByText('this request is already declined')).toBeVisible()
  await expect(page.getByLabel(/^Note for/)).toHaveValue('Not this week')
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await page.unroute(/\/rpc\/decide_request/)

  // Accepted: the row shows Accepted while the server is still answering.
  await slow(page, /\/rpc\/decide_request/, 2500)
  await row.getByRole('button', { name: /Handle/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Accept' }).click()
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 1000 })
  // It leaves the "To handle" tab and reads Accepted under All, still
  // before the server has answered (2.5 s here).
  await expect(row).toBeHidden({ timeout: 1000 })
  await page.getByRole('tab', { name: /^All/ }).click()
  await expect(row.getByText('Accepted')).toBeVisible({ timeout: 1000 })

  // Let the held save finish so no route outlives the test.
  await page.waitForResponse(/\/rpc\/decide_request/)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})
