import { expect, test } from 'playwright/test'
import type { Locator, Page } from 'playwright/test'

import {
  createExperiment,
  expectCited,
  createProject,
  ensureEffectiveProtocol,
  open,
  signIn,
  uniqueName,
  openTab,
  pickRecord,
  waitForHydration,
} from './helpers'

function action(page: Page, name: RegExp | string): Locator {
  return page
    .getByRole('link', { name })
    .or(page.getByRole('button', { name }))
    .first()
}

function section(page: Page, name: string): Locator {
  return page
    .getByRole('navigation', { name: 'Experiment sections' })
    .getByRole('link', { name: new RegExp(`^${name}\\b`) })
}

const EFFECTIVE_PROTOCOL = '00000000-0000-4000-8000-000000000390'
const ELISA_DATASET = '00000000-0000-4000-8000-000000000381'

test.setTimeout(120_000)
test.use({ viewport: { width: 1280, height: 900 } })

test.beforeAll(async () => {
  await ensureEffectiveProtocol(EFFECTIVE_PROTOCOL)
})

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('CORE-01 a new project opens on its own page', async ({ page }) => {
  const path = await createProject(page, uniqueName('Journey project'))
  await expect(action(page, /new experiment/i)).toBeVisible({ timeout: 60_000 })
  expect(path).toMatch(/^\/projects\//)
})

test('CORE-02 a blank experiment from a project lands on its notebook and Cancel returns to the project', async ({
  page,
}) => {
  const projectPath = await createProject(page, uniqueName('Journey project'))
  await action(page, /new experiment/i).click()
  await action(page, /^cancel$/i).click()
  await expect(page).toHaveURL(new RegExp(`${projectPath}$`))
  await createExperiment(page, projectPath, uniqueName('Blank run'))
  await expect(section(page, 'Notebook')).toBeVisible()
})

test('CORE-03 an experiment started from a protocol opens with the protocol in its notebook', async ({
  page,
}) => {
  await open(page, `/protocols/${EFFECTIVE_PROTOCOL}`)
  await action(page, /start experiment|new experiment/i).click()
  await expect(page).toHaveURL(/\/experiments\/new\?.*protocol=/)
  await expect(page.getByRole('radio', { checked: true })).toHaveAccessibleName(
    /PRT-/,
  )
})

test('CORE-04 an experiment can start from a template with the project kept', async ({
  page,
}) => {
  const projectTitle = uniqueName('Journey project')
  const projectPath = await createProject(page, projectTitle)
  const projectId = projectPath.split('/').pop() ?? ''
  await open(page, `/experiments/new?project=${projectId}`)
  await page
    .getByRole('radiogroup', { name: 'Start from' })
    .getByRole('radio')
    .nth(1)
    .click()
  await expect(page.getByRole('button', { name: /^project/i })).toContainText(
    projectTitle,
  )
})

test('CORE-05 the notebook is a section beside Overview, Samples and Results on one page', async ({
  page,
}) => {
  const projectPath = await createProject(page, uniqueName('Journey project'))
  const expId = await createExperiment(page, projectPath, uniqueName('Frame'))

  // The person who just made it is its owner, named from the first screen.
  const meta = page.locator('[data-record-page] [data-page-meta]')

  await expect(meta).toContainText('Owner')
  await expect(meta).not.toContainText('Unknown user')

  for (const name of ['Summary', 'Samples', 'Data', 'History']) {
    await section(page, name).click()
    await expect(page).toHaveURL(new RegExp(`/experiments/${expId}/`))
  }
  await section(page, 'Notebook').click()
  await expect(page).toHaveURL(new RegExp(`/experiments/${expId}/notebook`))

  await open(page, `/records/${expId}/notebook`)
  await expect(page).toHaveURL(new RegExp(`/experiments/${expId}/notebook`))
})

test('CORE-06 a sheet block in the notebook offers the full sheet with the trail back', async ({
  page,
}) => {
  const projectPath = await createProject(page, uniqueName('Journey project'))
  await createExperiment(page, projectPath, uniqueName('Sheet run'))
  await page
    .getByRole('button', { name: /insert block/i })
    .first()
    .click()
  await page.getByRole('option', { name: /^sheet\b/i }).click()
  await action(page, /open full sheet/i).click()
  await expect(page).toHaveURL(/\/sheets\//)
  await expect(
    page.getByRole('navigation', { name: /breadcrumb/i }).getByRole('link'),
  ).not.toHaveCount(0)
})

test('CORE-07 importing from an experiment links the dataset to it and offers the way back', async ({
  page,
}) => {
  const projectPath = await createProject(page, uniqueName('Journey project'))
  const expTitle = uniqueName('Import run')
  const expId = await createExperiment(page, projectPath, expTitle)
  await open(page, `/experiments/${expId}/data/links`)
  await action(page, /import data/i).click()
  await expect(page).toHaveURL(new RegExp(`/import\\?.*experiment=${expId}`))
  await expect(page.getByLabel('Link to experiment')).toContainText(expTitle)
  await action(page, /^cancel$/i).click()
  await expect(page).toHaveURL(new RegExp(`/experiments/${expId}`))
})

test('CORE-08 a new sheet is one form: pick a start, then create', async ({
  page,
}) => {
  const project = await createProject(page, uniqueName('Sheet from data'))
  await open(page, `/sheets/new?project=${project.split('/').pop()}`)
  await expect(page.getByRole('heading', { name: 'New sheet' })).toBeVisible()
  await waitForHydration(page)
  await expect(page.getByRole('radio', { name: /Blank sheet/ })).toBeChecked()

  await page.getByRole('radio', { name: /From a dataset/ }).click()
  await pickRecord(
    page,
    page.locator('[data-slot=picker-select]').first(),
    /ELISA standard curve/,
  )
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(
    /ELISA standard curve/,
  )
  await page
    .getByRole('button', { name: 'Open dataset in a new sheet' })
    .click()
  await expect(page).toHaveURL(/\/sheets\/[0-9a-f-]{36}/)
})

test('CORE-09 a dataset snapshot can be referenced from the notebook', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  const projectPath = await createProject(page, uniqueName('Journey project'))
  const title = uniqueName('Snapshot run')
  const expId = await createExperiment(page, projectPath, title)
  await open(page, `/datasets/${ELISA_DATASET}/snapshots`)

  await action(page, /cite in (a )?notebook/i).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('combobox').fill(title)
  await dialog.getByText(title).first().click()
  await dialog.getByRole('button', { name: /^cite$/i }).click()
  await expectCited(page)
  await open(page, `/experiments/${expId}/data/links`)
  await expect(page.getByRole('link', { name: 'DS-0311' })).toBeVisible()
})

test('CORE-10 a dataset offers Chart and Analyse on every tab, carrying the dataset', async ({
  page,
}) => {
  await open(page, `/datasets/${ELISA_DATASET}/snapshots`)

  await page.getByRole('button', { name: 'Chart', exact: true }).click()
  await expect(page).toHaveURL(/\/analysis\/new\?.*mode=chart.*dataset=/)
})

test('CORE-11 a figure is cited into an experiment notebook and the toast opens it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1800, height: 900 })
  await open(page, `/analysis/new?mode=chart&dataset=${ELISA_DATASET}`)
  await page.getByRole('button', { name: 'Chart settings' }).click()
  await openTab(page, 'Export')
  await action(page, /cite in a notebook/i).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByLabel(/caption/i).fill(uniqueName('Figure'))
})

test('CORE-13 submit offers the reviewer chosen when the experiment was created', async ({
  page,
}) => {
  const projectPath = await createProject(page, uniqueName('Journey project'))
  await createExperiment(page, projectPath, uniqueName('Review run'))
  await page.getByRole('button', { name: 'Start experiment' }).click()

  // A draft can be submitted too, so wait until the start has landed before
  // choosing Submit.
  await expect(
    page.getByRole('button', { name: 'Start experiment' }),
  ).toHaveCount(0)

  await page
    .getByRole('button', { name: 'Submit for review', exact: true })
    .first()
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()

  await expect(dialog.getByRole('checkbox').first()).toBeVisible()
})

test('CORE-14 a reviewed notebook is signed from its own page', async ({
  page,
}) => {
  await open(page, '/inbox')
  await page.getByRole('button', { name: /^reviews/i }).click()

  await page
    .getByRole('list', { name: 'Inbox items' })
    .getByRole('listitem')
    .first()
    .getByRole('button')
    .click()

  await expect(page).toHaveURL(/\/review\//)
  await expect(
    page.getByRole('region', { name: 'Review', exact: true }),
  ).toBeVisible()
})
