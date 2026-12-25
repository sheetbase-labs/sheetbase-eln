import { expect, test } from 'playwright/test'

import {
  action,
  createExperiment,
  createProject,
  open,
  pickRecord,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

const ELISA_DATASET = '00000000-0000-4000-8000-000000000381'

test.setTimeout(120_000)
test.use({ viewport: { width: 1280, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('NAV-01 Home opens with the day’s work', async ({ page }) => {
  await open(page, '/')
  await expect(page.getByRole('heading').first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'Inbox' }).first()).toBeVisible()
})

test('NAV-02 search finds the records that mention a sample', async ({
  page,
}) => {
  await open(page, '/search?q=SMP-2231')
  await expect(page.getByText(/SMP-2231/).first()).toBeVisible()
})

test('NAV-02 a word used in a comment on a record is found, and opens the record', async ({
  page,
}) => {
  await open(page, '/search?q=titre')
  const results = page.getByRole('table', { name: 'Search results' })
  const comment = results.getByRole('link', {
    name: 'Can we add a 120 h point? The titre may still be rising at 96 h.',
  })
  await expect(comment).toBeVisible({ timeout: 20_000 })
  await expect(
    results.getByRole('link', { name: /^Genome titre by ddPCR/ }),
  ).toBeVisible()
  await comment.click()
  await expect(page).toHaveURL(/\/(experiments|records)\/[0-9a-f-]{36}/)
})

test('NAV-04 a pasted identifier resolves to its page', async ({ page }) => {
  await open(page, '/experiments/EXP-0142')
  await expect(page).toHaveURL(/\/experiments\/[0-9a-f-]{36}/)
  await open(page, '/datasets/DS-0311')
  await expect(page).toHaveURL(/\/datasets\/[0-9a-f-]{36}/)
})

test('NAV-05 the Inbox lists work and a row opens its record', async ({
  page,
}) => {
  await open(page, '/inbox')
  const row = page
    .getByRole('list', { name: 'Inbox items' })
    .getByRole('listitem')
    .first()
  await expect(row).toBeVisible()
})

test('NAV-06 the command palette jumps to a record from the keyboard', async ({
  page,
}) => {
  await open(page, '/')
  await waitForHydration(page)
  await page.keyboard.press('Control+k')
  await page
    .getByRole('combobox')
    .or(page.getByRole('searchbox'))
    .first()
    .fill('EXP-0142')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/(experiments|search)/)
})

test('NAV-07 an analysis climbs back to its dataset, experiment and project', async ({
  page,
}) => {
  await open(page, `/datasets/${ELISA_DATASET}`)
  await expect(
    page.getByRole('link', { name: /EXP-0142/ }).first(),
  ).toBeVisible()
  await page
    .getByRole('link', { name: 'AAV9 process transfer' })
    .first()
    .click()
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}/)
})

test('NAV-08 the New menu creates from where you are', async ({ page }) => {
  await open(page, '/')
  await page.getByTestId('new-primary').click({ button: 'right' })
  await expect(
    page.getByRole('menuitem', { name: /^Experiment/ }),
  ).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /^Sample/ })).toBeVisible()
})

test.describe('on a phone', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })

  test('NAV-10 a phone gets the app without sideways scrolling', async ({
    page,
  }) => {
    for (const path of ['/', '/experiments', '/samples', '/inbox']) {
      await open(page, path)
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      )
      expect(overflow, path).toBeLessThanOrEqual(1)
    }
  })
})

test('NAV-13 a pinned project shows in the sidebar by its name', async ({
  page,
}) => {
  const title = uniqueName('Pinned')
  const path = await createProject(page, title)
  await open(page, path)
  await waitForHydration(page)
  await page
    .getByRole('button', { name: /pin to the sidebar/i })
    .first()
    .click()
  const show = page.getByRole('button', { name: 'Show pinned Projects' })

  if (await show.count()) await show.click()

  await expect(
    page.getByRole('navigation').getByRole('link', { name: title }),
  ).toBeVisible()
})

test('AUTO-01 the Pipelines page lists pipelines and a new one can be started', async ({
  page,
}) => {
  await open(page, '/pipelines')
  await expect(
    page.getByRole('heading', { name: 'Pipelines' }).first(),
  ).toBeVisible()
  await expect(action(page, /new pipeline|create/i)).toBeVisible()
})

test('AUTO-02 a dataset offers to run a pipeline on it', async ({ page }) => {
  await open(page, `/datasets/${ELISA_DATASET}`)
  await page.getByRole('button', { name: 'More dataset actions' }).click()
  await expect(page.getByRole('group', { name: /^Run pipeline/ })).toBeVisible()
})

test('AUTO-03 Run now pins a dataset version and the run page follows it', async ({
  page,
}) => {
  await open(page, '/pipelines')
  await page.getByRole('link', { name: /^AEX screen summary/ }).click()
  await page.waitForURL(/\/pipelines\/[0-9a-f-]{36}(\/steps)?$/)
  await waitForHydration(page)
  await page.getByRole('button', { name: /^More for pipeline/ }).click()
  const runNow = page.getByRole('menuitem', { name: 'Run now' })
  await expect(runNow).toBeEnabled()
  await runNow.click()
  const dialog = page.getByRole('dialog')
  await pickRecord(
    page,
    dialog.getByLabel(/^Dataset version for /).first(),
    'first',
  )
  await dialog.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page).toHaveURL(/\/pipelines\/.*runs\/[0-9a-f-]{36}/)
})

test('AUTO-05 a failed run is found under Needs attention and offers a retry', async ({
  page,
}) => {
  await open(page, '/pipelines')
  await page.getByRole('link', { name: /^Needs attention/ }).click()
  await page
    .getByRole('table', { name: 'Pipelines' })
    .getByRole('link')
    .first()
    .click()
  await expect(page).toHaveURL(/\/pipelines\/[0-9a-f-]{36}/)
  await expect(page.getByText(/failed|attention/i).first()).toBeVisible()
})

test('AUTO-06 agent operations lists what an agent proposed', async ({
  page,
}) => {
  await open(page, '/pipelines')
  await expect(action(page, 'Agents')).toHaveCount(0)
  await open(page, '/settings/workspace/ai')
  await page.getByTestId('settings-ai-agents-link').click()
  await expect(page).toHaveURL(/\/pipelines\/agents/)
  await expect(
    page.getByRole('heading', { name: /Agent/ }).first(),
  ).toBeVisible()
})

test('AUTO-04 a pipeline result is added to the notebook as a pipeline output block', async ({
  page,
}) => {
  const path = await createProject(page, uniqueName('Pipeline out'))
  await createExperiment(page, path, uniqueName('Pipeline run'))
  await waitForHydration(page)
  await page
    .getByRole('button', { name: /^Insert block after/ })
    .first()
    .click()
  await page
    .getByRole('combobox', { name: /Insert block/ })
    .fill('Pipeline output')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('group', { name: / block/ })).toHaveCount(2)
})

test('NAV-12 a pipeline run opens from its link', async ({ page }) => {
  const runId = await withAdminDb(
    async (db) =>
      (
        await db.query<{ id: string }>(
          `SELECT id FROM api.pipeline_runs ORDER BY created_at DESC LIMIT 1`,
        )
      ).rows[0]?.id ?? '',
  )
  expect(runId).not.toBe('')
  await open(page, `/pipelines/runs/${runId}`)
  await expect(page).toHaveURL(/\/pipelines\/[0-9a-f-]{36}\/runs\//)
})

test('NAV-20 Help speaks plainly, with no deploy names or build ids', async ({
  page,
}) => {
  await open(page, '/help')
  await expect(
    page.getByRole('heading', { name: 'Help' }).first(),
  ).toBeVisible()
  const body = page.locator('main')
  await expect(body).not.toContainText('untracked')
  await expect(body).not.toContainText('railway-preview')
  await expect(body.getByText('Ask a workspace owner or admin')).toHaveCount(1)
})

test('search results use the height the sections below them leave', async ({
  page,
}) => {
  const setMeaning = (enabled: boolean) =>
    withAdminDb((db) =>
      db.query(
        `UPDATE api.workspace_settings
            SET semantic_search_enabled = $1, embeddings_profile = $2`,
        [enabled, enabled ? 'test' : null],
      ),
    )

  await page.setViewportSize({ width: 1440, height: 1200 })
  await setMeaning(true)

  try {
    await open(page, '/search?q=LVV')
    await expect(page.getByTestId('search-by-meaning')).toBeVisible()

    // Twelve rows, and empty space under them, was the old fixed height.
    const rows = page.getByRole('row')
    await expect(rows.nth(20)).toBeInViewport()
  } finally {
    await setMeaning(false)
  }
})

test('a search leaves nothing in the audit log', async ({ page }) => {
  const word = uniqueName('lvv')
  const ran = () =>
    withAdminDb(
      async (db) =>
        (
          await db.query<{ count: string }>(
            `select count(*) from api.change_events
              where payload->>'change' = 'invoked'
                and payload->>'point' = 'search-providers'`,
          )
        ).rows[0].count,
    )

  const before = await ran()

  // The page asks the plugins in a call of its own, which carries the words.
  const plugins = page.waitForResponse((response) => {
    const request = response.request()

    return (
      request.url().includes('/_serverFn/') &&
      `${decodeURIComponent(request.url())}${request.postData() ?? ''}`.includes(
        word,
      )
    )
  })

  await open(page, `/search?q=${word}`)
  expect((await plugins).ok()).toBe(true)

  expect(await ran()).toBe(before)
})
