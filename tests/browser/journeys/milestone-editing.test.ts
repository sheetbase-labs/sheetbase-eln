import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  DESIGN_USER,
  createProject,
  open,
  pickRecord,
  signIn,
  uniqueName,
  withAdminDb,
} from './helpers'
import { pickDay } from '../pick-day'

test.setTimeout(150_000)
test.use({ viewport: { width: 1440, height: 900 } })

const projectIdOf = (path: string) => path.split('/').pop() ?? ''

interface MilestoneState {
  id: string
  title: string
  owner: string | null
  conditions: string[]
  waits_for: string[]
  booked: string[]
}

async function milestonesOf(projectId: string): Promise<MilestoneState[]> {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<MilestoneState>(
      `select t.id, t.title,
              (select a.user_id from api.study_task_assignments a
                where a.task_id = t.id and a.role = 'assignee' limit 1) as owner,
              coalesce((select array_agg(d.name order by d.position nulls last, d.created_at)
                 from api.study_deliverables d where d.task_id = t.id), '{}') as conditions,
              coalesce((select array_agg(p.title order by p.title)
                 from api.study_task_dependencies x
                 join api.study_tasks p on p.id = x.predecessor_id
                where x.successor_id = t.id), '{}') as waits_for,
              coalesce((select array_agg(c.name order by c.name)
                 from api.study_task_resources r
                 join api.calendar_resources c on c.id = r.calendar_resource_id
                where r.task_id = t.id), '{}') as booked
         from api.study_tasks t
        where t.project_id = $1 and t.task_type = 'milestone'
        order by t.due_at, t.title`,
      [projectId],
    )
    return rows
  })
}

const named = async (projectId: string, title: string) =>
  (await milestonesOf(projectId)).find((row) => row.title === title)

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

async function select(page: Page, title: string) {
  await page
    .getByRole('button', { name: new RegExp(title) })
    .first()
    .click()
  await expect(page.getByLabel(`Name of ${title}`)).toBeVisible()
}

test('MILESTONES-03 a milestone is renamed, owned, linked, booked, its conditions edited, and deleted', async ({
  page,
}) => {
  await signIn(page)
  const path = await createProject(page, uniqueName('Editing plan'))
  const projectId = projectIdOf(path)
  const room = uniqueName('Suite')

  await withAdminDb((db) =>
    db.query(
      `insert into api.calendar_resources(workspace_id,name,code,resource_type,location)
       select workspace_id, $2, $2, 'room', 'Lab 3'
         from api.projects where id = $1`,
      [projectId, room],
    ),
  )

  await open(page, `${path}/milestones`)
  await addMilestone(page, 'Cells banked', '2026-10-05')
  await addMilestone(page, 'Batch made', '2026-11-02')
  await addMilestone(page, 'Scrap me', '2026-12-01')

  // Rename
  await select(page, 'Batch made')
  const name = page.getByLabel('Name of Batch made')
  await name.fill('Batch released')
  await name.press('Enter')
  await expect
    .poll(async () => (await named(projectId, 'Batch released'))?.title)
    .toBe('Batch released')

  // Owner: only lab staff are offered, so the seeded client contacts are not
  await page.getByLabel('Owner of Batch released').click()
  const owners = page.getByRole('dialog').last()
  await expect(owners.getByRole('option').first()).toBeVisible()
  await expect(owners.getByRole('option', { name: /\(CL-\d+\)/ })).toHaveCount(
    0,
  )
  await page.keyboard.press('Escape')

  // Owner: set, then clear
  await pickRecord(page, page.getByLabel('Owner of Batch released'), {
    id: DESIGN_USER,
  })
  await expect
    .poll(async () => (await named(projectId, 'Batch released'))?.owner)
    .toBe(DESIGN_USER)
  // The picker can still be settling from the save above, so choose again
  // until the owner is cleared.
  await expect(async () => {
    await pickRecord(
      page,
      page.getByLabel('Owner of Batch released'),
      /^Nobody/,
    )
    expect((await named(projectId, 'Batch released'))?.owner).toBeNull()
  }).toPass({ timeout: 30_000 })

  // Waits for: add, then remove
  await pickRecord(
    page,
    page.getByLabel('Milestone Batch released waits for'),
    /Cells banked/,
  )
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect
    .poll(async () => (await named(projectId, 'Batch released'))?.waits_for)
    .toEqual(['Cells banked'])
  await page
    .getByRole('button', { name: 'Stop waiting for Cells banked' })
    .click()
  await expect
    .poll(async () => (await named(projectId, 'Batch released'))?.waits_for)
    .toEqual([])
  await pickRecord(
    page,
    page.getByLabel('Milestone Batch released waits for'),
    /Cells banked/,
  )
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect
    .poll(async () => (await named(projectId, 'Batch released'))?.waits_for)
    .toEqual(['Cells banked'])

  // Book a resource, then release it
  await pickRecord(
    page,
    page.getByLabel('Instrument for Batch released'),
    new RegExp(room),
  )
  await pickDay(
    page,
    page.getByRole('button', { name: 'From', exact: true }),
    '2026-10-20',
  )
  await pickDay(
    page,
    page.getByRole('button', { name: 'To', exact: true }),
    '2026-10-21',
  )
  await page.getByRole('button', { name: 'Book', exact: true }).click()
  await expect
    .poll(async () => (await named(projectId, 'Batch released'))?.booked)
    .toEqual([room])
  await page.getByRole('button', { name: `Remove booking for ${room}` }).click()
  await expect
    .poll(async () => (await named(projectId, 'Batch released'))?.booked)
    .toEqual([])

  // Conditions: add three, rename, reorder, remove
  for (const condition of ['CoA signed', 'Stability read', 'QA review']) {
    await page.getByLabel('New condition').fill(condition)
    await page.getByRole('button', { name: 'Add condition' }).click()
    await expect(page.getByText(condition, { exact: true })).toBeVisible()
  }
  await expect
    .poll(async () => (await named(projectId, 'Batch released'))?.conditions)
    .toEqual(['CoA signed', 'Stability read', 'QA review'])

  await page.getByRole('button', { name: 'Rename CoA signed' }).click()
  await page.getByLabel('Name of CoA signed').fill('CoA signed by QP')
  await page.getByLabel('Name of CoA signed').press('Enter')
  await expect
    .poll(async () => (await named(projectId, 'Batch released'))?.conditions)
    .toEqual(['CoA signed by QP', 'Stability read', 'QA review'])

  await page.getByRole('button', { name: 'Move QA review up' }).click()
  await expect
    .poll(async () => (await named(projectId, 'Batch released'))?.conditions)
    .toEqual(['CoA signed by QP', 'QA review', 'Stability read'])

  await page.getByRole('button', { name: 'Remove Stability read' }).click()
  await expect
    .poll(async () => (await named(projectId, 'Batch released'))?.conditions)
    .toEqual(['CoA signed by QP', 'QA review'])

  // Delete a milestone
  await select(page, 'Scrap me')
  await page.getByRole('button', { name: 'Delete milestone' }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete milestone' })
    .click()
  await expect
    .poll(async () => (await milestonesOf(projectId)).map((m) => m.title))
    .toEqual(['Cells banked', 'Batch released'])
})
