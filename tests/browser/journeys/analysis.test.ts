import { expect, test } from 'playwright/test'

import {
  action,
  createExperiment,
  expectCited,
  createProject,
  open,
  pickRecord,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
  openTab,
} from './helpers'

const ELISA_DATASET = '00000000-0000-4000-8000-000000000381'

test.setTimeout(120_000)
test.use({ viewport: { width: 1280, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('ANA-01 Chart on a dataset opens the studio on that dataset', async ({
  page,
}) => {
  await open(page, `/datasets/${ELISA_DATASET}`)

  await page.getByRole('button', { name: 'Chart', exact: true }).click()
  await expect(page).toHaveURL(/\/analysis\/new\?.*mode=chart/)
  await expect(page.getByLabel('Select data source')).toHaveAttribute(
    'data-value',
    ELISA_DATASET,
  )
})

test('ANA-02 the Analysis list starts a new analysis', async ({ page }) => {
  await open(page, '/analysis')

  await expect(page.getByRole('button', { name: 'New analysis' })).toHaveCount(
    1,
  )
  await page.getByRole('button', { name: 'New analysis' }).click()
  await expect(page).toHaveURL(/\/analysis\/new/)
  await expect(
    page.getByRole('heading', { name: 'Analysis Studio' }),
  ).toBeVisible()
})

test('ANA-04 a saved analysis view is listed on the Analysis page', async ({
  page,
}) => {
  const name = uniqueName('Titre view')
  await open(page, `/analysis/new?mode=chart&dataset=${ELISA_DATASET}`)
  await waitForHydration(page)
  await pickRecord(page, page.getByLabel('Y axis field'), 'Capsid titre')
  await page
    .getByRole('button', { name: 'Chart settings', exact: true })
    .click()
  await page.getByRole('tab', { name: /^Views/ }).click()
  await page.getByLabel('Analysis view name').fill(name)
  await page.getByRole('button', { name: 'Save analysis view' }).click()
  await open(page, '/analysis')
  await expect(page.getByText(name).first()).toBeVisible()
})

test('ANA-05 a chart is cited into an experiment notebook and shows there', async ({
  page,
}) => {
  const path = await createProject(page, uniqueName('Cite'))
  const title = uniqueName('Figure home')
  const id = await createExperiment(page, path, title)
  const caption = uniqueName('Capsid titre by dilution')
  await open(
    page,
    `/analysis/new?mode=chart&dataset=${ELISA_DATASET}&experiment=${id}`,
  )
  await waitForHydration(page)
  await pickRecord(page, page.getByLabel('Y axis field'), 'Capsid titre')
  await page
    .getByRole('button', { name: 'Chart settings', exact: true })
    .click()
  await openTab(page, 'Export')
  await page.getByRole('button', { name: 'Cite in a notebook…' }).click()
  const dialog = page.getByRole('dialog', {
    name: 'Save and cite',
    exact: true,
  })
  await dialog.getByRole('textbox').first().fill(caption)
  await dialog.getByRole('combobox').fill(title)
  await dialog.getByText(title).first().click()
  await dialog.getByRole('button', { name: 'Cite', exact: true }).click()
  await expectCited(page)
  await open(page, `/experiments/${id}/notebook`)
  await expect(page.getByText(caption).first()).toBeVisible()
  await open(page, `/experiments/${id}/data/results`)
  await expect(page.getByText('AN-').first()).toBeVisible()
})

test('ANA-09 an analysis names the records that cite it', async ({ page }) => {
  await open(page, '/analysis?tab=cited')
  await page.getByRole('link', { name: /^AN-/ }).first().click()
  await expect(page).toHaveURL(/\/analysis\//)
})

test('ANA-11 a saved statistic opens loaded, under its own name and address', async ({
  page,
}) => {
  await open(page, '/analysis')
  await waitForHydration(page)
  // The list draws only the rows near the screen, and other tests add to it.
  await page
    .getByRole('searchbox', { name: 'Search analyses' })
    .fill('ELISA standard curve 4PL')
  await page
    .getByRole('link', { name: 'ELISA standard curve 4PL', exact: true })
    .first()
    .click()

  await expect(page).toHaveURL(/\/analysis\/[0-9a-f-]{36}$/)
  await expect(
    page.getByRole('heading', { name: 'ELISA standard curve 4PL' }),
  ).toBeVisible()

  await expect(page.getByLabel('Analysis name')).toHaveValue(
    'ELISA standard curve 4PL',
  )
  await expect(
    page.getByText('Four-parameter logistic curve (4PL)').first(),
  ).toBeVisible()

  const bookmark = page.getByRole('button', { name: 'Pin to the sidebar' })
  await bookmark.click()
  await expect(
    page.getByRole('button', { name: 'Unpin from the sidebar' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Unpin from the sidebar' }).click()
  await page.getByRole('tab', { name: /^Data/ }).click()
  await expect(page.getByRole('columnheader', { name: /OD450/ })).toBeVisible()
  await page.getByRole('tab', { name: 'Results' }).click()

  await expect(page.getByRole('list', { name: 'Saved analyses' })).toHaveCount(
    0,
  )
  await expect(
    page.getByRole('button', { name: 'Chart settings', exact: true }),
  ).toHaveCount(0)

  const id = new URL(page.url()).pathname.split('/').at(-1) ?? ''
  await open(page, `/analysis/new?mode=analyse&definition=${id}`)
  await expect(page).toHaveURL(new RegExp(`/analysis/${id}$`))
  await expect(
    page.getByRole('heading', { name: 'ELISA standard curve 4PL' }),
  ).toBeVisible()

  const displayId = await page
    .getByText(/^AN-\d+$/)
    .first()
    .textContent()
  await open(page, `/analysis/${displayId}`)
  await expect(page).toHaveURL(new RegExp(`/analysis/${id}$`))
})

test('ANA-14 a row clicked straight after typing in the search opens', async ({
  page,
}) => {
  await open(page, '/analysis')
  await waitForHydration(page)
  const row = page.getByRole('link', { name: /^AN-\d+$/ }).first()
  await expect(row).toBeVisible()

  // Every ID matches, so the row stays in place while the search settles.
  await page.getByRole('searchbox', { name: 'Search analyses' }).fill('AN-')
  await row.click()

  await expect(page.getByRole('searchbox')).toHaveCount(0)
  await expect(page).toHaveURL(/\/analysis\/[0-9a-f-]{36}$/)
})

test('ANA-12 chart settings appear in the chart builder, not while analysing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await open(page, `/analysis/new?mode=analyse&dataset=${ELISA_DATASET}`)
  await waitForHydration(page)
  await expect(
    page.getByRole('combobox', { name: 'Analysis', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Chart settings', exact: true }),
  ).toHaveCount(0)

  await page.getByRole('tab', { name: 'Chart builder' }).click()
  await expect(
    page.getByRole('button', { name: 'Chart settings', exact: true }),
  ).toBeVisible()

  // Axis and figure settings stay shut until they are asked for.
  const settings = page.getByRole('complementary', { name: 'Chart settings' })
  await expect(settings).toHaveCount(0)
  await page
    .getByRole('button', { name: 'Chart settings', exact: true })
    .click()
  await expect(settings).toBeVisible()
  await expect(page.getByLabel('Y-axis title')).toHaveCount(0)
  await settings.getByRole('button', { name: /^Y axis/ }).click()
  await page.getByLabel('Y-axis title').fill('Signal at 450 nm')
  await expect(
    page
      .locator('svg')
      .getByText(/^Signal at 450 nm/)
      .first(),
  ).toBeVisible()
})

test('ANA-13 a dataset of mixed measurements opens on one of them', async ({
  page,
}) => {
  const id = await withAdminDb(async (db) => {
    const { rows } = await db.query(
      `select id from api.datasets where name = 'Sample measurements' order by created_at limit 1`,
    )
    return rows[0].id as string
  })
  await open(page, `/analysis/new?mode=chart&dataset=${id}`)
  await waitForHydration(page)
  const picker = page.getByLabel('Measurement', { exact: true })
  await expect(picker).toHaveAttribute('data-value', /.+/)
  await pickRecord(page, picker, /^Turbidity/)
  await expect(
    page.locator('svg').getByText('Turbidity (NTU)').first(),
  ).toBeVisible()
  await expect(page.locator('svg').getByText('Capsid titre')).toHaveCount(0)
})

test('PIPE-02 a pipeline names its steps and has one header over its side panel', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, '/pipelines/PL-0007')
  await expect(
    page.getByRole('button', { name: /fit_yield_vs_load/ }),
  ).toContainText('Fit yield vs load')
  await expect(page.getByText('SELECT * FROM previous')).toHaveCount(0)
  await expect(
    page.getByRole('textbox', { name: 'Describe the pipeline' }),
  ).toHaveCount(0)

  const panel = page.getByRole('navigation', { name: 'Steps', exact: true })
  const tabs = page.getByRole('navigation', { name: 'Pipeline sections' })
  const [below, above] = [await panel.boundingBox(), await tabs.boundingBox()]
  expect(below!.y).toBeGreaterThanOrEqual(above!.y + above!.height - 1)
})

test('PIPE-01 a pipeline offers Publish only when there is something new', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, '/pipelines')
  await page.getByRole('link', { name: 'AEX screen summary' }).first().click()
  await expect(
    page.getByRole('heading', { name: 'AEX screen summary' }),
  ).toBeVisible()

  await expect(page.getByRole('button', { name: 'Try it' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Publish v/ })).toHaveCount(0)
  await expect(page.getByText(/Runs use version 1\./)).toHaveCount(0)

  await page
    .getByRole('navigation', { name: 'Steps', exact: true })
    .getByRole('button', { name: /settings/i })
    .click()
  const description = page.getByLabel('Description', { exact: true })
  await expect(description).toHaveJSProperty('tagName', 'TEXTAREA')

  await description.fill(
    'Summarises the AEX fraction screen into a table the process team can cite in reports.',
  )
  await expect(
    page.getByRole('button', { name: 'Try the draft' }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Publish v2…' })).toBeEnabled()
  await expect(
    page.getByText(/Runs keep using version 1 until you publish\./),
  ).toBeVisible()
})
