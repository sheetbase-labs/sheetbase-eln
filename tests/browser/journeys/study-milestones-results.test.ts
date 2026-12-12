import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  DESIGN_USER,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'
import { pickDay } from '../pick-day'

test.setTimeout(180_000)

test.use({ viewport: { width: 1440, height: 1000 } })

interface MilestoneState {
  id: string
  title: string
  status: string
  due: string
  project_id: string | null
  owner: string | null
  moves: string[]
}

async function milestonesOf(studyId: string): Promise<MilestoneState[]> {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<MilestoneState>(
      `select t.id, t.title, t.status, t.due_at::date::text as due, t.project_id,
              (select a.user_id from api.study_task_assignments a
                where a.task_id = t.id and a.role = 'assignee' limit 1) as owner,
              coalesce((select array_agg(c.reason order by c.changed_at)
                 from api.study_task_due_changes c where c.task_id = t.id), '{}') as moves
         from api.study_tasks t
        where t.study_record_id = $1 and t.task_type = 'milestone'
        order by t.due_at, t.title`,
      [studyId],
    )

    return rows
  })
}

const named = async (studyId: string, title: string) =>
  (await milestonesOf(studyId)).find((row) => row.title === title)

async function addMilestone(page: Page, title: string, due: string) {
  await page
    .getByRole('button', { name: /^Add (a )?milestone/ })
    .first()
    .click()
  const dialog = page.getByRole('dialog', { name: 'Add a milestone' })
  await dialog.getByLabel(/^Name/).fill(title)
  await pickDay(
    page,
    dialog.getByRole('button', { name: 'Due date', exact: true }),
    due,
  )
  await dialog.getByRole('button', { name: 'Add milestone' }).click()
  await expect(dialog).toBeHidden()
  await expect(
    page.getByRole('table', { name: 'Study milestones' }).getByText(title),
  ).toBeVisible()
}

const tab = (page: Page, name: string) =>
  page.getByRole('tab', { name: new RegExp(`^${name}`) })

test('STUDY-02 a study gets its own milestones and the results of its experiments, on its own page', async ({
  page,
}) => {
  await signIn(page)

  // A study, made the way a person makes one.
  const title = uniqueName('Hold-time study')
  await open(page, '/studies')
  await waitForHydration(page)
  await page.getByRole('button', { name: 'New study' }).first().click()
  const create = page.getByRole('dialog')
  await create.getByLabel('Title').fill(title)
  await create.getByRole('button', { name: 'Create study' }).click()
  await expect(page).toHaveURL(/\/records\/[0-9a-f-]{36}/, { timeout: 30_000 })
  const studyId = new URL(page.url()).pathname.split('/')[2] ?? ''

  // Milestones: none yet, and the page says how to add one.
  await tab(page, 'Milestones').click()
  await expect(page.getByText('No milestones yet')).toBeVisible()
  expect(await milestonesOf(studyId)).toEqual([])

  // Add three. They belong to the study, not to a project.
  await addMilestone(page, 'Runs finished', '2026-11-02')
  await addMilestone(page, 'Report signed', '2026-12-01')
  await addMilestone(page, 'Pilot check', '2026-09-01')

  const added = await milestonesOf(studyId)

  expect(added.map((row) => [row.title, row.due, row.status])).toEqual([
    ['Pilot check', '2026-09-01', 'not_started'],
    ['Runs finished', '2026-11-02', 'not_started'],
    ['Report signed', '2026-12-01', 'not_started'],
  ])

  expect(added.every((row) => row.project_id === null)).toBe(true)
  await expect(tab(page, 'Milestones')).toContainText('3')

  // The table shows each with its date and status; a date in the past is late.
  const table = page.getByRole('table', { name: 'Study milestones' })
  await expect(table.getByText('Pilot check')).toBeVisible()
  await expect(table.getByText('Late', { exact: true }).first()).toBeVisible()
  await expect(table.getByText('Not started').first()).toBeVisible()

  // Pick one, rename it and give it an owner.
  await table.getByText('Report signed').click()
  const name = page.getByLabel('Name of Report signed')
  await name.fill('Report approved')
  await name.press('Enter')
  await expect
    .poll(async () => (await named(studyId, 'Report approved'))?.title)
    .toBe('Report approved')

  await page.getByLabel('Owner of Report approved').click()
  await page
    .getByRole('dialog')
    .last()
    .locator(`[data-option-id="${DESIGN_USER}"]`)
    .click()
  await expect
    .poll(async () => (await named(studyId, 'Report approved'))?.owner)
    .toBe(DESIGN_USER)

  // Move its date: a reason is kept.
  await page.getByRole('button', { name: 'Move date…' }).click()
  const move = page.getByRole('dialog', { name: /Move/ })
  await pickDay(
    page,
    move.getByRole('button', { name: 'New date', exact: true }),
    '2026-12-15',
  )
  await move.getByLabel(/^Reason/).fill('Waiting on the last run')
  await move.getByRole('button', { name: /^Move/ }).click()
  await expect(move).toBeHidden()
  await expect
    .poll(async () => await named(studyId, 'Report approved'))
    .toMatchObject({ due: '2026-12-15', moves: ['Waiting on the last run'] })

  // Mark it done, then reopen it.
  await page.getByRole('button', { name: 'Mark done' }).click()
  await expect
    .poll(async () => (await named(studyId, 'Report approved'))?.status)
    .toBe('completed')
  await expect(
    table.getByRole('row', { name: /Report approved/ }).getByText('Done'),
  ).toBeVisible()
  await expect(page.getByText('1 of 3 done ·')).toBeVisible()

  await page.getByRole('button', { name: 'Reopen' }).click()
  await expect
    .poll(async () => (await named(studyId, 'Report approved'))?.status)
    .toBe('not_started')
  await expect(page.getByText('0 of 3 done ·')).toBeVisible()

  // Delete the pilot check.
  await table.getByText('Pilot check').click()
  await page.getByRole('button', { name: 'Delete milestone' }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete milestone' })
    .click()
  await expect
    .poll(async () => (await milestonesOf(studyId)).map((row) => row.title))
    .toEqual(['Runs finished', 'Report approved'])
  await expect(tab(page, 'Milestones')).toContainText('2')

  // A study's milestones open straight from a link, and survive a reload.
  await open(page, `/records/${studyId}#milestones`)
  await expect(
    page
      .getByRole('table', { name: 'Study milestones' })
      .getByText('Runs finished'),
  ).toBeVisible()

  // Results: none until an experiment with results is in the study.
  await tab(page, 'Results').click()
  await expect(page.getByText('No experiments in this study yet')).toBeVisible()

  const experiment = await withAdminDb(async (db) => {
    const { rows } = await db.query<{
      id: string
      title: string
      results: number
    }>(
      `select r.id, r.title,
              (select count(*)::int from api.dataset_row_values v where v.reference_id = r.id) as results
         from api.records r
        where r.kind = 'experiment' and r.identifier = 'EXP-0142'`,
    )

    return rows[0]
  })

  expect(experiment.results).toBeGreaterThan(0)

  await tab(page, 'Details').click()
  await page.getByRole('button', { name: 'Add experiment' }).click()
  const picker = page.getByRole('dialog').last()
  await picker.getByRole('combobox').fill(experiment.title)
  await picker
    .getByRole('option', { name: new RegExp(experiment.title) })
    .first()
    .click()
  await expect(page.getByText(experiment.title)).toBeVisible()

  await tab(page, 'Results').click()
  await expect(
    page.getByText(`${experiment.results} results from 1 experiment`),
  ).toBeVisible()
  await expect(tab(page, 'Results')).toContainText(String(experiment.results))

  // The count per experiment, and every row with the experiment it came from.
  const byExperiment = page
    .getByRole('listitem')
    .filter({ hasText: 'EXP-0142' })

  await expect(byExperiment).toContainText(`${experiment.results} results`)

  const rows = page.getByRole('table', { name: /results$/ })
  await expect(rows.first().getByText('EXP-0142').first()).toBeVisible()
  await expect(rows.first().getByText('DS-0310').first()).toBeVisible()

  // The same results through the API, and a reload keeps the tab's data.
  const api = await page.evaluate(async (id) => {
    const response = await fetch('/api/db/rpc/study_results', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ p_study_record_id: id }),
    })

    // SAFETY: study_results answers with the documented total and experiments list.
    return (await response.json()) as {
      total: number
      experiments: { identifier: string; total: number }[]
    }
  }, studyId)

  expect(api.total).toBe(experiment.results)
  expect(api.experiments).toEqual([
    expect.objectContaining({
      identifier: 'EXP-0142',
      total: experiment.results,
    }),
  ])

  await open(page, `/records/${studyId}#results`)
  await expect(
    page.getByText(`${experiment.results} results from 1 experiment`),
  ).toBeVisible()
})
