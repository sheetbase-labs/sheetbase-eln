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

test.setTimeout(150_000)
test.use({ viewport: { width: 1400, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

async function study(id: string) {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{
      title: string
      summary: string | null
      starts_on: string | null
      plan_version: number
      projects: number
      experiments: number
      snapshots: number
    }>(
      `select r.title, s.summary, s.starts_on::text, s.plan_version,
              (select count(*)::int from api.study_projects where study_record_id = r.id) as projects,
              (select count(*)::int from api.study_experiments where study_record_id = r.id) as experiments,
              (select count(*)::int from api.study_plan_snapshots where study_record_id = r.id) as snapshots
         from api.records r join api.studies s on s.record_id = r.id
        where r.id = $1`,
      [id],
    )

    return rows[0]
  })
}

test('a study is created, edited, linked to a project and an experiment, and its plan is snapshotted', async ({
  page,
}) => {
  const home = await createProject(page, uniqueName('Study home'))
  const other = uniqueName('Study other')
  await createProject(page, other)
  const homeId = home.split('/').pop() ?? ''
  const experimentTitle = uniqueName('Study experiment')
  const experimentId = await createExperiment(page, home, experimentTitle)
  const title = uniqueName('Stability study')

  await open(page, '/studies')
  await waitForHydration(page)
  await page.getByRole('button', { name: 'New study' }).first().click()

  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Title').fill(title)
  await dialog.getByLabel('Description').fill('Does it hold at 2-8C')
  await dialog.getByRole('button', { name: 'Create study' }).click()

  await expect(page).toHaveURL(/\/records\/[0-9a-f-]{36}/, { timeout: 30_000 })
  const studyId = new URL(page.url()).pathname.split('/')[2] ?? ''

  expect(await study(studyId)).toMatchObject({
    title,
    summary: 'Does it hold at 2-8C',
    plan_version: 1,
    projects: 0,
    experiments: 0,
  })

  // Edit the description in place, like a project's, then undo it.
  const editor = page.getByTestId('record-description').getByRole('textbox')
  await expect(editor).toHaveText('Does it hold at 2-8C')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('Holds for 12 weeks at 2-8C')
  await page.getByRole('heading', { level: 1 }).first().click()
  await expect
    .poll(async () => (await study(studyId)).summary)
    .toBe('Holds for 12 weeks at 2-8C')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect
    .poll(async () => (await study(studyId)).summary)
    .toBe('Does it hold at 2-8C')
  await expect(editor).toHaveText('Does it hold at 2-8C')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('Holds for 12 weeks at 2-8C')
  await page.getByRole('heading', { level: 1 }).first().click()
  await expect
    .poll(async () => (await study(studyId)).summary)
    .toBe('Holds for 12 weeks at 2-8C')

  // Link a participating project.
  const readOnly = await page.evaluate(async () => {
    const get = async (path: string) =>
      (await fetch(`/api/db/${path}`)).json() as Promise<unknown>

    const rights = (await fetch('/api/db/rpc/my_project_permissions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }).then((r) => r.json())) as { project_id: string; can_edit: boolean }[]

    const projects = (await get('projects?select=id,title')) as {
      id: string
      title: string
    }[]

    const editable = new Set(
      rights.filter((r) => r.can_edit).map((r) => r.project_id),
    )

    return projects.filter((p) => !editable.has(p.id)).map((p) => p.title)
  })

  await page.getByRole('button', { name: 'Add project' }).click()
  const picker = page.getByRole('dialog').last()
  await expect(picker.getByRole('option', { name: other })).toBeVisible()

  // Only projects the person can link are offered.
  for (const title of readOnly) {
    await expect(
      picker.getByRole('option', { name: title, exact: true }),
    ).toHaveCount(0)
  }

  await picker.getByRole('option', { name: other }).click()
  await expect(page.getByText('Participating')).toBeVisible()
  expect((await study(studyId)).projects).toBe(1)

  // Link an experiment.
  await page.getByRole('button', { name: 'Add experiment' }).click()
  await page
    .getByRole('dialog')
    .last()
    .getByRole('option', { name: new RegExp(experimentTitle) })
    .first()
    .click()
  await expect(page.getByText(experimentTitle)).toBeVisible()
  expect((await study(studyId)).experiments).toBe(1)

  // Keep a snapshot of the plan.
  await page.getByRole('button', { name: 'Keep this version…' }).click()

  const keep = page.getByRole('dialog', { name: 'Keep this version' })

  await keep.getByLabel('Why keep it?').fill('Before the first pull')
  await keep.getByRole('button', { name: 'Keep this version' }).click()
  await expect(page.getByText('Before the first pull')).toBeVisible()
  await expect(page.getByText('v2', { exact: true })).toBeVisible()
  expect(await study(studyId)).toMatchObject({ snapshots: 1, plan_version: 2 })

  // It shows in the list and a reload keeps the edits.
  await open(page, '/studies')
  await expect(page.getByRole('link', { name: title })).toBeVisible()
  await open(page, `/records/${studyId}`)
  await expect(
    page.getByTestId('record-description').getByRole('textbox'),
  ).toHaveText('Holds for 12 weeks at 2-8C')

  // An experiment opened by its record address still lands on its own page,
  // and a study opens straight from the list.
  await open(page, `/records/${experimentId}`)
  await expect(page).toHaveURL(new RegExp(`/experiments/${experimentId}`))

  await open(page, '/studies')
  await page.getByRole('link', { name: title }).click()
  await expect(page).toHaveURL(new RegExp(`/records/${studyId}`))
  await expect(page.getByTestId('record-description')).toBeVisible()

  void homeId
})
