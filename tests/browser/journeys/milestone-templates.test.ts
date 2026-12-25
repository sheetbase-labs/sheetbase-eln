import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { createProject, open, signIn, uniqueName, withAdminDb } from './helpers'
import { pickDay } from '../pick-day'

test.setTimeout(120_000)
test.use({ viewport: { width: 1440, height: 900 } })

const projectIdOf = (path: string) => path.split('/').pop() ?? ''

async function phasesOf(projectId: string): Promise<string[]> {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ name: string }>(
      `select name from api.study_workstreams
        where project_id = $1 order by position, name`,
      [projectId],
    )
    return rows.map((row) => row.name)
  })
}

interface PlannedMilestone {
  title: string
  due: string
  phase: string | null
  client_visible: boolean
  conditions: string[]
}

async function milestonesOf(projectId: string): Promise<PlannedMilestone[]> {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<PlannedMilestone>(
      `select t.title,
              to_char(t.due_at at time zone 'UTC', 'YYYY-MM-DD') as due,
              w.name as phase, t.client_visible,
              coalesce(array_agg(d.name order by d.name)
                filter (where d.id is not null), '{}') as conditions
         from api.study_tasks t
         left join api.study_workstreams w on w.id = t.workstream_id
         left join api.study_deliverables d on d.task_id = t.id
        where t.project_id = $1 and t.task_type = 'milestone'
        group by t.id, w.name
        order by t.due_at, t.title`,
      [projectId],
    )
    return rows
  })
}

async function templateNamed(name: string) {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{
      id: string
      version: number
      phases: { name: string }[]
      milestones: {
        title: string
        offsetDays: number
        phase: string | null
        clientVisible: boolean
        conditions: string[]
      }[]
    }>(
      `select id, version, phases, milestones from api.milestone_templates
        where name = $1`,
      [name],
    )
    return rows[0] ?? null
  })
}

async function addMilestone(
  page: Page,
  input: { title: string; due: string; newPhase?: string; phase?: string },
) {
  await page
    .getByRole('button', { name: /^Add (a )?milestone/ })
    .first()
    .click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/^Name/).fill(input.title)
  await pickDay(
    page,
    dialog.getByRole('button', { name: 'Due date', exact: true }),
    input.due,
  )

  if (input.newPhase) {
    await dialog.getByLabel(/^Phase$/).selectOption({ label: 'New phase…' })
    await dialog.getByLabel('Phase name').fill(input.newPhase)
  } else if (input.phase) {
    await dialog.getByLabel(/^Phase$/).selectOption({ label: input.phase })
  }

  await dialog.getByRole('button', { name: 'Add milestone' }).click()
  await expect(dialog).toBeHidden()
}

async function planAction(page: Page, name: string) {
  await page.getByRole('button', { name: 'More plan actions' }).click()
  await page.getByRole('menuitem', { name }).click()
}

test('MILESTONES-01 phases are added, renamed, ordered and deleted from the timeline', async ({
  page,
}) => {
  await signIn(page)
  const path = await createProject(page, uniqueName('Phase plan'))
  const projectId = projectIdOf(path)
  await open(page, `${path}/milestones`)

  await addMilestone(page, {
    title: 'Cells banked',
    due: '2026-10-05',
    newPhase: 'Upstream',
  })
  await expect.poll(() => phasesOf(projectId)).toEqual(['Upstream'])
  await expect
    .poll(async () => (await milestonesOf(projectId))[0]?.phase)
    .toBe('Upstream')

  await planAction(page, 'Phases…')
  const phases = page.getByRole('dialog', { name: 'Phases' })
  for (const name of ['Downstream', 'Release']) {
    await phases.getByLabel('New phase').fill(name)
    await phases.getByRole('button', { name: 'Add phase' }).click()
    await expect(phases.getByLabel(`Name of ${name}`)).toBeVisible()
  }
  await expect
    .poll(() => phasesOf(projectId))
    .toEqual(['Upstream', 'Downstream', 'Release'])

  await phases.getByLabel('Name of Downstream').fill('Purification')
  await phases.getByLabel('Name of Downstream').press('Enter')
  await expect
    .poll(() => phasesOf(projectId))
    .toEqual(['Upstream', 'Purification', 'Release'])

  await phases.getByRole('button', { name: 'Move Release up' }).click()
  await expect
    .poll(() => phasesOf(projectId))
    .toEqual(['Upstream', 'Release', 'Purification'])

  await phases.getByRole('button', { name: 'Delete Upstream' }).click()
  await phases.getByRole('button', { name: 'Delete phase' }).click()
  await expect
    .poll(() => phasesOf(projectId))
    .toEqual(['Release', 'Purification'])
  await expect
    .poll(async () => (await milestonesOf(projectId))[0])
    .toMatchObject({ title: 'Cells banked', phase: null })
  await page.keyboard.press('Escape')
  await expect(phases).toBeHidden()

  await page
    .getByRole('button', { name: /Cells banked/ })
    .first()
    .click()
  await page
    .getByLabel('Phase of Cells banked')
    .selectOption({ label: 'Purification' })
  await expect
    .poll(async () => (await milestonesOf(projectId))[0]?.phase)
    .toBe('Purification')
})

test('MILESTONES-02 a plan is saved as a template, changed in Settings and started on another project', async ({
  page,
}) => {
  await signIn(page)
  const source = await createProject(page, uniqueName('Template source'))
  await open(page, `${source}/milestones`)
  await addMilestone(page, {
    title: 'Kickoff',
    due: '2026-10-05',
    newPhase: 'Setup',
  })
  await addMilestone(page, {
    title: 'Report issued',
    due: '2026-11-04',
    phase: 'Setup',
  })

  const name = uniqueName('Tech transfer')
  await planAction(page, 'Save as template…')
  const save = page.getByRole('dialog', { name: 'Save as template' })
  await save.getByLabel('Template name').fill(name)
  await save.getByRole('button', { name: 'Save template' }).click()
  await expect(save).toBeHidden()

  await expect.poll(() => templateNamed(name)).not.toBeNull()
  const saved = await templateNamed(name)
  expect(saved?.phases.map((phase) => phase.name)).toEqual(['Setup'])
  expect(
    saved?.milestones.map((m) => [m.title, m.offsetDays, m.phase]),
  ).toEqual([
    ['Kickoff', 0, 'Setup'],
    ['Report issued', 30, 'Setup'],
  ])

  await open(page, `/settings/lab/milestone-templates?template=${saved?.id}`)
  const editor = page.getByRole('group', { name: `Template ${name}` })
  await expect(editor).toBeVisible()
  await editor.getByLabel('New phase').fill('Close-out')
  await editor.getByRole('button', { name: 'Add phase' }).click()
  await editor.getByRole('button', { name: 'Add milestone' }).click()
  await editor.getByLabel('Milestone 3 title').fill('Handover')
  await editor.getByLabel('Day of Handover').fill('45')
  await editor
    .getByLabel('Phase of Handover')
    .selectOption({ label: 'Close-out' })
  await editor.getByLabel('Client sees Handover').click()
  await editor
    .getByLabel('Conditions of Handover')
    .fill('Batch records sent; Client sign-off')

  await expect
    .poll(async () => (await templateNamed(name))?.milestones.at(-1), {
      timeout: 20_000,
    })
    .toEqual({
      title: 'Handover',
      offsetDays: 45,
      phase: 'Close-out',
      clientVisible: true,
      conditions: ['Batch records sent', 'Client sign-off'],
    })

  const target = await createProject(page, uniqueName('Template target'))
  const targetId = projectIdOf(target)
  await open(page, `${target}/milestones`)
  await page.getByRole('button', { name: 'Start from a template…' }).click()
  const start = page.getByRole('dialog', { name: 'Start from a template' })
  await start.getByRole('button', { name: 'Template', exact: true }).click()
  await page.getByRole('option', { name: new RegExp(name) }).click()
  await pickDay(
    page,
    start.getByRole('button', { name: 'Start date', exact: true }),
    '2027-01-04',
  )
  await expect(start.getByText('Handover')).toBeVisible()
  await start.getByRole('button', { name: 'Create plan' }).click()
  await expect(start).toBeHidden()

  await expect.poll(() => phasesOf(targetId)).toEqual(['Setup', 'Close-out'])
  await expect
    .poll(() => milestonesOf(targetId))
    .toEqual([
      {
        title: 'Kickoff',
        due: '2027-01-04',
        phase: 'Setup',
        client_visible: false,
        conditions: [],
      },
      {
        title: 'Report issued',
        due: '2027-02-03',
        phase: 'Setup',
        client_visible: false,
        conditions: [],
      },
      {
        title: 'Handover',
        due: '2027-02-18',
        phase: 'Close-out',
        client_visible: true,
        conditions: ['Batch records sent', 'Client sign-off'],
      },
    ])
  await expect(
    page.getByRole('button', { name: /Handover/ }).first(),
  ).toBeVisible()

  await open(page, `/settings/lab/milestone-templates?template=${saved?.id}`)
  await page
    .getByRole('group', { name: `Template ${name}` })
    .getByRole('button', { name: 'Delete template' })
    .click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete template' })
    .click()
  await expect.poll(() => templateNamed(name)).toBeNull()
  await expect.poll(() => milestonesOf(targetId)).toHaveLength(3)
})
