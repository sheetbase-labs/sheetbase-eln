/**
 * A lab that renames its statuses keeps a working app. The lab writes its own
 * experiment and report workflows with none of the built-in words (To plan, At
 * the bench, Checking, Banked), and every screen follows the category: a new
 * draft starts in the lab's first status, Start and Finish read the status's
 * category, the list and tabs group by category, a lab that needs review has no
 * Finish at all, and a report reads in the lab's words. Each step asserts the
 * stored status and category, and that no stored key leaks onto the page.
 * A record finished in the lab's own words reaches a client; one still at the
 * bench does not.
 *
 * Tasks, shipments and materials are not in this sweep on purpose: they keep
 * the fixed states of the plan, the courier and the stock room.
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

test.setTimeout(240_000)

test.use({ viewport: { width: 1280, height: 900 } })

const STEPS = [
  ['to_plan', 'To plan', 'not_started', true, null],
  ['at_bench', 'At the bench', 'active', false, null],
  ['fixes', 'Fixes', 'active', false, 'return'],
  ['checking', 'Checking', 'in_review', false, 'review'],
  ['banked', 'Banked', 'done', false, null],
  ['dropped', 'Dropped', 'cancelled', false, null],
] as const

const LEAKS = ['to_plan', 'at_bench', 'in_progress']

async function workspaceId(): Promise<string> {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ workspace_id: string }>(
      `SELECT workspace_id FROM api.records WHERE kind = 'experiment' LIMIT 1`,
    )

    return rows[0].workspace_id
  })
}

async function useWorkflow(
  ws: string,
  kind: string,
  needsReview: boolean,
  steps: readonly (readonly [string, string, string, boolean, string | null])[],
): Promise<void> {
  await withAdminDb(async (db) => {
    await db.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1 AND kind = $2`,
      [ws, kind],
    )

    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO api.record_workflows(workspace_id, kind, needs_review, reason_when_backwards)
       VALUES ($1, $2, $3, false) RETURNING id`,
      [ws, kind, needsReview],
    )

    for (const [i, [key, label, category, initial, setBy]] of steps.entries())
      await db.query(
        `INSERT INTO api.record_workflow_statuses(workspace_id, workflow_id, key, label, category, position, is_initial, set_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [ws, rows[0].id, key, label, category, i, initial, setBy],
      )
  })
}

async function dropWorkflow(ws: string, kind: string): Promise<void> {
  await withAdminDb((db) =>
    db.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1 AND kind = $2`,
      [ws, kind],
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

async function expectNoKeys(page: Page): Promise<void> {
  const text = await page.locator('main').innerText()

  for (const key of LEAKS) expect(text).not.toContain(key)
}

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('an experiment in a lab’s own words starts, lists and finishes by category', async ({
  page,
}) => {
  const ws = await workspaceId()
  const path = await createProject(page, uniqueName('Sweep'))

  await useWorkflow(ws, 'experiment', false, STEPS)

  try {
    // A new draft starts in the lab's first status, not a built-in word.
    const title = uniqueName('Sweep run')
    const id = await createExperiment(page, path, title)

    expect(await stored(id)).toEqual({
      status: 'to_plan',
      category: 'not_started',
    })
    const trigger = page.locator('[data-workflow-status-trigger]').first()

    await expect(trigger).toContainText('To plan')
    await expect(
      page.getByRole('button', { name: 'Start experiment' }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Finish experiment' }),
    ).toHaveCount(0)
    await expectNoKeys(page)

    // Start moves it to the lab's first active status.
    await page.getByRole('button', { name: 'Start experiment' }).click()
    await expect(trigger).toContainText('At the bench', { timeout: 30_000 })
    expect(await stored(id)).toEqual({ status: 'at_bench', category: 'active' })

    // The list groups it under In progress, in the lab's words, with the next move.
    await open(page, '/experiments?tab=inprogress')
    const row = page.getByRole('row', { name: new RegExp(title) })

    await expect(row).toBeVisible({ timeout: 30_000 })
    await expect(row).toContainText('At the bench')
    await expect(row).toContainText('Finish and submit')
    await expectNoKeys(page)

    // Finish goes straight to the lab's done status, with no review to pass.
    await open(page, `/experiments/${id}/notebook`)
    await page.getByRole('button', { name: 'Finish experiment' }).click()
    await expect(
      page.locator('[data-workflow-status-trigger]').first(),
    ).toContainText('Banked', { timeout: 30_000 })
    expect(await stored(id)).toEqual({ status: 'banked', category: 'done' })
    await expect(
      page.getByRole('button', { name: 'Finish experiment' }),
    ).toHaveCount(0)
    await expectNoKeys(page)
  } finally {
    await dropWorkflow(ws, 'experiment')
  }
})

test('a lab that needs review has no way to finish an experiment by hand', async ({
  page,
}) => {
  const ws = await workspaceId()
  const path = await createProject(page, uniqueName('Sweep review'))

  await useWorkflow(ws, 'experiment', true, STEPS)

  try {
    const id = await createExperiment(page, path, uniqueName('Reviewed run'))

    await withAdminDb((db) =>
      db.query(`UPDATE api.records SET status = 'at_bench' WHERE id = $1`, [
        id,
      ]),
    )
    await open(page, `/experiments/${id}/notebook`)
    const trigger = page.locator('[data-workflow-status-trigger]').first()

    await expect(trigger).toContainText('At the bench')
    // Work goes to review, never straight to done.
    await expect(
      page.getByRole('button', { name: 'Finish experiment' }),
    ).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: /Submit for review/ }).first(),
    ).toBeVisible()

    // The menu never offers Banked, and the stored status does not change.
    await trigger.click()
    await expect(
      page.getByRole('menuitem', { name: /Banked/ }),
    ).toHaveAttribute('aria-disabled', 'true')
    await page.keyboard.press('Escape')
    expect(await stored(id)).toEqual({ status: 'at_bench', category: 'active' })
  } finally {
    await dropWorkflow(ws, 'experiment')
  }
})

test('a report reads in the lab’s own words and no built-in buttons', async ({
  page,
}) => {
  const ws = await workspaceId()

  const report = await withAdminDb(async (db) => {
    const { rows } = await db.query<{ id: string; status: string }>(
      `SELECT id, status FROM api.records WHERE identifier = 'RPT-2026-0004'`,
    )

    return rows[0]
  })

  await useWorkflow(ws, 'report', false, [
    ['sketching', 'Sketching', 'not_started', true, null],
    ['writing', 'Writing up', 'active', false, null],
    ['issued', 'Issued', 'done', false, null],
  ])

  try {
    await withAdminDb((db) =>
      db.query(`UPDATE api.records SET status = 'writing' WHERE id = $1`, [
        report.id,
      ]),
    )
    await open(page, `/reports/${report.id}`)
    await expect(page.getByText('Writing up').first()).toBeVisible({
      timeout: 30_000,
    })
    await expect(
      page.getByRole('button', { name: /Send for review/ }),
    ).toHaveCount(0)
    expect(await stored(report.id)).toEqual({
      status: 'writing',
      category: 'active',
    })

    // The list shows the lab's word too.
    await open(page, '/reports')
    await expect(page.getByText('Writing up').first()).toBeVisible({
      timeout: 30_000,
    })
  } finally {
    await dropWorkflow(ws, 'report')
    await withAdminDb((db) =>
      db.query(`UPDATE api.records SET status = $2 WHERE id = $1`, [
        report.id,
        report.status,
      ]),
    )
  }
})

test('a record finished in the lab’s own words can be shared with a client, one still at the bench cannot', async ({
  page,
}) => {
  const ws = await workspaceId()
  const path = await createProject(page, uniqueName('Sweep client'))
  const projectId = path.split('/').pop() ?? ''

  await useWorkflow(ws, 'experiment', false, STEPS)

  try {
    const banked = await createExperiment(page, path, uniqueName('Banked run'))
    const open2 = await createExperiment(page, path, uniqueName('Bench run'))

    await withAdminDb(async (db) => {
      await db.query(`UPDATE api.records SET status = 'banked' WHERE id = $1`, [
        banked,
      ])
      await db.query(
        `UPDATE api.records SET status = 'at_bench' WHERE id = $1`,
        [open2],
      )
    })
    expect(await stored(banked)).toEqual({
      status: 'banked',
      category: 'done',
    })

    await open(page, '/settings/workspace/clients')
    const client = uniqueName('Sweep client org')

    await page.getByRole('button', { name: 'New client' }).click()
    await page.getByPlaceholder('e.g. Acme Biologics').fill(client)
    await page.getByRole('button', { name: 'Add client' }).click()
    await expect(
      page.getByRole('combobox', { name: 'Client' }).locator('option:checked'),
    ).toContainText(client)
    await withAdminDb((db) =>
      db.query(
        `UPDATE api.projects SET client_id = (SELECT id FROM api.clients WHERE name = $2) WHERE id = $1`,
        [projectId, client],
      ),
    )
    await page.reload()

    const clientOption = page
      .getByRole('combobox', { name: 'Client' })
      .locator('option', { hasText: client })

    await page
      .getByRole('combobox', { name: 'Client' })
      .selectOption(await clientOption.getAttribute('value'))

    // The picker offers the banked record and not the one still at the bench.
    await page.getByRole('button', { name: 'Share an approved record' }).click()
    const list = page.getByRole('dialog').last()

    await expect(list.locator(`[data-option-id="${banked}"]`)).toBeVisible({
      timeout: 30_000,
    })
    await expect(list.locator(`[data-option-id="${open2}"]`)).toHaveCount(0)
    await list.locator(`[data-option-id="${banked}"]`).click()
    await page.getByRole('button', { name: 'Share', exact: true }).click()

    // The database accepted it, and the shared row does not warn that it is not approved.
    await expect
      .poll(
        () =>
          withAdminDb(async (db) => {
            const { rows } = await db.query(
              `SELECT 1 FROM api.client_portal_shares WHERE record_id = $1`,
              [banked],
            )

            return rows.length
          }),
        { timeout: 30_000 },
      )
      .toBe(1)
    await expect(page.getByText('Not approved now')).toHaveCount(0)
  } finally {
    await dropWorkflow(ws, 'experiment')
  }
})
