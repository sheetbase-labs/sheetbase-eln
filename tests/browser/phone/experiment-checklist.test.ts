import { randomUUID } from 'node:crypto'

import type { Client } from 'pg'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  DESIGN_USER,
  createExperiment,
  createProject,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from '../journeys/helpers'
import { PHONE, findOverflow } from './phone'

test.use({ ...PHONE })

test.setTimeout(180_000)

const steps = (page: Page) => page.getByRole('list', { name: 'Steps' })

type NewBlock = { type: string; payload: object; part?: string }

// An experiment's steps are copies of a pinned protocol revision, so the
// steps are written into a revision first and each copy points at its own.
async function pinnedSteps(
  db: Client,
  blocks: NewBlock[],
): Promise<Map<NewBlock, object>> {
  const steps = blocks
    .filter((block) => block.type === 'procedure_step')
    .map((block) => ({ block, id: randomUUID() }))
  if (steps.length === 0) return new Map()

  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO api.revisions(record_id, structure_version, metadata_version, metadata_snapshot, block_snapshot, reason, created_by_user_id)
     SELECT id, structure_version, metadata_version, '{}', $1, 'manual', $2
       FROM api.records
      WHERE kind = 'protocol_template' AND deleted_at IS NULL
        AND workspace_id = '00000000-0000-4000-8000-000000000300'
      ORDER BY identifier LIMIT 1 RETURNING id`,
    [
      JSON.stringify(
        steps.map(({ block, id }) => ({
          id,
          type: block.type,
          payload: block.payload,
        })),
      ),
      DESIGN_USER,
    ],
  )

  return new Map(
    steps.map(({ block, id }) => [
      block,
      {
        sourceProtocolRevisionId: rows[0]?.id,
        sourceStepBlockId: id,
        completed: false,
        note: '',
        completedAt: null,
        completedByUserId: null,
      },
    ]),
  )
}

async function addBlocks(
  recordId: string,
  blocks: NewBlock[],
): Promise<string[]> {
  return withAdminDb(async (db) => {
    const ids: string[] = []
    const pinned = await pinnedSteps(db, blocks)

    for (const [index, block] of blocks.entries()) {
      const row = await db.query<{ id: string }>(
        `INSERT INTO api.blocks(record_id, type, payload, "order", created_by_user_id, part_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [
          recordId,
          block.type,
          JSON.stringify({ ...block.payload, ...pinned.get(block) }),
          100 + index,
          DESIGN_USER,
          block.part ?? null,
        ],
      )
      ids.push(row.rows[0]?.id ?? '')
    }

    return ids
  })
}

const step = (text: string, stepNumber: number, part?: string) => ({
  type: 'procedure_step',
  payload: { text, stepNumber },
  part,
})

const section = (title: string, line: string) => ({
  type: 'rich_text',
  payload: {
    doc: {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: title }],
        },
        { type: 'paragraph', content: [{ type: 'text', text: line }] },
      ],
    },
  },
})

async function startedExperiment(page: Page): Promise<string> {
  const project = await createProject(page, uniqueName('Checklist'))
  const id = await createExperiment(page, project, uniqueName('Checklist run'))
  await withAdminDb((db) =>
    db.query(`UPDATE api.records SET status = 'in_progress' WHERE id = $1`, [
      id,
    ]),
  )

  return id
}

async function stepsDone(recordId: string): Promise<boolean[]> {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ done: boolean }>(
      `SELECT coalesce((payload->>'completed')::boolean, false) AS done
         FROM api.blocks WHERE record_id = $1 AND type = 'procedure_step'
        ORDER BY "order"`,
      [recordId],
    )

    return rows.map((row) => row.done)
  })
}

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('a run is ticked, recorded and submitted from its checklist', async ({
  page,
}) => {
  const id = await startedExperiment(page)
  await addBlocks(id, [
    section('Checklist aim', 'Compare two spins.'),
    step('Thaw the vial', 1),
    step('Spin the cells', 2),
  ])
  await open(page, `/experiments/${id}/notebook`)
  await waitForHydration(page)

  await expect(steps(page)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('0 of 2 done')).toBeVisible()
  // Steps are left, so submitting is there but is not the blue button.
  const actions = page.getByTestId('checklist-actions')
  await expect(actions.locator('[data-variant="primary"]')).toHaveCount(0)
  expect(await findOverflow(page)).toEqual([])

  // The next step is open: record against it.
  await page.getByRole('button', { name: 'Result', exact: true }).click()
  await page.getByLabel('What was measured').fill('Viability')
  await page.getByLabel('Value').fill('92')
  await page.getByLabel('Unit').fill('%')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(
    steps(page).getByRole('listitem').filter({ hasText: 'Viability' }).first(),
  ).toContainText('92 %')

  await page.getByRole('button', { name: 'Mark step 1 done' }).click()
  await expect(page.getByText('1 of 2 done')).toBeVisible()
  // The tick moves on to the next step.
  await expect(
    page.getByRole('button', { name: 'Spin the cells' }),
  ).toHaveAttribute('aria-expanded', 'true')
  await expect.poll(() => stepsDone(id)).toEqual([true, false])

  // A wrong tick comes off the same way.
  await page.getByRole('button', { name: 'Open step 1 again' }).click()
  await expect.poll(() => stepsDone(id)).toEqual([false, false])

  await page.getByRole('button', { name: 'Mark step 1 done' }).click()
  await page.getByRole('button', { name: 'Mark step 2 done' }).click()
  await expect(page.getByText('2 of 2 done')).toBeVisible()
  await expect.poll(() => stepsDone(id)).toEqual([true, true])
  await expect(actions.locator('[data-variant="primary"]')).toHaveCount(1)

  await actions.getByRole('button', { name: 'Submit for review' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('the notebook text and the other pages are a tap away, and back', async ({
  page,
}) => {
  const id = await startedExperiment(page)
  const blocks = await addBlocks(id, [
    section('Checklist aim', 'Compare two spins.'),
    step('Thaw the vial', 1),
    section('Checklist finding', 'The slow spin kept more cells.'),
  ])
  await open(page, `/experiments/${id}/notebook`)
  await waitForHydration(page)

  await page.getByRole('link', { name: /^Checklist finding/ }).click()
  await expect(page.locator(`[id="block-${blocks[2]}"]`)).toBeInViewport()
  await expect(steps(page)).toBeHidden()

  await page.getByRole('button', { name: 'Steps' }).click()
  await expect(steps(page)).toBeVisible()

  // The phone's own back button goes from the text to the steps as well.
  await page.getByRole('link', { name: /^Checklist aim/ }).click()
  await expect(steps(page)).toBeHidden()
  await page.goBack()
  await expect(steps(page)).toBeVisible()

  // A link to one block, as an email sends, opens the text at that block.
  await page.goto('about:blank')
  await open(page, `/experiments/${id}/notebook#block-${blocks[2]}`)
  await waitForHydration(page)
  await expect(page.locator(`[id="block-${blocks[2]}"]`)).toBeInViewport({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: 'Steps' }).click()
  await expect(steps(page)).toBeVisible()

  const more = page.getByRole('navigation', { name: 'More' })
  await more.getByRole('link', { name: /^History/ }).click()
  await expect(page).toHaveURL(new RegExp(`/experiments/${id}/history`))
  await page.getByRole('link', { name: 'Notebook', exact: true }).click()
  await expect(steps(page)).toBeVisible()
})

test('a part shows its own steps and is finished from the list', async ({
  page,
}) => {
  const id = await startedExperiment(page)

  const parts = await withAdminDb(async (db) => {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO api.experiment_parts(workspace_id, record_id, position, title, day_offset)
       SELECT r.workspace_id, r.id, p.position, p.title, p.day
         FROM api.records r,
              (VALUES (1, 'Seed', 0), (2, 'Harvest', 0)) p(position, title, day)
        WHERE r.id = $1 ORDER BY p.position RETURNING id`,
      [id],
    )

    return rows.map((row) => row.id)
  })
  await withAdminDb((db) =>
    db.query(`UPDATE api.blocks SET part_id = $2 WHERE record_id = $1`, [
      id,
      parts[0],
    ]),
  )
  await addBlocks(id, [
    step('Thaw the vial', 1, parts[0]),
    step('Count the cells', 2, parts[0]),
    step('Spin the harvest', 3, parts[1]),
  ])
  await open(page, `/experiments/${id}/notebook`)
  await waitForHydration(page)

  await expect(steps(page)).toContainText('Thaw the vial', { timeout: 30_000 })
  await expect(steps(page)).not.toContainText('Spin the harvest')
  await page.getByRole('button', { name: 'Mark step 1 done' }).click()
  await page.getByRole('button', { name: 'Mark step 2 done' }).click()
  await expect(page.getByText('2 of 3 done')).toBeVisible()
  await expect.poll(() => stepsDone(id)).toEqual([true, true, false])

  await open(page, `/experiments/${id}/notebook/2`)
  await waitForHydration(page)
  await expect(steps(page)).toContainText('Spin the harvest', {
    timeout: 30_000,
  })
})

test('a locked experiment lists its sections and offers no change', async ({
  page,
}) => {
  await open(page, '/experiments/EXP-0138/notebook')
  await waitForHydration(page)
  await expect(page.getByRole('link', { name: /^Objective/ })).toBeVisible({
    timeout: 30_000,
  })
  await expect(page.getByRole('button', { name: /^Submit/ })).toHaveCount(0)
  expect(await findOverflow(page)).toEqual([])
})
