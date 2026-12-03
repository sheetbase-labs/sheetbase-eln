/**
 * The board view of Requests. A request is asked through its form, then a
 * handler moves it across the board: accepting, completing and declining are
 * the decision on the request (`decide_request`), so each step asserts what is
 * stored: the status, who decided and the note the asker is given. A request
 * cannot go back to Requested, and a settled request has no way to be moved.
 */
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

// Wide enough for every column, so a drag never has to scroll the board.
test.use({ viewport: { width: 1800, height: 1000 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

async function ask(page: Page, title: string): Promise<string> {
  await open(page, '/requests?tab=all')
  // The New button makes the request in place once the page has hydrated; a
  // click before that does nothing.
  await waitForHydration(page)
  await page.getByRole('button', { name: 'New request' }).first().click()
  await page.getByRole('textbox', { name: /In a few words/ }).fill(title)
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

/** The stored request, read until it settles: a card shows its new column before the decision lands. */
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

/** Pick a card up with the mouse and let go over a column. */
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
}

async function showBoard(page: Page, title: string) {
  await open(page, '/requests?tab=all')
  await page.getByRole('tab', { name: /Board/ }).click()
  await expect(page.getByTestId('record-board')).toBeVisible({
    timeout: 30_000,
  })
  // The list searches by title, which keeps the seeded requests off the board.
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

  // The columns are the stages, grouped under what each one means.
  for (const group of ['Not started', 'Active', 'Done', 'Cancelled'])
    await expect(
      page.getByRole('region', { name: group, exact: true }),
    ).toBeVisible()
  await expect(cardIn(page, 'requested', id)).toBeVisible()

  // Accepting: not started to active, decided by the person who moved it.
  await drag(page, cardIn(page, 'requested', id), column(page, 'accepted'))
  await expect(cardIn(page, 'accepted', id)).toBeVisible({ timeout: 20_000 })
  await expectStored(id, {
    status: 'accepted',
    category: 'active',
    decided_by: DESIGN_USER,
  })

  // A request never goes back to Requested: the card stays and the column says so.
  await drag(page, cardIn(page, 'accepted', id), column(page, 'requested'))
  await expect(
    column(page, 'requested').getByTestId('board-guard'),
  ).toBeVisible()
  await expect(cardIn(page, 'accepted', id)).toBeVisible()
  await expectStored(id, { status: 'accepted' })

  // Declining asks for the note the asker is given.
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

  // A declined request is settled: it has no way to be moved.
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
