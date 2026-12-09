import { expect, test } from 'playwright/test'
import type { Locator, Page } from 'playwright/test'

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

test.use({ viewport: { width: 2200, height: 1000 } })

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
      `SELECT workspace_id FROM api.records WHERE kind = 'experiment' LIMIT 1`,
    )

    return rows[0].workspace_id
  })
}

async function useKanban(ws: string, needsReview: boolean): Promise<void> {
  await withAdminDb(async (db) => {
    await db.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1 AND kind = 'experiment'`,
      [ws],
    )

    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO api.record_workflows(workspace_id, kind, needs_review, reason_when_backwards)
       VALUES ($1, 'experiment', $2, true) RETURNING id`,
      [ws, needsReview],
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

async function setStatus(id: string, status: string): Promise<void> {
  await withAdminDb((db) =>
    db.query(`UPDATE api.records SET status = $2 WHERE id = $1`, [id, status]),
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

async function expectStored(
  id: string,
  expected: { status: string; category?: string },
): Promise<void> {
  await expect
    .poll(() => stored(id), { timeout: 20_000 })
    .toMatchObject(expected)
}

const column = (page: Page, key: string) =>
  page.locator(`[data-testid="record-board"] section[data-status="${key}"]`)

const cardIn = (page: Page, key: string, id: string) =>
  column(page, key).locator(
    `[data-testid="board-card"][data-record-id="${id}"]`,
  )

async function drag(page: Page, card: Locator, target: Locator) {
  await card.scrollIntoViewIfNeeded()
  const from = await card.boundingBox()
  const to = await target.boundingBox()

  if (!from || !to) throw new Error('The card or the column is not on screen.')

  await page.mouse.move(from.x + from.width / 2, from.y + from.height - 8)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height, {
    steps: 4,
  })
  await page.mouse.move(to.x + to.width / 2, to.y + 60, { steps: 20 })
  await page.mouse.up()
  await page.waitForTimeout(100)
}

async function showBoard(page: Page, title: string) {
  await open(page, '/experiments')
  await page.getByRole('tab', { name: /Board/ }).click()
  await expect(page.getByTestId('record-board')).toBeVisible({
    timeout: 30_000,
  })

  await page.getByRole('searchbox').fill(title)
  await expect(page.getByTestId('board-card')).toHaveCount(1, {
    timeout: 30_000,
  })
}

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('a card dragged across the lab’s columns moves the record, and a drag that skips the review is blocked', async ({
  page,
}) => {
  const ws = await workspaceId()
  const path = await createProject(page, uniqueName('Board moves'))
  const title = uniqueName('Board run')
  const id = await createExperiment(page, path, title)

  await useKanban(ws, true)

  try {
    await setStatus(id, 'backlog')
    await showBoard(page, title)

    for (const group of [
      'Not started',
      'Active',
      'In review',
      'Done',
      'Cancelled',
    ])
      await expect(
        page.getByRole('region', { name: group, exact: true }),
      ).toBeVisible()
    await expect(cardIn(page, 'backlog', id)).toBeVisible()
    await expectStored(id, {
      status: 'backlog',
      category: 'not_started',
    })

    await drag(page, cardIn(page, 'backlog', id), column(page, 'doing'))
    await expect(cardIn(page, 'doing', id)).toBeVisible({ timeout: 20_000 })
    await expectStored(id, {
      status: 'doing',
      category: 'active',
    })

    await drag(page, cardIn(page, 'doing', id), column(page, 'blocked'))
    await expect(cardIn(page, 'blocked', id)).toBeVisible({ timeout: 20_000 })
    await expectStored(id, {
      status: 'blocked',
      category: 'active',
    })

    await drag(page, cardIn(page, 'blocked', id), column(page, 'shipped'))
    const guard = column(page, 'shipped').getByTestId('board-guard')

    await expect(guard).toContainText('Approval comes from a review')
    await expect(cardIn(page, 'blocked', id)).toBeVisible()
    await expectStored(id, {
      status: 'blocked',
      category: 'active',
    })

    await drag(page, cardIn(page, 'blocked', id), column(page, 'checking'))
    await expect(
      column(page, 'checking').getByTestId('board-guard'),
    ).toContainText('A review sets this status')
    await expectStored(id, { status: 'blocked' })

    await column(page, 'checking')
      .getByRole('button', { name: 'Send for review' })
      .click()

    await expect(page).toHaveURL(new RegExp(`/experiments/${id}/notebook`), {
      timeout: 30_000,
    })
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 30_000 })

    await expectStored(id, { status: 'blocked' })

    await setStatus(id, 'shipped')
    await showBoard(page, title)
    await expect(cardIn(page, 'shipped', id)).toBeVisible()

    await drag(page, cardIn(page, 'shipped', id), column(page, 'doing'))
    const dialog = page.getByRole('dialog')

    await expect(dialog.getByText('Why is it moving to Doing?')).toBeVisible()
    await expectStored(id, { status: 'shipped' })
    await dialog.getByLabel('Reason').fill('Found a mistake in the table')
    await dialog.getByRole('button', { name: /Move to Doing/ }).click()
    await expect(cardIn(page, 'doing', id)).toBeVisible({ timeout: 20_000 })
    await expectStored(id, {
      status: 'doing',
      category: 'active',
    })

    await cardIn(page, 'doing', id).hover()
    await cardIn(page, 'doing', id)
      .getByRole('button', { name: /^Move EXP-/ })
      .click()
    await page.getByRole('menuitem', { name: /^Dropped/ }).click()
    await expect(cardIn(page, 'dropped', id)).toBeVisible({ timeout: 20_000 })
    await expectStored(id, {
      status: 'dropped',
      category: 'cancelled',
    })

    const sent = await withAdminDb(async (db) => {
      const { rows } = await db.query<{ payload: Record<string, string> }>(
        `SELECT payload FROM api.change_events
          WHERE entity_uuid = $1 AND payload->>'effect' = 'status_changed' ORDER BY sequence`,
        [id],
      )

      return rows.map((r) => r.payload)
    })

    expect(sent.map((p) => p.status)).toEqual([
      'doing',
      'blocked',
      'doing',
      'dropped',
    ])
    expect(sent[2]).toMatchObject({
      reason: 'Found a mistake in the table',
      fromCategory: 'done',
    })
  } finally {
    await dropKanban(ws)
  }
})

test('a built-in experiment is started from the board and cannot be dragged to a status only a review sets', async ({
  page,
}) => {
  const path = await createProject(page, uniqueName('Board built-in'))
  const title = uniqueName('Plain board run')
  const id = await createExperiment(page, path, title)

  await showBoard(page, title)
  await expect(cardIn(page, 'draft', id)).toBeVisible()

  await drag(page, cardIn(page, 'draft', id), column(page, 'in_progress'))
  await expect(cardIn(page, 'in_progress', id)).toBeVisible({ timeout: 30_000 })
  await expectStored(id, {
    status: 'in_progress',
    category: 'active',
  })

  await drag(page, cardIn(page, 'in_progress', id), column(page, 'approved'))
  await expect(
    column(page, 'approved').getByTestId('board-guard'),
  ).toContainText('Approval comes from a review')
  await expectStored(id, { status: 'in_progress' })

  await drag(page, cardIn(page, 'in_progress', id), column(page, 'on_hold'))
  await page.getByRole('dialog').getByLabel('Reason').fill('Reagent late')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Move to On hold/ })
    .click()
  await expect(cardIn(page, 'on_hold', id)).toBeVisible({ timeout: 20_000 })
  await expectStored(id, {
    status: 'on_hold',
    category: 'active',
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the board scrolls inside the page and a card moves from its menu', async ({
    page,
  }) => {
    const ws = await workspaceId()
    const path = await createProject(page, uniqueName('Board phone'))
    const title = uniqueName('Phone board run')
    const id = await createExperiment(page, path, title)

    await useKanban(ws, false)

    try {
      await setStatus(id, 'backlog')
      // The page may still hold the built-in statuses it read a moment ago, so
      // load the board again until it shows this lab's columns.
      await expect(async () => {
        await open(page, '/experiments')
        await page.getByRole('tab', { name: /Board/ }).click()
        await page.getByRole('searchbox').fill(title)
        await expect(page.getByTestId('board-card')).toHaveCount(1, {
          timeout: 15_000,
        })
        await expect(column(page, 'shipped')).toBeAttached({ timeout: 2_000 })
      }).toPass({ timeout: 120_000 })
      await expect(cardIn(page, 'backlog', id)).toBeVisible()

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      )

      expect(overflow).toBeLessThanOrEqual(0)

      await cardIn(page, 'backlog', id)
        .getByRole('button', { name: /^Move EXP-/ })
        .click()
      await page.getByRole('menuitem', { name: /^Shipped/ }).click()
      await expect(cardIn(page, 'shipped', id)).toBeVisible({ timeout: 20_000 })
      await expectStored(id, {
        status: 'shipped',
        category: 'done',
      })
    } finally {
      await dropKanban(ws)
    }
  })
})
