import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { open, signIn, uniqueName, waitForHydration } from './helpers'

test.setTimeout(180_000)

test.use({ viewport: { width: 1440, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

// Starts a new dataset from a file and stops on the "set up the columns" step.
async function startFromFile(page: Page, filename: string, content: string) {
  await open(page, '/import')
  await waitForHydration(page)
  await expect(async () => {
    await page
      .getByRole('radio', { name: /^Make a new dataset from this file/ })
      .check({ timeout: 4000 })
  }).toPass()
  const next = page.getByRole('button', { name: 'Upload and continue' })

  // The page can re-render as its dataset list arrives and drop a chosen file,
  // so choose it again until the next step shows.
  await expect(async () => {
    await page.getByLabel('Laboratory file').setInputFiles({
      name: filename,
      mimeType: 'text/csv',
      buffer: Buffer.from(content),
    })
    await expect(next.or(page.getByLabel('Dataset name'))).toBeVisible({
      timeout: 5000,
    })
  }).toPass()

  // Choosing the file can flip the choice to an existing dataset: pick a new
  // one again before going on.
  await expect(async () => {
    const fresh = page.getByRole('radio', {
      name: /^Make a new dataset from this file/,
    })

    if (await fresh.isVisible()) await fresh.check({ timeout: 2000 })

    if (await next.isVisible()) await next.click({ timeout: 2000 })

    await expect(page.getByLabel('Dataset name')).toBeVisible({ timeout: 4000 })
  }).toPass()
}

async function importAs(page: Page, name: string, rows: number) {
  const create = page.getByRole('button', {
    name: 'Create dataset and continue',
  })

  // A re-render can reset the name, so fill it again until the button shows.
  await expect(async () => {
    await page.getByLabel('Dataset name').fill(name, { timeout: 4000 })
    await expect(create).toBeVisible({ timeout: 4000 })
  }).toPass()
  await create.click()
  await expect(page.getByText('Rows to import')).toBeVisible()

  const done = page.getByText(new RegExp(`${rows} added · ${rows} total`))

  // The page asks for its datasets and the review again about a second after
  // it opens, and a click that lands in that refresh is lost. Click until the
  // import starts; a repeated click is safe because the commit carries an
  // idempotency key.
  await expect(async () => {
    await page.getByRole('button', { name: `Import ${rows} rows` }).click({
      timeout: 5000,
    })
    await expect(done).toBeVisible({ timeout: 8000 })
  }).toPass({ timeout: 90_000 })
}

// A scientist with a file and no setup: bring it in, see it, chart it.
test('DATA-CHART-01 a file with two number columns becomes a dataset and a chart in one pass', async ({
  page,
}) => {
  await startFromFile(
    page,
    'titre-curve.csv',
    'Sample,Dilution,Titre\nA,1,1.2\nB,2,2.4\nC,3,3.1\nD,4,3.9\nE,5,4.4\n',
  )
  await importAs(page, uniqueName('Titre curve'), 5)

  // The receipt offers the way forward, not just a link.
  await page.getByRole('button', { name: 'Chart this data' }).click()

  // The chart opens drawn: Dilution against Titre, five points, no dead end.
  await expect(page).toHaveURL(/\/analysis\/new\?.*mode=chart/)
  await expect(page.getByText('Nothing to plot yet')).toHaveCount(0)
  await expect(
    page.getByText(/scatter chart of Titre against Dilution.*5 points/),
  ).toBeVisible({ timeout: 30_000 })
})

test('DATA-CHART-02 a dataset page leads with Chart, and one number column opens on a histogram', async ({
  page,
}) => {
  const name = uniqueName('One column')
  await startFromFile(
    page,
    'one-column.csv',
    'Sample,Viability\nA,95\nB,93\nC,90\nD,88\n',
  )
  await importAs(page, name, 4)
  await page.getByRole('button', { name: 'Open dataset' }).click()

  await expect(page.getByRole('heading', { name })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Statistics' })).toBeVisible()
  await page.getByRole('button', { name: 'Chart', exact: true }).click()

  await expect(page).toHaveURL(/\/analysis\/new\?.*mode=chart/)
  await expect(page.getByLabel('Chart type')).toHaveValue('histogram', {
    timeout: 30_000,
  })
  await expect(page.getByText('Nothing to plot yet')).toHaveCount(0)
})

test('DATA-CHART-03 one number split by a condition column opens as a group-by-group chart', async ({
  page,
}) => {
  const name = uniqueName('By condition')

  // A file name that matches no dataset, so the page offers a new one.
  await startFromFile(
    page,
    `${name.toLowerCase().replace(/\W+/g, '-')}.csv`,
    'Condition,Titre\n4C,5.1\n4C,5.3\n25C,4.2\n25C,4.4\n40C,3.1\n40C,2.9\n',
  )
  await importAs(page, name, 6)
  await page.getByRole('button', { name: 'Chart this data' }).click()

  await expect(page).toHaveURL(/\/analysis\/new\?.*mode=chart/)
  await expect(page.getByLabel('Chart type')).toHaveValue('box', {
    timeout: 30_000,
  })
  await expect(page.getByText('Nothing to plot yet')).toHaveCount(0)
})
