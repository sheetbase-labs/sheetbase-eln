import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  DESIGN_USER,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'
import { settlesAs, startedRun } from './started-run'

// What a person does with a run that needs them: answers its question each of
// the three ways, starts a stopped one again, and finds what broke in a failed
// one. Each checks what was saved, not only what the page says.

test.setTimeout(120_000)
test.use({ viewport: { width: 1440, height: 1000 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

const retriesOf = (version: string, run: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<{ status: string }>(
      `select status from api.pipeline_runs
        where definition_version_id = $1 and retry_of_run_id = $2`,
      [version, run],
    )

    return rows
  })

/** The Ambr readings with a high cell density, then a question about them. */
const ASKS = [
  {
    name: 'high_density',
    kind: 'sql',
    statement: 'select * from readings where vcd > 18',
  },
  {
    name: 'look',
    kind: 'ask',
    ask: {
      fields: [
        { key: 'looked', type: 'boolean', label: 'I looked', required: true },
      ],
      askedUserIds: [DESIGN_USER],
      expiresHours: 1,
    },
  },
]

async function openQuestion(page: Page, saveAs: string) {
  const started = await startedRun(saveAs, ASKS, saveAs)
  await settlesAs(started.run, 'waiting', 0)
  await open(page, `/pipelines/${started.pipeline}/runs/${started.run}`)
  await waitForHydration(page)

  return started
}

test('RUN-03 confirming a question saves the rows it showed', async ({
  page,
}) => {
  const name = uniqueName('Confirmed readings')
  const { run } = await openQuestion(page, name)

  await page.getByLabel('I looked').check()
  await page.getByLabel('Reason', { exact: true }).fill('Matches the log')
  await page.getByRole('button', { name: 'Confirm and continue' }).click()

  await settlesAs(run, 'succeeded', 1)
  // The page the person answered on names the dataset without a reload.
  const result = page.getByRole('region', { name: 'Result' })
  await expect(result).toContainText(new RegExp(`rows saved to .*${name}`))
  await expect(page.getByText('Nothing was saved')).toBeHidden()
})

test('RUN-04 stopping at a question saves nothing, and the run can be started again', async ({
  page,
}) => {
  const { run, version } = await openQuestion(
    page,
    uniqueName('Stopped readings'),
  )

  await page.getByRole('button', { name: 'Stop run', exact: true }).click()

  await settlesAs(run, 'cancelled', 0)

  await page.getByRole('button', { name: 'Try this run again' }).click()
  await expect
    .poll(() => retriesOf(version, run), { timeout: 45_000 })
    .toEqual([{ status: 'waiting' }])
})

test('RUN-05 skipping a question goes on without the answer', async ({
  page,
}) => {
  const { run } = await openQuestion(page, uniqueName('Skipped readings'))

  await page.getByLabel('Reason', { exact: true }).fill('Checked on paper')
  await page.getByRole('button', { name: 'Skip this step' }).click()

  await settlesAs(run, 'succeeded', 1)
})

test('RUN-06 a failed run says why, leads to the step to fix and can be run again', async ({
  page,
}) => {
  const { pipeline, version, run } = await startedRun(
    uniqueName('Divides by zero'),
    [
      { name: 'all_rows', kind: 'sql', statement: 'select * from readings' },
      {
        name: 'ratio',
        kind: 'sql',
        statement: 'select vcd / (day - day) as ratio from previous',
      },
    ],
  )
  await settlesAs(run, 'failed', 0)
  await open(page, `/pipelines/${pipeline}/runs/${run}`)
  await waitForHydration(page)
  await expect(page.getByText(/division by zero/).first()).toBeVisible()

  // The step that failed, not the one before it.
  await expect(page.getByText(/^SQL · stopped here$/)).toHaveCount(1)
  await expect(page.getByText('SQL', { exact: true })).toHaveCount(1)

  // The same rows would fail the same way, so it sends the person to the SQL.
  await expect(
    page.getByRole('button', { name: 'Try this run again' }),
  ).toBeHidden()
  await page.getByRole('button', { name: 'Edit pipeline' }).click()
  await expect(page).toHaveURL(new RegExp(`/pipelines/${pipeline}/steps`))

  // Run now on the same data is a second attempt, not a refusal.
  await page.getByRole('button', { name: /^More for pipeline/ }).click()
  await page.getByRole('menuitem', { name: 'Run now' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Run', exact: true })
    .click()
  await expect
    .poll(() => retriesOf(version, run), { timeout: 45_000 })
    .toEqual([{ status: 'failed' }])
})
