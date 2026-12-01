/**
 * A record moves by its workflow. A lab's own experiment workflow (Backlog,
 * Doing, Blocked, Checking, Shipped, Dropped) lets the author move an
 * experiment to any status from the status menu, keeps the rules (a review
 * status is not offered, moving back asks why), and reads its words and
 * categories everywhere. A built-in regulated lab still offers no way to
 * finish by hand. Each step asserts the stored status and category.
 */
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createExperiment,
  createProject,
  open,
  signIn,
  uniqueName,
  withAdminDb,
} from './helpers'

test.setTimeout(180_000)

test.use({ viewport: { width: 1280, height: 900 } })

const KANBAN = [
  ['backlog', 'Backlog', 'not_started', true, null],
  ['doing', 'Doing', 'active', false, null],
  ['blocked', 'Blocked', 'active', false, null],
  ['checking', 'Checking', 'in_review', false, 'review'],
  ['shipped', 'Shipped', 'done', false, null],
  ['dropped', 'Dropped', 'cancelled', false, null],
] as const

async function workspaceId(): Promise<string> {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ workspace_id: string }>(
      `SELECT workspace_id FROM api.records WHERE id = (SELECT id FROM api.records WHERE kind = 'experiment' LIMIT 1)`,
    )

    return rows[0].workspace_id
  })
}

async function useKanban(ws: string): Promise<void> {
  await withAdminDb(async (db) => {
    await db.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1 AND kind = 'experiment'`,
      [ws],
    )

    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO api.record_workflows(workspace_id, kind, needs_review, reason_when_backwards)
       VALUES ($1, 'experiment', false, true) RETURNING id`,
      [ws],
    )

    for (const [i, [key, label, category, initial, setBy]] of KANBAN.entries())
      await db.query(
        `INSERT INTO api.record_workflow_statuses(workspace_id, workflow_id, key, label, category, position, is_initial, set_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [ws, rows[0].id, key, label, category, i, initial, setBy],
      )
  })
}

async function dropKanban(ws: string): Promise<void> {
  await withAdminDb((db) =>
    db.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1 AND kind = 'experiment'`,
      [ws],
    ),
  )
}

async function stored(id: string) {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ status: string; category: string }>(
      `SELECT r.status, internal.record_status_category(r.workspace_id, r.kind, r.status) AS category
         FROM api.records r WHERE r.id = $1`,
      [id],
    )

    return rows[0]
  })
}

async function openMenu(page: Page) {
  await page.locator('[data-workflow-status-trigger]').first().click()

  return page.getByRole('menu')
}

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('a lab’s own workflow moves an experiment through every status, keeping its rules', async ({
  page,
}) => {
  const ws = await workspaceId()
  const path = await createProject(page, uniqueName('Workflow moves'))
  const id = await createExperiment(page, path, uniqueName('Kanban run'))

  await useKanban(ws)

  try {
    await withAdminDb((db) =>
      db.query(`UPDATE api.records SET status = 'backlog' WHERE id = $1`, [id]),
    )
    await open(page, `/experiments/${id}/notebook`)
    const trigger = page.locator('[data-workflow-status-trigger]').first()

    // The header reads the lab's word for the status.
    await expect(trigger).toContainText('Backlog')
    expect(await stored(id)).toMatchObject({
      status: 'backlog',
      category: 'not_started',
    })

    // The menu groups the statuses by category; a status only a review sets is shown but not offered.
    let menu = await openMenu(page)

    for (const group of [
      'Not started',
      'Active',
      'In review',
      'Done',
      'Cancelled',
    ])
      await expect(menu.getByText(group, { exact: true })).toBeVisible()
    await expect(
      menu.getByRole('menuitem', { name: /Checking/ }),
    ).toHaveAttribute('aria-disabled', 'true')
    // The owner may change the workflow, so the menu says where.
    await expect(
      menu.getByRole('menuitem', { name: 'Edit the workflow' }),
    ).toBeVisible()

    await menu.getByRole('menuitem', { name: /^Doing/ }).click()
    await expect(trigger).toContainText('Doing', { timeout: 15_000 })
    expect(await stored(id)).toMatchObject({
      status: 'doing',
      category: 'active',
    })

    menu = await openMenu(page)
    await menu.getByRole('menuitem', { name: /^Shipped/ }).click()
    await expect(trigger).toContainText('Shipped', { timeout: 15_000 })
    expect(await stored(id)).toMatchObject({
      status: 'shipped',
      category: 'done',
    })

    // Moving back asks why, and keeps the reason with the change.
    menu = await openMenu(page)
    await menu.getByRole('menuitem', { name: /^Blocked/ }).click()
    const dialog = page.getByRole('dialog')

    await expect(dialog.getByText('Why is it moving to Blocked?')).toBeVisible()
    await expect(
      dialog.getByRole('button', { name: /Move to Blocked/ }),
    ).toBeDisabled()
    await dialog.getByLabel('Reason').fill('Waiting for the reagent')
    await dialog.getByRole('button', { name: /Move to Blocked/ }).click()
    await expect(trigger).toContainText('Blocked', { timeout: 15_000 })
    expect(await stored(id)).toMatchObject({
      status: 'blocked',
      category: 'active',
    })

    const sent = await withAdminDb(async (db) => {
      const { rows } = await db.query<{ payload: Record<string, string> }>(
        `SELECT payload FROM api.change_events
          WHERE entity_uuid = $1 AND payload->>'effect' = 'status_changed' ORDER BY sequence`,
        [id],
      )

      return rows.map((r) => r.payload)
    })

    expect(sent.map((p) => p.status)).toEqual(['doing', 'shipped', 'blocked'])
    expect(sent.at(-1)).toMatchObject({
      category: 'active',
      fromCategory: 'done',
      reason: 'Waiting for the reagent',
      workflowSource: 'kind',
    })
  } finally {
    await dropKanban(ws)
  }
})

test('the experiments list reads a lab’s own status words and groups them under the status tabs', async ({
  page,
}) => {
  const ws = await workspaceId()
  const path = await createProject(page, uniqueName('Workflow list'))
  const title = uniqueName('Listed run')
  const id = await createExperiment(page, path, title)

  await useKanban(ws)

  try {
    await withAdminDb((db) =>
      db.query(`UPDATE api.records SET status = 'blocked' WHERE id = $1`, [id]),
    )
    await open(page, `/experiments?tab=inprogress`)
    // The lab's Blocked is an active status, so the In progress tab lists it,
    // in the lab's own word.
    const row = page.getByRole('row', { name: new RegExp(title) })

    await expect(row).toBeVisible({ timeout: 30_000 })
    await expect(row).toContainText('Blocked')
  } finally {
    await dropKanban(ws)
  }
})

test('a regulated lab’s built-in experiment offers only its usual moves, and no way to finish by hand', async ({
  page,
}) => {
  const path = await createProject(page, uniqueName('Built-in moves'))
  const id = await createExperiment(page, path, uniqueName('Plain run'))

  await withAdminDb((db) =>
    db.query(`UPDATE api.records SET status = 'in_progress' WHERE id = $1`, [
      id,
    ]),
  )
  await open(page, `/experiments/${id}/notebook`)
  const trigger = page.locator('[data-workflow-status-trigger]').first()

  await expect(trigger).toContainText('In progress')
  let menu = await openMenu(page)

  // Review and approval come only from a review.
  await expect(
    menu.getByRole('menuitem', { name: /In review/ }),
  ).toHaveAttribute('aria-disabled', 'true')
  await expect(
    menu.getByRole('menuitem', { name: /Approved/ }),
  ).toHaveAttribute('aria-disabled', 'true')
  await menu.getByRole('menuitem', { name: /On hold/ }).click()

  // A built-in experiment always says why.
  await page.getByRole('dialog').getByLabel('Reason').fill('Reagent late')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Move to On hold/ })
    .click()
  await expect(trigger).toContainText('On hold', { timeout: 15_000 })
  expect(await stored(id)).toMatchObject({
    status: 'on_hold',
    category: 'active',
  })

  menu = await openMenu(page)
  // The design lab is regulated: experiments finish only through a signed
  // review, so Complete is not a status here and Approved is set by approval.
  await expect(menu.getByRole('menuitem', { name: /Complete/ })).toHaveCount(0)
  await expect(
    menu.getByRole('menuitem', { name: /Approved/ }),
  ).toHaveAttribute('aria-disabled', 'true')
  await menu.getByRole('menuitem', { name: /In progress/ }).click()
  await page.getByRole('dialog').getByLabel('Reason').fill('Reagent arrived')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Move to In progress/ })
    .click()
  await expect(trigger).toContainText('In progress', { timeout: 15_000 })
  expect(await stored(id)).toMatchObject({
    status: 'in_progress',
    category: 'active',
  })
})

test('a lab that renamed its first status can still start an experiment', async ({
  page,
}) => {
  const ws = await workspaceId()
  const path = await createProject(page, uniqueName('Workflow start'))
  const id = await createExperiment(page, path, uniqueName('Renamed start'))

  await useKanban(ws)

  try {
    // The lab calls its not-started status Queued and has no "draft" at all.
    await withAdminDb(async (db) => {
      await db.query(
        `UPDATE api.record_workflow_statuses SET key = 'queued', label = 'Queued'
          WHERE workspace_id = $1 AND key = 'backlog'`,
        [ws],
      )
      await db.query(`UPDATE api.records SET status = 'queued' WHERE id = $1`, [
        id,
      ])
    })
    await open(page, `/experiments/${id}/notebook`)
    const trigger = page.locator('[data-workflow-status-trigger]').first()

    await expect(trigger).toContainText('Queued')
    expect(await stored(id)).toMatchObject({
      status: 'queued',
      category: 'not_started',
    })

    await page.getByRole('button', { name: 'Start experiment' }).click()
    const starting = page.getByRole('dialog')

    if (await starting.count())
      await starting.getByRole('button', { name: /^start/i }).click()

    // It starts into the lab's first active status.
    await expect(trigger).toContainText('Doing', { timeout: 15_000 })
    expect(await stored(id)).toMatchObject({
      status: 'doing',
      category: 'active',
    })
  } finally {
    await dropKanban(ws)
  }
})
