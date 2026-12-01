/**
 * Journey: Settings → Workflows. A scientist without the Workflows setting
 * neither sees nor reaches the page; once an owner opens it to scientists they
 * give the workspace a Reviewed default and rename a status, and the database
 * holds what the page showed at each step.
 */
import { expect, test } from 'playwright/test'

import {
  createUser,
  createWorkspace,
  open,
  signInAs,
  uniqueName,
  withAdminDb,
} from './helpers'

test.setTimeout(120_000)

test.use({ viewport: { width: 1280, height: 900 } })

const REFUSAL = 'Your role can’t open this section'

test('a scientist reaches Workflows only once the owner opens the setting, and edits save', async ({
  page,
}) => {
  const owner = await createUser(uniqueName('Workflow owner'))
  const scientist = await createUser(uniqueName('Workflow scientist'))
  const workspaceId = await createWorkspace(owner, uniqueName('Workflow lab'), {
    setUp: true,
  })

  await withAdminDb((db) =>
    db.query(
      `insert into api.workspace_memberships(workspace_id, user_id, role) values ($1, $2, 'scientist')`,
      [workspaceId, scientist.id],
    ),
  )

  // 1. Without the setting: not in the navigation, and the page refuses.
  await signInAs(page, scientist)
  await open(page, '/settings/lab/record-workflows')
  await expect(page.getByText(REFUSAL)).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Start from a preset' }),
  ).toHaveCount(0)

  const none = await withAdminDb((db) =>
    db.query(
      `select count(*)::int as n from api.record_workflows where workspace_id = $1`,
      [workspaceId],
    ),
  )
  expect(none.rows[0].n).toBe(0)

  // 2. The owner opens the setting to scientists.
  await withAdminDb((db) =>
    db.query(
      `insert into api.settings_access(workspace_id, area, role, level) values ($1, 'workflows', 'scientist', 'manage')`,
      [workspaceId],
    ),
  )

  await open(page, '/settings/lab/record-workflows')
  await expect(page.getByText(REFUSAL)).toHaveCount(0)
  await expect(
    page
      .getByRole('navigation', { name: 'Settings sections' })
      .getByRole('link', { name: 'Workflows' }),
  ).toBeVisible()

  // 3. Give the workspace a Reviewed default.
  await page.getByRole('button', { name: 'Workspace default' }).click()
  await page.getByRole('button', { name: 'Set a default' }).click()
  await page.getByRole('radio', { name: /Reviewed/ }).click()
  await page.getByRole('button', { name: 'Switch to Reviewed' }).click()
  await expect(page.getByLabel('Name of the status').first()).toBeVisible({
    timeout: 30_000,
  })

  const made = await withAdminDb((db) =>
    db.query(
      `select w.id, w.preset, w.needs_review
         from api.record_workflows w
        where w.workspace_id = $1 and w.kind is null`,
      [workspaceId],
    ),
  )
  expect(made.rows).toHaveLength(1)
  expect(made.rows[0].preset).toBe('reviewed')
  expect(made.rows[0].needs_review).toBe(true)

  // 4. Rename the first status; it saves as it is typed.
  const first = page.getByLabel('Name of the status').first()
  const renamed = uniqueName('Queued')
  await first.fill(renamed)

  await expect
    .poll(
      async () =>
        (
          await withAdminDb((db) =>
            db.query(
              `select count(*)::int as n
                 from api.record_workflow_statuses s
                where s.workflow_id = $1 and s.label = $2`,
              [made.rows[0].id, renamed],
            ),
          )
        ).rows[0].n,
      { timeout: 30_000 },
    )
    .toBe(1)

  // 5. Taking the setting away again closes the page.
  await withAdminDb((db) =>
    db.query(
      `delete from api.settings_access where workspace_id = $1 and area = 'workflows' and role = 'scientist'`,
      [workspaceId],
    ),
  )

  await open(page, '/settings/lab/record-workflows')
  await expect(page.getByText(REFUSAL)).toBeVisible()
})

test('handing a reviewed kind back to the default in a regulated lab asks the admin for a reason', async ({
  page,
}) => {
  const owner = await createUser(uniqueName('Regulated owner'))

  const workspaceId = await createWorkspace(
    owner,
    uniqueName('Regulated lab'),
    {
      setUp: true,
    },
  )

  await withAdminDb((db) =>
    db.query(
      `update api.workspace_settings set regulated_lab = true where workspace_id = $1`,
      [workspaceId],
    ),
  )

  await signInAs(page, owner)
  await open(page, '/settings/lab/record-workflows')

  // Give Report its own Reviewed workflow.
  await page.getByRole('button', { name: 'Report', exact: true }).click()
  await page
    .getByRole('button', { name: 'Start from a preset' })
    .first()
    .click()
  await page.getByRole('radio', { name: /Reviewed/ }).click()
  await page.getByRole('button', { name: 'Switch to Reviewed' }).click()
  await expect(page.getByLabel('Name of the status').first()).toBeVisible({
    timeout: 30_000,
  })

  const own = () =>
    withAdminDb((db) =>
      db.query(
        `select count(*)::int as n from api.record_workflows where workspace_id = $1 and kind = 'report'`,
        [workspaceId],
      ),
    )

  expect((await own()).rows[0].n).toBe(1)

  // Handing it back turns review off, so the dialog asks why and holds the button.
  await page.getByRole('button', { name: 'Use the workspace default' }).click()
  const hand = page.getByRole('button', { name: 'Use the default' })
  await expect(page.getByRole('dialog').getByLabel('Reason')).toBeVisible({
    timeout: 30_000,
  })
  await expect(hand).toBeDisabled()
  await page
    .getByRole('dialog')
    .getByLabel('Reason')
    .fill('Reports are not GMP in this lab')
  await expect(hand).toBeEnabled()
  await hand.click()

  await expect
    .poll(async () => (await own()).rows[0].n, { timeout: 30_000 })
    .toBe(0)
  await expect(
    page.getByRole('button', { name: 'Start from a preset' }).first(),
  ).toBeVisible({
    timeout: 30_000,
  })
})

test('switching Experiment to Simple moves records in archived projects too, and says so in plain words', async ({
  page,
}) => {
  const owner = await createUser(uniqueName('Switch owner'))

  const workspaceId = await createWorkspace(owner, uniqueName('Switch lab'), {
    setUp: true,
  })

  const stamp = Date.now().toString(36).slice(-5).toUpperCase()

  // One project in use and one archived, each holding an experiment still in
  // the old "planned" status that no preset lists.
  const projects = await withAdminDb(async (db) => {
    const made: Record<'live' | 'old', string> = { live: '', old: '' }

    for (const [which, key] of [
      ['live', `SW${stamp}L`],
      ['old', `SW${stamp}O`],
    ] as const) {
      const { rows } = await db.query<{ id: string }>(
        `insert into api.projects(workspace_id, key, title) values ($1, $2, $3) returning id`,
        [workspaceId, key, `Switch ${which}`],
      )

      made[which] = rows[0].id
      await db.query(
        `insert into api.records(workspace_id, project_id, kind, identifier, title, status, created_by_user_id)
         values ($1, $2, 'experiment', $3, $3, 'planned', $4)`,
        [workspaceId, rows[0].id, `${key}-1`, owner.id],
      )
    }

    await db.query(
      `update api.projects set archived_at = now() where id = $1`,
      [made.old],
    )

    return made
  })

  const statuses = () =>
    withAdminDb(
      async (db) =>
        (
          await db.query<{ project_id: string; status: string }>(
            `select project_id, status from api.records
            where workspace_id = $1 and kind = 'experiment' order by identifier`,
            [workspaceId],
          )
        ).rows,
    )

  expect((await statuses()).map((r) => r.status)).toEqual([
    'planned',
    'planned',
  ])

  await signInAs(page, owner)
  await open(page, '/settings/lab/record-workflows')
  await page.getByRole('button', { name: 'Experiment', exact: true }).click()
  await page
    .getByRole('button', { name: 'Start from a preset' })
    .first()
    .click()
  await page.getByRole('radio', { name: /Simple/ }).click()

  // The move table words the old status, never its stored key.
  const dialog = page.getByRole('dialog')

  await expect(dialog.getByRole('cell', { name: 'Planned' })).toBeVisible({
    timeout: 30_000,
  })
  await expect(dialog.getByRole('cell', { name: /^planned$/ })).toHaveCount(0)

  await page.getByRole('button', { name: 'Switch to Simple' }).click()
  await expect(page.getByLabel('Name of the status').first()).toBeVisible({
    timeout: 30_000,
  })
  await expect(page.getByText(/project is archived/i)).toHaveCount(0)

  // Both records moved to a status of the new workflow, archived project too.
  const workflow = await withAdminDb(async (db) =>
    (
      await db.query<{ key: string }>(
        `select s.key from api.record_workflow_statuses s
           join api.record_workflows w on w.id = s.workflow_id
          where w.workspace_id = $1 and w.kind = 'experiment' and w.preset = 'simple'`,
        [workspaceId],
      )
    ).rows.map((r) => r.key),
  )

  const after = await statuses()

  expect(after).toHaveLength(2)
  for (const row of after) {
    expect(row.status).not.toBe('planned')
    expect(workflow).toContain(row.status)
  }
  expect(new Set(after.map((r) => r.project_id))).toEqual(
    new Set([projects.live, projects.old]),
  )
})
