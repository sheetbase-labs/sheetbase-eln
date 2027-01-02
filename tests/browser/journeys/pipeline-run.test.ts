import { expect, test } from 'playwright/test'
import type { Browser, Page } from 'playwright/test'

import {
  open,
  pickRecord,
  signIn,
  signInAsNewPerson,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

// Whole pipelines in the real app: made, tried, published, run, and the rows
// they were made for landing in a dataset. The fields are typed one key at a
// time, as a person does: `fill` hid a field that kept only its first letter.

test.setTimeout(180_000)
test.use({ viewport: { width: 1440, height: 1000 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

const AMBR = 'DS-0298'

async function newPipeline(page: Page, name: string): Promise<string> {
  await open(page, '/pipelines')
  await page.getByRole('button', { name: 'New pipeline' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/^name/i).fill(name)
  await dialog.getByRole('button', { name: 'Create pipeline' }).click()
  await expect(page).toHaveURL(/\/pipelines\/[0-9a-f-]{36}(\/steps)?$/)

  return new URL(page.url()).pathname.split('/')[2] ?? ''
}

async function typeInto(page: Page, label: string, text: string) {
  const field = page.getByLabel(label, { exact: true })
  await field.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(text, { delay: 15 })
  await expect(field).toHaveValue(text)
}

/** Code editors are not input boxes: typed the same way, read as text. */
async function typeCode(page: Page, label: string, code: string) {
  const editor = page.getByLabel(label, { exact: true })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(code)
  await expect(editor).toContainText(code.split('\n')[0]!)
}

async function addStep(page: Page, kind: RegExp) {
  await page.getByRole('button', { name: 'Add step' }).click()
  await page.getByRole('menuitem', { name: kind }).click()
}

const snapshotOf = (displayId: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<{ version: string; dataset: string }>(
      `select v.id as version, d.id as dataset
         from api.datasets d join api.dataset_versions v on v.dataset_id = d.id
        where d.display_id = $1 order by v.created_at desc limit 1`,
      [displayId],
    )

    return rows[0]!
  })

/** The numbers in one column of one snapshot, smallest first. */
const numbersIn = (version: string, key: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<{ value: string }>(
      `select distinct on (v.row_id) v.row_id, v.numeric_value as value
         from api.dataset_version_values v
         join api.dataset_versions dv on dv.id = v.dataset_version_id
         join api.dataset_schema_version_fields f
           on f.field_id = v.field_id and f.schema_version_id = dv.schema_version_id
        where v.dataset_version_id = $1 and f.key = $2`,
      [version, key],
    )

    return rows.map((row) => Number(row.value)).sort((a, b) => a - b)
  })

const datasetOf = (version: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<{ id: string; name: string }>(
      `select d.id, d.name from api.datasets d
         join api.dataset_versions v on v.dataset_id = d.id where v.id = $1`,
      [version],
    )

    return rows[0]!
  })

const datasetNamed = (name: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<{ id: string; display_id: string }>(
      'select id, display_id from api.datasets where name = $1',
      [name],
    )

    return rows[0]!
  })

/** The titres a person would now see flagged, smallest first. */
const flagsOn = (dataset: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<{ value: string }>(
      `select distinct on (f.id) f.id, v.numeric_value as value
         from api.dataset_value_flags f
         join api.dataset_version_values v
           on v.row_id = f.row_id and v.field_id = f.field_id
        where f.dataset_id = $1 and f.cleared_at is null`,
      [dataset],
    )

    return rows.map((row) => Number(row.value)).sort((a, b) => a - b)
  })

const runsOf = (pipeline: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<{
      id: string
      status: string
      error_message: string | null
      result: { outputDatasetVersionId?: string; rowCount?: number }
    }>(
      `select r.id, r.status, r.error_message, r.result
         from api.pipeline_runs r
         join api.pipeline_definition_versions v on v.id = r.definition_version_id
        where v.definition_id = $1 order by r.started_at desc`,
      [pipeline],
    )

    return rows
  })

const lifecycleOf = (pipeline: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<{ lifecycle: string }>(
      `select lifecycle from api.pipeline_definition_versions
        where definition_id = $1 order by version`,
      [pipeline],
    )

    return rows.map((row) => row.lifecycle)
  })

/** Someone else has to approve what a person asked for. */
async function approve(browser: Browser, pipeline: string) {
  const context = await browser.newContext()
  const page = await context.newPage()

  await signInAsNewPerson(page, 'Pipeline approver')
  await page.goto(`/pipelines/${pipeline}/activity`)
  await page.getByRole('button', { name: 'Approve and publish…' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Approve and publish/ })
    .click()
  await expect.poll(() => lifecycleOf(pipeline)).toEqual(['published'])
  await context.close()
}

test('RUN-01 a no-code pipeline is made, tried, published and run, and its rows land in a dataset', async ({
  page,
  browser,
}) => {
  const name = uniqueName('High cell density')
  const kept = uniqueName('Readings kept')
  const ambr = await snapshotOf(AMBR)
  const expected = (await numbersIn(ambr.version, 'vcd')).filter(
    (value) => value >= 18.5 && value < 19.5,
  )
  expect(expected.length).toBeGreaterThan(0)

  const id = await newPipeline(page, name)

  await pickRecord(
    page,
    page.getByRole('button', { name: 'Dataset for input 1' }),
    new RegExp(AMBR),
  )
  await expect(page.getByText('84 rows').first()).toBeVisible()

  await addStep(page, /^Filter/)
  await page.getByRole('button', { name: 'More settings' }).click()
  await typeInto(page, 'Name of step 1', 'high_density')
  await page.getByLabel('Column of condition 1').selectOption('vcd')
  await page.getByLabel('Operator of condition 1').selectOption('gte')
  await typeInto(page, 'Value of condition 1', '18.5')

  // A second step compares numbers it reads from the first.
  await addStep(page, /^SQL/)
  await typeCode(
    page,
    'SQL of step 2',
    'select * from previous where vcd < 19.5 and day > 2',
  )

  await page
    .getByRole('navigation', { name: 'Steps', exact: true })
    .getByRole('button', { name: /Keep the result/ })
    .click()
  await page.getByLabel('Output mode').selectOption('create')
  await typeInto(page, 'Dataset name', kept)
  await pickRecord(
    page,
    page.getByLabel('Columns', { exact: true }),
    /Ambr 250 daily reading/,
  )

  // Try it: the rows show, and nothing is saved.
  await page.getByRole('button', { name: 'Try the draft' }).click()
  await expect(
    page.getByText(new RegExp(`${expected.length} rows`)).first(),
  ).toBeVisible({ timeout: 30_000 })
  expect(await runsOf(id)).toEqual([])

  await page.getByRole('button', { name: 'Publish v1…' }).click()
  await page
    .getByRole('dialog')
    .getByRole('textbox')
    .fill('Tried on AMB-25-118')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Ask for approval' })
    .click()
  await expect(
    page.getByRole('button', { name: 'Waiting for approval' }),
  ).toBeVisible()
  expect(await lifecycleOf(id)).toEqual(['draft'])

  await approve(browser, id)
  await page.goto(`/pipelines/${id}/steps`)

  // Run it for real, from the menu beside the pipeline's name.
  await page.getByRole('button', { name: /^More for pipeline/ }).click()
  await page.getByRole('menuitem', { name: 'Run now' }).click()
  const run = page.getByRole('dialog')
  await run.getByRole('button', { name: 'Run', exact: true }).click()
  await expect
    .poll(async () => (await runsOf(id)).map((row) => row.status), {
      timeout: 30_000,
    })
    .toEqual(['succeeded'])

  // The rows are real data now: a dataset holding exactly what was kept.
  const [done] = await runsOf(id)
  const output = done!.result.outputDatasetVersionId!
  expect(await numbersIn(output, 'vcd')).toEqual(expected)
  const dataset = await datasetOf(output)
  expect(dataset.name).toBe(kept)
  await open(page, `/datasets/${dataset.id}`)
  await expect(
    page.getByText(`${expected.length} of ${expected.length}`),
  ).toBeVisible()
})

const TITRE_HEADER = 'Sample label,Plate,Well,Dilution,Capsid titre'

/** Brings in a plate reader file, as a new dataset or a further snapshot. */
async function importTitres(
  page: Page,
  into: { newDataset: string } | { dataset: string },
  titres: readonly number[],
) {
  if ('dataset' in into) await open(page, `/import?dataset=${into.dataset}`)
  else {
    await open(page, '/import')
    await expect(async () => {
      await page
        .getByRole('radio', { name: /^Start a new dataset like/ })
        .check()
      await expect(
        page.getByLabel('Dataset structure for the new dataset'),
      ).toBeVisible({ timeout: 3000 })
    }).toPass()
    await pickRecord(
      page,
      page.getByLabel('Dataset structure for the new dataset'),
      /^ELISA and turbidity/,
    )
    await page.getByLabel('New dataset name').fill(into.newDataset)
  }
  const rows = titres.map(
    (titre, n) => `SMP-${9101 + n},P1,A${n + 1},100,${titre}`,
  )
  await page.getByLabel('Laboratory file').setInputFiles({
    name: `titres-${Date.now()}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from([TITRE_HEADER, ...rows, ''].join('\n')),
  })
  await expect(page).toHaveURL(/\/import\/[0-9a-f-]{36}/)
  await waitForHydration(page)
  await page.getByLabel('Source unit for Capsid titre').fill('×10¹¹ cp/mL')
  await page
    .getByRole('button', { name: `Import ${titres.length} rows` })
    .click()
  await expect(
    page
      .getByText(`Imported ${titres.length} rows`)
      .or(page.getByText(/This import is committed/)),
  ).toBeVisible({ timeout: 60_000 })
}

test('RUN-02 a Simple recipe starts when a file is imported, flags what it should and waits for the answer', async ({
  page,
  browser,
}) => {
  const titres = uniqueName('Capsid titres')
  await importTitres(page, { newDataset: titres }, [5.2, 4.8])
  const dataset = await datasetNamed(titres)

  await open(page, '/pipelines')
  await page.getByRole('button', { name: 'New pipeline' }).click()
  const made = page.getByRole('dialog')
  await made
    .getByRole('radio', { name: /When an import arrives, check ranges/ })
    .check()
  const name = uniqueName('Check titres')
  await made.getByLabel(/^name/i).fill(name)
  await made.getByRole('button', { name: 'Create pipeline' }).click()
  await expect(page).toHaveURL(/\/pipelines\/[0-9a-f-]{36}\/steps/)
  const id = new URL(page.url()).pathname.split('/')[2] ?? ''

  const recipe = page.getByRole('group', { name: 'The recipe' })
  await recipe
    .getByRole('combobox', { name: 'a new snapshot of' })
    .selectOption(dataset.id)
  await recipe
    .getByRole('combobox', { name: 'a column' })
    .first()
    .selectOption('Capsid titre')
  const limit = recipe.getByRole('spinbutton', { name: 'Value' })
  await limit.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('5.05', { delay: 15 })
  await expect(limit).toHaveValue('5.05')
  await recipe
    .getByRole('combobox', { name: 'a column' })
    .last()
    .selectOption('Capsid titre')
  await recipe
    .getByRole('combobox', { name: 'someone' })
    .selectOption('Gareth P.')
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Draft saved')).toBeVisible()
  await expect(page.getByText(/^Starts when a new snapshot of/)).toBeVisible()

  await page.getByRole('button', { name: 'Publish v1…' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('Check every plate')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Ask for approval' })
    .click()
  await expect(
    page.getByRole('button', { name: 'Waiting for approval' }),
  ).toBeVisible()
  await approve(browser, id)

  // Importing the next plate is all it takes to start it.
  await importTitres(page, { dataset: dataset.id }, [5.1, 5, 4.9])
  await expect
    .poll(async () => (await runsOf(id)).map((row) => row.status), {
      timeout: 90_000,
    })
    .toEqual(['waiting'])

  // It is in the inbox of the person asked, with the rows it is about.
  await open(page, '/inbox?type=runs')
  await page.getByText(name).first().click()
  const asked = page.getByRole('table', { name: 'What the step proposes' })
  await expect(asked.getByText('5.1', { exact: true })).toBeVisible()
  await expect(asked.getByText('4.9', { exact: true })).toHaveCount(0)
  await expect(
    page.getByRole('columnheader', { name: 'capsid titre' }),
  ).toBeVisible()
  await expect(page.getByText('ELN action · Runs at the end')).toBeVisible()
  expect(await flagsOn(dataset.id)).toEqual([])
  await page.getByLabel('Confirm these rows').check()
  await page.getByLabel(/^Reason/).fill('Seen on the plate')
  await page.getByRole('button', { name: 'Confirm and continue' }).click()
  await expect
    .poll(async () => (await runsOf(id)).map((row) => row.status))
    .toEqual(['succeeded'])
  await expect(page.getByText('Flag a value: 2')).toBeVisible()
  expect(await flagsOn(dataset.id)).toEqual([5.1, 5.2])

  // The start itself is on record, beside the run it made.
  await open(page, `/pipelines/${id}/starts`)
  await expect(page.getByText('Started when this arrived.')).toBeVisible()
})

test('RUN-08 a pipeline runs on the dataset it usually reads, and a repeat opens the same run', async ({
  page,
}) => {
  const pipeline = await withAdminDb(async (db) => {
    const { rows } = await db.query<{ id: string }>(
      "select id from api.pipeline_definitions where display_id = 'PL-0012'",
    )

    return rows[0]!.id
  })

  const run = async () => {
    await open(page, `/pipelines/${pipeline}`)
    await page.getByRole('button', { name: 'Run now' }).click()
    const dialog = page.getByRole('dialog')
    await expect(
      dialog.getByLabel('Dataset version for measurements'),
    ).toContainText('AEX screen fractions')
    await dialog.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(page).toHaveURL(/\/runs\/[0-9a-f-]{36}$/)
    await expect(page.getByText(/8 rows/).first()).toBeVisible({
      timeout: 60_000,
    })

    return page.url()
  }

  const first = await run()
  const ran = (await runsOf(pipeline))[0]!
  expect(first).toContain(ran.id)
  expect(ran.status).toBe('succeeded')
  // One pooled row for each of the eight rows of the plate. Row A's eight
  // fractions add up to 169.5 mL.
  const volumes = await numbersIn(
    ran.result.outputDatasetVersionId!,
    'volume_ml',
  )
  expect(volumes).toHaveLength(8)
  expect(volumes[0]).toBe(169.5)

  expect(await run()).toBe(first)
  await expect(
    page.getByText('AEX screen summary already ran on this data'),
  ).toBeVisible()
})

test('RUN-09 a result names the experiment its rows point at', async ({
  page,
}) => {
  const pipeline = await withAdminDb(async (db) => {
    const { rows } = await db.query<{ id: string }>(
      "select id from api.pipeline_definitions where display_id = 'PL-0005'",
    )

    return rows[0]!.id
  })

  await open(page, `/pipelines/${pipeline}`)
  await page.getByRole('button', { name: 'Run now' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Run', exact: true })
    .click()

  const result = page.getByRole('region', { name: 'Result' })
  await expect(result.getByText(/3 rows/).first()).toBeVisible({
    timeout: 60_000,
  })
  await expect(result.getByRole('link', { name: /^EXP-\d+$/ })).toHaveCount(3)
  await expect(result).not.toContainText(/[0-9a-f]{8}-[0-9a-f]{4}-/)
})

test('RUN-10 pages that did not start a run still show when it ends', async ({
  page,
}) => {
  // A run nobody here started. It is queued for later, so both pages read it
  // as running before the work begins.
  const { run, pipeline } = await withAdminDb(async (db) => {
    await db.query('begin')
    const { rows } = await db.query<{ run: string; pipeline: string }>(
      `with last as (
         select r.*, v.definition_id from api.pipeline_runs r
           join api.pipeline_definition_versions v on v.id = r.definition_version_id
           join api.pipeline_definitions d on d.id = v.definition_id
          where d.display_id = 'PL-0009' and r.status = 'succeeded'
          order by r.started_at desc limit 1
       ), started as (
         insert into api.pipeline_runs
           (workspace_id, definition_version_id, trigger_kind, status,
            parameters, input_versions, actor_user_id, started_at)
         select workspace_id, definition_version_id, trigger_kind, 'running',
                parameters, input_versions, actor_user_id, now() from last
         returning id
       )
       select started.id as run, last.definition_id as pipeline
         from started, last`,
    )
    await db.query(
      `update internal.pipeline_run_jobs
          set available_at = now() + interval '1 hour' where run_id = $1`,
      [rows[0]!.run],
    )
    await db.query('commit')

    return rows[0]!
  })

  // The list hears by live events alone; the run's own page has lost them.
  await open(page, '/pipelines')
  const row = page.getByRole('row', { name: /PL-0009/ })
  await expect(row).toContainText('Running')

  const cutOff = await page.context().newPage()
  await cutOff.route('**/api/events*', (route) => route.abort())
  await open(cutOff, `/pipelines/${pipeline}/runs/${run}`)
  await expect(cutOff.getByRole('button', { name: 'Cancel run' })).toBeVisible()

  await withAdminDb((db) =>
    db.query(
      `update internal.pipeline_run_jobs set available_at = now()
        where run_id = $1`,
      [run],
    ),
  )
  await expect
    .poll(async () => (await runsOf(pipeline))[0]?.status, { timeout: 30_000 })
    .toBe('succeeded')

  await expect(row).toContainText('Succeeded')
  await expect(
    cutOff
      .getByRole('region', { name: 'Result' })
      .getByText(/\d+ rows/)
      .first(),
  ).toBeVisible()
  await expect(cutOff.getByRole('button', { name: 'Cancel run' })).toBeHidden()
})
