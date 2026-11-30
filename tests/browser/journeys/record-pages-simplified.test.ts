/**
 * Record pages say each thing once. Each journey checks the state a person
 * sees at every step, not only that a screen appears: what a section shows
 * before and after the data behind it exists, and what a button does to the
 * status it names.
 */
import { expect, test } from 'playwright/test'

import {
  createExperiment,
  createProject,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

test.setTimeout(180_000)
test.use({ viewport: { width: 1440, height: 900 } })

const AAV9_PROJECT = '/projects/00000000-0000-4000-8000-000000000320'

async function recordIdOf(identifier: string): Promise<string> {
  return withAdminDb(async (client) => {
    const found = await client.query<{ id: string }>(
      'select id from api.records where identifier = $1 limit 1',
      [identifier],
    )
    const id = found.rows[0]?.id
    if (!id) throw new Error(`No record ${identifier} in the seed`)
    return id
  })
}

test('an empty project overview says so once, then lists its first experiment', async ({
  page,
}) => {
  await signIn(page)
  const project = await createProject(page, uniqueName('Quiet project'))
  await waitForHydration(page)

  // Nothing yet: one line, and the one create button is the header's.
  await expect(page.getByText('Nothing here yet')).toBeVisible()
  await expect(page.getByText('No experiments yet')).toHaveCount(0)
  await expect(page.getByText('No milestones yet')).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Create an experiment' }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'New experiment' }),
  ).toHaveCount(1)

  // The first experiment turns the line into the experiments section.
  await createExperiment(page, project, uniqueName('First run'))
  await open(page, project)
  await expect(
    page.getByRole('heading', { name: /Recent experiments/ }),
  ).toBeVisible()
  await expect(page.getByText('Nothing here yet')).toHaveCount(0)
})

test('an experiment shows its Review tab only once it has been submitted', async ({
  page,
}) => {
  await signIn(page)
  const title = uniqueName('Review tab')
  const id = await createExperiment(page, AAV9_PROJECT, title)
  await waitForHydration(page)
  // The experiment's sections are addresses, so its tabs are links.
  const reviewTab = page.getByRole('link', { name: 'Review', exact: true })

  // A draft has nothing to review.
  await expect(
    page.getByRole('link', { name: 'Notebook', exact: true }),
  ).toBeVisible()
  await expect(reviewTab).toHaveCount(0)

  // Running it changes nothing yet.
  await page.getByRole('button', { name: 'Start experiment' }).click()
  const starting = page.getByRole('dialog')
  if (await starting.count()) {
    await starting.getByRole('button', { name: /^start/i }).click()
  }
  await expect(
    page.getByRole('button', { name: 'Submit for review', exact: true }),
  ).toBeVisible()
  await expect(reviewTab).toHaveCount(0)

  // Submitted, the tab appears and the status follows.
  await page.locator('[contenteditable="true"]').first().click()
  await page.keyboard.type('Titre doubled at 72 h.')
  await page
    .getByRole('button', { name: 'Submit for review', exact: true })
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('checkbox', { name: /Mei/ }).check()
  await dialog.getByRole('button', { name: 'Submit', exact: true }).click()
  await expect(page).toHaveURL(/\/review\/[0-9a-f-]{36}/)

  await open(page, `/experiments/${id}/notebook`)
  await expect(reviewTab).toBeVisible()
  await expect(page.getByText('In review').first()).toBeVisible()
})

test('a model record shows only the sections it uses and never says its type twice', async ({
  page,
}) => {
  await signIn(page)
  const id = await recordIdOf('REQ-0007')
  await open(page, `/records/${id}`)

  await expect(page.getByRole('tab', { name: 'Details' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Notebook' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'History' })).toBeVisible()
  // None of these has anything yet, so none is offered.
  for (const name of ['Links', 'Sequences', 'Revisions', 'Signatures']) {
    await expect(page.getByRole('tab', { name, exact: true })).toHaveCount(0)
  }

  // The breadcrumb names the model; the header does not repeat it as a fact.
  await expect(
    page.getByRole('link', { name: 'Analysis request' }).first(),
  ).toBeVisible()
  await expect(page.getByText(/^Type\s*Analysis request/)).toHaveCount(0)
  // Nothing links here, so there is no "Used by 0" section either.
  await expect(page.getByRole('heading', { name: /^Used by/ })).toHaveCount(0)
  await expect(page.getByText('No records link to this one yet')).toHaveCount(0)
})

test('a report keeps its status in the header and sends itself for review from there', async ({
  page,
}) => {
  await signIn(page)
  const id = await recordIdOf('RPT-2026-0004')
  await open(page, `/reports/${id}`)

  // Draft: one status in the header, offering Send for review beside Generate.
  await expect(page.getByText('Draft').first()).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Send for review' }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Generate document' }),
  ).toBeVisible()
  // The details panel no longer repeats the status or the project.
  const details = page.getByRole('complementary', { name: 'Readiness' })
  await expect(details.getByText('Status', { exact: true })).toHaveCount(0)
  await expect(details.getByText('Project', { exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'Send for review' }).click()
  await expect(page.getByText('In review').first()).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Send for review' }),
  ).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible()

  // Put it back so the seeded report is as it was.
  await page.getByRole('button', { name: 'Back to draft' }).click()
  await expect(page.getByText('Draft').first()).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Send for review' }),
  ).toBeVisible()
})

test('a pipeline offers Save draft only after a change and calls its log History', async ({
  page,
}) => {
  await signIn(page)
  const id = await withAdminDb(async (client) => {
    const found = await client.query<{ id: string }>(
      'select id from api.pipeline_definitions order by name limit 1',
    )
    return found.rows[0]?.id ?? ''
  })
  await open(page, `/pipelines/${id}/steps`)

  await expect(
    page.getByRole('link', { name: 'History', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Activity', exact: true }),
  ).toHaveCount(0)
  // Nothing has changed, so there is nothing to save.
  await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0)
})

test('an instrument tucks Revoke into a row menu', async ({ page }) => {
  await signIn(page)
  await open(page, '/instruments/00000000-0000-4000-8000-0000000003a9')
  // The row menu opens only once the page has hydrated.
  await waitForHydration(page)

  const revoke = page.getByRole('menuitem', { name: 'Revoke' })
  await expect(page.getByRole('button', { name: 'Revoke' })).toHaveCount(0)
  const menus = page.getByRole('button', { name: 'Actions', exact: true })
  await expect(menus.first()).toBeVisible()
  await menus.first().click()
  await expect(revoke).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(revoke).toHaveCount(0)

  // The page does not repeat the booking or tell how to change intake.
  await expect(page.getByText('Next booking')).toHaveCount(0)
  await expect(
    page.getByText('This instrument is not set up as a robot.'),
  ).toHaveCount(0)
})

test('a dataset with no imports says nothing about imports or lineage', async ({
  page,
}) => {
  await signIn(page)
  await open(page, '/datasets/00000000-0000-4000-8000-0000000003f7')

  await expect(page.getByText('Checks').first()).toBeVisible()
  await expect(page.getByText('No import yet')).toHaveCount(0)
  await expect(page.getByText('No lineage links yet')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Open all rows' })).toHaveCount(0)
})

test('links list what is linked, not every record in the project', async ({
  page,
}) => {
  await signIn(page)
  await open(page, '/experiments/00000000-0000-4000-8000-000000000350/notebook')
  await expect(
    page.getByRole('link', { name: 'Notebook', exact: true }),
  ).toBeVisible()
  await expect(page.getByText('Same project')).toHaveCount(0)
})

test('an instrument says how data arrives in one section', async ({ page }) => {
  await signIn(page)
  await open(page, '/instruments/00000000-0000-4000-8000-0000000003a9')

  const intake = page.getByRole('heading', { name: 'How data gets in' })
  await expect(intake).toBeVisible()
  // Live readings are a line inside it, not a second heading of their own.
  await expect(
    page.getByRole('heading', { name: 'Live readings' }),
  ).toHaveCount(0)
  await expect(page.getByText('Live readings').first()).toBeVisible()
})

test('a sample has one Properties list, not Properties and Sample details', async ({
  page,
}) => {
  await signIn(page)
  const id = await withAdminDb(async (client) => {
    const found = await client.query<{ id: string }>(
      "select id from api.records where kind = 'sample' and archived_at is null order by identifier limit 1",
    )
    return found.rows[0]?.id ?? ''
  })
  await open(page, `/samples/${id}`)

  await expect(page.getByRole('heading', { name: 'Properties' })).toHaveCount(1)
  await expect(
    page.getByRole('heading', { name: 'Sample details' }),
  ).toHaveCount(0)
})

test('the dataset rows grid writes big numbers the way the workspace says', async ({
  page,
}) => {
  await signIn(page)
  const datasetId = await withAdminDb(async (client) => {
    const found = await client.query<{ id: string }>(
      "select id from api.datasets where name = 'Sample measurements' limit 1",
    )
    return found.rows[0]?.id ?? ''
  })

  const setFormat = (format: 'decimal' | 'scientific') =>
    withAdminDb((client) =>
      client.query('update api.workspace_settings set number_format = $1', [
        format,
      ]),
    )

  const titre = page.getByRole('row', { name: /Capsid titre/ }).first()

  try {
    // Decimal: the number is grouped, not a run of twelve digits.
    await setFormat('decimal')
    await open(page, `/datasets/${datasetId}/rows`)
    await expect(titre).toContainText('4,600,000,000,000')
    await expect(titre).not.toContainText('4600000000000')

    // Scientific: the same value reads as a power of ten.
    await setFormat('scientific')
    await open(page, `/datasets/${datasetId}/rows`)
    await expect(titre).toContainText('4.6×10¹²')
    await expect(titre).not.toContainText('4600000000000')
  } finally {
    await setFormat('decimal')
  }
})
