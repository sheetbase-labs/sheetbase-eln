import { expect, test } from 'playwright/test'
import type { Locator, Page } from 'playwright/test'

import {
  DESIGN_USER,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

test.setTimeout(180_000)

test.use({ viewport: { width: 1800, height: 1000 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

async function ask(page: Page, title: string, note = ''): Promise<string> {
  await open(page, '/requests?tab=all')

  await waitForHydration(page)
  const what = page.getByRole('textbox', { name: /In a few words/ })

  // The first click can land before the button's handler is attached, and
  // then nothing opens: click again until the form is there.
  await expect(async () => {
    if (!(await what.isVisible()))
      await page
        .getByRole('button', { name: 'New request' })
        .first()
        .click({ timeout: 2000 })
    await expect(what).toBeVisible({ timeout: 3000 })
  }).toPass({ timeout: 30_000 })
  await what.fill(title)

  if (note)
    await page
      .getByRole('textbox', { name: /Anything else the team should know/ })
      .fill(note)
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByText(/^Request .+ sent$/)).toBeVisible({
    timeout: 30_000,
  })

  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ id: string }>(
      `SELECT id FROM api.records WHERE title = $1`,
      [title],
    )

    return rows[0].id
  })
}

async function stored(id: string) {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{
      status: string
      category: string
      decided_by: string | null
      decision_note: string | null
    }>(
      `SELECT r.status,
              internal.record_status_category(r.workspace_id, r.kind, r.status) AS category,
              d.decided_by, d.decision_note
         FROM api.records r
         LEFT JOIN api.request_details d ON d.record_id = r.id
        WHERE r.id = $1`,
      [id],
    )

    return rows[0]
  })
}

async function expectStored(
  id: string,
  expected: Partial<Awaited<ReturnType<typeof stored>>>,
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
  await open(page, '/requests?tab=all')
  await page.getByRole('tab', { name: /Board/ }).click()
  await expect(page.getByTestId('record-board')).toBeVisible({
    timeout: 30_000,
  })

  await page.getByRole('searchbox').fill(title)
  await expect(page.getByTestId('board-card')).toHaveCount(1, {
    timeout: 30_000,
  })
}

test('a handler moves a request across the board: accept, a refused move back, then decline with a note', async ({
  page,
}) => {
  const title = uniqueName('Board request')
  const id = await ask(page, title)

  await expectStored(id, { status: 'requested', category: 'not_started' })

  await showBoard(page, title)

  for (const group of ['Not started', 'Active', 'Done', 'Cancelled'])
    await expect(
      page.getByRole('region', { name: group, exact: true }),
    ).toBeVisible()
  await expect(cardIn(page, 'requested', id)).toBeVisible()

  await drag(page, cardIn(page, 'requested', id), column(page, 'accepted'))
  await expect(cardIn(page, 'accepted', id)).toBeVisible({ timeout: 20_000 })
  await expectStored(id, {
    status: 'accepted',
    category: 'active',
    decided_by: DESIGN_USER,
  })

  await drag(page, cardIn(page, 'accepted', id), column(page, 'requested'))
  await expect(
    column(page, 'requested').getByTestId('board-guard'),
  ).toBeVisible()
  await expect(cardIn(page, 'accepted', id)).toBeVisible()
  await expectStored(id, { status: 'accepted' })

  await drag(page, cardIn(page, 'accepted', id), column(page, 'declined'))

  const dialog = page.getByRole('dialog')

  await expect(dialog.getByLabel('Reason')).toBeVisible()
  await expectStored(id, { status: 'accepted' })
  await dialog.getByLabel('Reason').fill('Out of capacity this week')
  await dialog.getByRole('button', { name: /Move to Declined/ }).click()
  await expect(cardIn(page, 'declined', id)).toBeVisible({ timeout: 20_000 })
  await expectStored(id, {
    status: 'declined',
    category: 'cancelled',
    decided_by: DESIGN_USER,
    decision_note: 'Out of capacity this week',
  })

  await cardIn(page, 'declined', id).hover()
  await expect(
    cardIn(page, 'declined', id).getByRole('button', { name: /^Move / }),
  ).toHaveCount(0)
})

test('the Move to menu completes a request without a drag', async ({
  page,
}) => {
  const title = uniqueName('Board menu request')
  const id = await ask(page, title)

  await showBoard(page, title)
  await cardIn(page, 'requested', id).hover()
  await cardIn(page, 'requested', id)
    .getByRole('button', { name: /^Move / })
    .click()
  await page.getByRole('menuitem', { name: /^Completed/ }).click()

  await expect(cardIn(page, 'completed', id)).toBeVisible({ timeout: 20_000 })
  await expectStored(id, {
    status: 'completed',
    category: 'done',
    decided_by: DESIGN_USER,
  })
})

test('the request page shows the ask and takes the reply: accept, then complete with the answer', async ({
  page,
}) => {
  const title = uniqueName('Answered request')
  const id = await ask(page, title, 'Kept on ice, from SMP-2231')

  await open(page, `/records/${id}/notebook`)
  await waitForHydration(page)
  await expect(page.getByText('Kept on ice, from')).toBeVisible({
    timeout: 30_000,
  })
  await expect(
    page.getByRole('link', { name: 'SMP-2231' }).first(),
  ).toBeVisible()

  // The reply moves a request, so its status is not also a menu.
  await expect(page.locator('[data-workflow-status-trigger]')).toHaveCount(0)

  const note = page.getByRole('textbox', { name: /^Note for/ })
  const answer = page.getByTestId('request-answer')

  await note.fill('On the plate reader on Tuesday')
  await page.getByRole('button', { name: 'Accept', exact: true }).click()
  await expect(answer).toContainText('On the plate reader on Tuesday')
  await expect(answer).toContainText(/Accepted by .+ on /)
  await expect(note).toHaveValue('')
  await expectStored(id, {
    status: 'accepted',
    category: 'active',
    decided_by: DESIGN_USER,
    decision_note: 'On the plate reader on Tuesday',
  })

  await note.fill('Result 4.2 ng/dose')
  await page.getByRole('button', { name: 'Mark completed' }).click()
  await expect(answer).toContainText('Result 4.2 ng/dose')
  await expect(note).toHaveCount(0)
  await expectStored(id, {
    status: 'completed',
    category: 'done',
    decision_note: 'Result 4.2 ng/dose',
  })

  await page.reload()
  await expect(answer).toContainText('Result 4.2 ng/dose', { timeout: 30_000 })
  await expect(answer).toContainText(/Completed by .+ on /)
})
