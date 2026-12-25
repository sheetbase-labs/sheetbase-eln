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

// Experiment page saves on the shared instant path (src/lib/instant): starting,
// putting on hold, archiving and moving show at once and the server confirms
// behind them; a refusal is taken back with the reason shown.

test.setTimeout(150_000)

test.use({ viewport: { width: 1400, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

// A held request still running when a test ends would be blamed on the next
// test in the worker.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

const STATUS = '[data-workflow-status-trigger]'

async function newDraft(page: Page, label: string): Promise<string> {
  const project = await createProject(page, uniqueName(`${label} project`))
  const id = await createExperiment(page, project, uniqueName(label))
  await open(page, `/experiments/${id}/notebook`)
  await expect(page.locator(STATUS).first()).toBeVisible()

  return id
}

async function slow(page: Page, pattern: RegExp, ms: number): Promise<void> {
  await page.route(pattern, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    await route.fulfill({ response: await route.fetch() })
  })
}

async function startNow(page: Page) {
  await page.getByRole('button', { name: 'Start experiment' }).first().click()
  const dialog = page.getByRole('dialog')

  if (await dialog.count())
    await dialog.getByRole('button', { name: /^start/i }).click()
}

test('INSTANT-EXP01 starting, putting on hold and resuming show at once', async ({
  page,
}) => {
  await newDraft(page, 'Instant start')
  const status = page.locator(STATUS).first()
  await expect(status).toContainText(/draft|not started/i)

  await slow(page, /\/rpc\/start_experiment/, 2500)
  const started = page.waitForResponse(/\/rpc\/start_experiment/)
  await startNow(page)

  // Shown well before the server answers (it takes 2.5 s here).
  await expect(status).toContainText('In progress', { timeout: 1000 })
  expect((await started).ok()).toBe(true)
  await expect(status).toContainText('In progress')

  await slow(page, /\/rpc\/set_experiment_status/, 2500)
  const held = page.waitForResponse(/\/rpc\/set_experiment_status/)
  await page.getByRole('button', { name: 'More experiment actions' }).click()
  await page.getByRole('menuitem', { name: 'Put on hold' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('Waiting on reagent')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Put on hold' })
    .click()
  await expect(status).toContainText('On hold', { timeout: 1000 })
  expect((await held).ok()).toBe(true)
  await expect(status).toContainText('On hold')
})

test('INSTANT-EXP02 a refused hold is taken back, says why and keeps the typing', async ({
  page,
}) => {
  await newDraft(page, 'Instant refused')
  const status = page.locator(STATUS).first()
  await startNow(page)
  await expect(status).toContainText('In progress')

  await page.route(/\/rpc\/set_experiment_status/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({
        error: {
          category: 'permission_denied',
          message: 'You can’t put this experiment on hold.',
        },
      }),
    })
  })

  await page.getByRole('button', { name: 'More experiment actions' }).click()
  await page.getByRole('menuitem', { name: 'Put on hold' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('A reason I typed')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Put on hold' })
    .click()

  await expect(status).toContainText('On hold', { timeout: 1000 })
  await expect(
    page.getByText('You can’t put this experiment on hold.'),
  ).toBeVisible()
  await expect(status).toContainText('In progress')
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveValue(
    'A reason I typed',
  )
})

test('INSTANT-EXP03 archiving shows at once and Undo brings it back', async ({
  page,
}) => {
  const id = await newDraft(page, 'Instant archive')
  await slow(page, /\/rpc\/(archive|restore)_record/, 2000)

  const archived = page.waitForResponse(/\/rpc\/archive_record/)
  await page.getByRole('button', { name: 'More experiment actions' }).click()
  await page.getByRole('menuitem', { name: 'Archive' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Archive' })
    .click()

  // The header loses its edit actions at once, before the server answers.
  await expect(
    page.getByRole('button', { name: 'Start experiment' }),
  ).toHaveCount(0, { timeout: 1000 })
  expect((await archived).ok()).toBe(true)

  const restored = page.waitForResponse(/\/rpc\/restore_record/)
  await page
    .locator('[data-sonner-toast]')
    .getByRole('button', { name: 'Undo' })
    .click()
  await expect(
    page.getByRole('button', { name: 'Start experiment' }).first(),
  ).toBeVisible({ timeout: 1000 })
  expect((await restored).ok()).toBe(true)

  await open(page, `/experiments/${id}/notebook`)
  await expect(
    page.getByRole('button', { name: 'Start experiment' }).first(),
  ).toBeVisible()
})

test('INSTANT-EXP04 marking a step done moves on at once, and a refusal puts it back', async ({
  page,
}) => {
  // By id, not by finding the row: the list pages, and other journeys add
  // experiments to it.
  const id = await withAdminDb(async (db) => {
    const found = await db.query<{ id: string }>(
      `select id from api.records where identifier = 'EXP-0142' and kind = 'experiment'`,
    )

    return found.rows[0]?.id ?? ''
  })

  await open(page, `/experiments/${id}/notebook`)
  const card = page.getByTestId('current-step-card')
  await expect(card).toBeVisible()

  const before = await withAdminDb((db) =>
    db.query<{ id: string; payload: unknown }>(
      `select id, payload from api.blocks where record_id = $1`,
      [id],
    ),
  )

  try {
    const position = (await card.textContent()) ?? ''

    // Refused: the step shows done, then goes back and says why.
    await page.route(/\/rpc\/set_step_done/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { category: 'permission_denied', message: 'Not allowed' },
        }),
      })
    })
    await card.getByRole('button', { name: 'Mark done' }).click()
    await expect
      .poll(async () => (await card.textContent()) ?? '', { timeout: 1000 })
      .not.toBe(position)
    await expect(
      page.getByText('You can’t change this notebook.'),
    ).toBeVisible()
    await expect
      .poll(async () => (await card.textContent()) ?? '')
      .toBe(position)
    await page.unroute(/\/rpc\/set_step_done/)

    // Accepted: it moves on at once and stays.
    await page.route(/\/rpc\/set_step_done/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2000))
      await route.fulfill({ response: await route.fetch() })
    })
    const saved = page.waitForResponse(/\/rpc\/set_step_done/)
    await card.getByRole('button', { name: 'Mark done' }).click()
    await expect
      .poll(async () => (await card.textContent()) ?? '', { timeout: 1000 })
      .not.toBe(position)
    expect((await saved).ok()).toBe(true)
    await expect
      .poll(async () => (await card.textContent()) ?? '')
      .not.toBe(position)

    // The toast names the step that was ticked, not the one the card moved on to.
    const ticked = /Step (\d+) of/.exec(position)?.[1]
    expect(ticked).toBeTruthy()
    await expect(
      page.locator('[data-sonner-toast]', { hasText: `Step ${ticked} done` }),
    ).toBeVisible()
  } finally {
    await withAdminDb(async (db) => {
      for (const row of before.rows)
        await db.query(`update api.blocks set payload = $2 where id = $1`, [
          row.id,
          JSON.stringify(row.payload),
        ])
    })
  }
})

test('INSTANT-EXP05 Submit straight after Start opens the reviewer dialog, with a slow start', async ({
  page,
}) => {
  await newDraft(page, 'Start then submit slow')
  await slow(page, /\/rpc\/start_experiment/, 2500)
  await startNow(page)
  await expect(
    page.getByRole('button', { name: 'Start experiment' }),
  ).toHaveCount(0, { timeout: 1000 })

  await page
    .getByRole('button', { name: 'Submit for review', exact: true })
    .first()
    .click()
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 15_000 })
})

test('INSTANT-EXP06 Submit right after Start still works when the notebook has not caught up', async ({
  page,
}) => {
  await newDraft(page, 'Start then submit stale')
  let slowReads = false
  await page.route(/\/records\?/, async (route) => {
    if (slowReads) await new Promise((resolve) => setTimeout(resolve, 4000))
    await route.fulfill({ response: await route.fetch() })
  })
  const started = page.waitForResponse(/\/rpc\/start_experiment/)
  await startNow(page)
  await started
  slowReads = true

  await page
    .getByRole('button', { name: 'Submit for review', exact: true })
    .first()
    .click()
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 15_000 })
})

test('INSTANT-EXP07 archiving a started experiment takes Submit away at once', async ({
  page,
}) => {
  await newDraft(page, 'Instant archive started')
  await startNow(page)
  const submit = page.getByRole('button', { name: 'Submit for review' })
  await expect(submit.first()).toBeVisible()
  await slow(page, /\/rpc\/archive_record/, 2500)

  await page.getByRole('button', { name: 'More experiment actions' }).click()
  await page.getByRole('menuitem', { name: 'Archive' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Archive' })
    .click()

  // The notebook under the header follows the guess, not only the header.
  await expect(submit).toHaveCount(0, { timeout: 1000 })
})

test('INSTANT-EXP08 an experiment in an archived project offers no changes', async ({
  page,
}) => {
  const id = await newDraft(page, 'Archived project')
  await startNow(page)
  await expect(
    page.getByRole('button', { name: 'Submit for review' }).first(),
  ).toBeVisible()

  await withAdminDb((db) =>
    db.query(
      `update api.projects set archived_at = now()
        where id = (select project_id from api.records where id = $1)`,
      [id],
    ),
  )
  await open(page, `/experiments/${id}/notebook`)
  await expect(
    page.getByRole('button', { name: 'Request edit access' }),
  ).toBeVisible()

  await expect(
    page.getByRole('button', { name: 'Submit for review' }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Start experiment' }),
  ).toHaveCount(0)
})

test('INSTANT-EXP09 a step the server refuses says why, in plain words', async ({
  page,
}) => {
  const id = await withAdminDb(async (db) => {
    const found = await db.query<{ id: string }>(
      `select id from api.records where identifier = 'EXP-0142' and kind = 'experiment'`,
    )

    return found.rows[0]?.id ?? ''
  })

  await open(page, `/experiments/${id}/notebook`)
  const card = page.getByTestId('current-step-card')
  await expect(card).toBeVisible()

  // The words the server really sends when the project was archived after the
  // page loaded (checked against the database: "project is archived").
  await page.route(/\/rpc\/set_step_done/, async (route) => {
    await route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({
        error: { category: 'validation_error', message: 'project is archived' },
      }),
    })
  })
  await card.getByRole('button', { name: 'Mark done' }).click()
  await expect(page.locator('[data-sonner-toast]').first()).toContainText(
    'This project is archived, so nothing in it can be changed.',
  )
})
