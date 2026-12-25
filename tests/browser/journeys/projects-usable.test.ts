import { expect, test } from 'playwright/test'

import {
  createProject,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'
import { pickDay } from '../pick-day'

test.setTimeout(150_000)

test.use({ viewport: { width: 1440, height: 900 } })

const projectIdOf = (path: string) => path.split('/').pop() ?? ''

async function projectRow(id: string) {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{
      title: string
      stage: string | null
      modality: string | null
    }>(`select title, stage, modality from api.projects where id = $1`, [id])

    return rows[0]
  })
}

async function milestoneStatus(projectId: string, title: string) {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ status: string }>(
      `select status from api.study_tasks
        where project_id = $1 and task_type = 'milestone' and title = $2`,
      [projectId, title],
    )

    return rows[0]?.status
  })
}

test('a project is set up, planned and finished with plain words and no Save button', async ({
  page,
}) => {
  await signIn(page)
  const original = uniqueName('Usable project')
  const path = await createProject(page, original)
  const projectId = projectIdOf(path)

  // Settings save as you change: no Save button, the row follows the edit.
  await open(page, `${path}/settings`)
  await waitForHydration(page)
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  await expect(name).toHaveValue(original)
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(
    0,
  )

  const renamed = `${original} renamed`

  await name.fill(renamed)
  await expect
    .poll(async () => (await projectRow(projectId)).title)
    .toBe(renamed)

  await page.getByLabel('Stage').selectOption('Tech transfer')
  await expect
    .poll(async () => (await projectRow(projectId)).stage)
    .toBe('Tech transfer')
  expect((await projectRow(projectId)).title).toBe(renamed)

  // The header names the project as it was just saved.
  await open(page, path)
  await expect(page.getByRole('heading', { name: renamed })).toBeVisible()

  // A milestone that is already past due reads "Late", and the long rule
  // is behind a hover, not printed on the page.
  await open(page, `${path}/milestones`)
  await waitForHydration(page)
  await page
    .getByRole('button', { name: /^Add (a )?milestone/ })
    .first()
    .click()
  const dialog = page.getByRole('dialog')

  await dialog.getByLabel(/^Name/).fill('Cells banked')
  await pickDay(
    page,
    dialog.getByRole('button', { name: 'Due date', exact: true }),
    '2026-01-05',
  )
  await dialog.getByRole('button', { name: 'Add milestone' }).click()
  await expect(dialog).toBeHidden()

  const rule = page.getByText(/Late means the due date has passed/)

  await expect(page.getByText(/1 late/i).first()).toBeVisible()
  await expect(rule).toHaveCount(0)
  await page.getByRole('button', { name: 'More detail' }).first().click()
  await expect(rule).toBeVisible()
  await page.keyboard.press('Escape')
  await expect
    .poll(() => milestoneStatus(projectId, 'Cells banked'))
    .toBeTruthy()

  // The overview uses the same words as the milestone tab.
  await open(page, path)
  const row = page.getByRole('row', { name: /Cells banked/ })

  await expect(row).toContainText('Late')
  await expect(page.getByText('Overdue')).toHaveCount(0)
})
