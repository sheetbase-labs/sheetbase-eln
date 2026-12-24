import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createExperiment,
  createProject,
  holdExperimentWorkflow,
  open,
  signIn,
  uniqueName,
  withAdminDb,
} from './helpers'

test.setTimeout(240_000)

holdExperimentWorkflow()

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

/** The Demo workspace the signed-in design user works in. */
async function workspaceId(): Promise<string> {
  return '00000000-0000-4000-8000-000000000300'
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
    const title = uniqueName('Sweep run')
    const id = await createExperiment(page, path, title)

    await expect
      .poll(() => stored(id), { timeout: 15_000 })
      .toEqual({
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

    await page.getByRole('button', { name: 'Start experiment' }).click()
    await expect(trigger).toContainText('At the bench', { timeout: 30_000 })
    await expect
      .poll(() => stored(id), { timeout: 15_000 })
      .toEqual({ status: 'at_bench', category: 'active' })

    await open(page, '/experiments?tab=inprogress')
    const row = page.getByRole('row', { name: new RegExp(title) })

    await expect(row).toBeVisible({ timeout: 30_000 })
    await expect(row).toContainText('At the bench')
    await expect(row).toContainText('Finish and submit')
    await expectNoKeys(page)

    await open(page, `/experiments/${id}/notebook`)
    await page.getByRole('button', { name: 'Finish experiment' }).click()
    await expect(
      page.locator('[data-workflow-status-trigger]').first(),
    ).toContainText('Banked', { timeout: 30_000 })
    await expect
      .poll(() => stored(id), { timeout: 15_000 })
      .toEqual({ status: 'banked', category: 'done' })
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

    await expect(
      page.getByRole('button', { name: 'Finish experiment' }),
    ).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: /Submit for review/ }).first(),
    ).toBeVisible()

    await trigger.click()
    await expect(
      page.getByRole('menuitem', { name: /Banked/ }),
    ).toHaveAttribute('aria-disabled', 'true')
    await page.keyboard.press('Escape')
    await expect
      .poll(() => stored(id), { timeout: 15_000 })
      .toEqual({ status: 'at_bench', category: 'active' })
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
    await expect
      .poll(() => stored(report.id), { timeout: 15_000 })
      .toEqual({
        status: 'writing',
        category: 'active',
      })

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
    await expect
      .poll(() => stored(banked), { timeout: 15_000 })
      .toEqual({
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

    await page.getByRole('button', { name: 'Share an approved record' }).click()
    const list = page.getByRole('dialog').last()

    await expect(list.locator(`[data-option-id="${banked}"]`)).toBeVisible({
      timeout: 30_000,
    })
    await expect(list.locator(`[data-option-id="${open2}"]`)).toHaveCount(0)
    await list.locator(`[data-option-id="${banked}"]`).click()
    await page.getByRole('button', { name: 'Share', exact: true }).click()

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
