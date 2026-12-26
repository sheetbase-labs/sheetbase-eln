import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { PHONE } from '../phone/phone'
import {
  open,
  pickRecord,
  signIn,
  signInAsNewPerson,
  uniqueName,
  withAdminDb,
} from './helpers'

test.setTimeout(240_000)

/** The Ambr 250 daily readings: 84 rows, 14 of them below 2.5 glucose. */
const READINGS = 'DS-0298'

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

const rail = (page: Page) =>
  page.getByRole('navigation', { name: 'Steps', exact: true })

async function newPipeline(page: Page, name: string): Promise<string> {
  await open(page, '/pipelines')
  await page.getByTestId('new-primary').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/^name/i).fill(name)
  await dialog.getByRole('button', { name: 'Create pipeline' }).click()
  await expect(page).toHaveURL(/\/pipelines\/[0-9a-f-]{36}\/steps$/)

  return new URL(page.url()).pathname.split('/')[2] ?? ''
}

async function addStep(page: Page, kind: RegExp) {
  await page.getByRole('button', { name: 'Add step' }).click()
  await page.getByRole('menuitem', { name: kind }).click()
}

async function keepLowGlucose(page: Page) {
  await pickRecord(
    page,
    page.getByRole('button', { name: 'Dataset for input 1' }),
    new RegExp(READINGS),
  )
  await expect(page.getByText('84 rows').first()).toBeVisible()

  await addStep(page, /^Filter rows/)
  await page.getByLabel('Column of condition 1').selectOption('glucose')
  await page.getByLabel('Operator of condition 1').selectOption('lt')
  await page.getByLabel('Value of condition 1').fill('2.5')
  await expect(page.getByText('14 rows').first()).toBeVisible()
  await expect(page.getByText('70 left out')).toBeVisible()
}

interface SavedVersion {
  lifecycle: string
  configuration: {
    inputs: { name: string; datasetId?: string }[]
    steps: { kind: string; ask?: { question?: string } }[]
    output: { mode: string; datasetName?: string }
  }
}

const versions = (id: string) =>
  withAdminDb(async (db) => {
    const found = await db.query<SavedVersion>(
      'select lifecycle, configuration from api.pipeline_definition_versions where definition_id = $1',
      [id],
    )

    return found.rows
  })

test('SETUP-01 a pipeline set up from nothing asks a person, then keeps its rows', async ({
  page,
}) => {
  const name = uniqueName('Low glucose')
  const kept = uniqueName('Low glucose readings')
  const question = 'Are these vessels safe to keep feeding?'

  const id = await newPipeline(page, name)

  await keepLowGlucose(page)

  await addStep(page, /^Ask a person/)
  await page.getByLabel('Question').fill(question)
  await expect(
    page.getByRole('button', { name: 'Person to ask' }),
  ).toContainText('Gareth')

  await rail(page)
    .getByRole('button', { name: /Keep the result/ })
    .click()
  await page.getByLabel('Output mode').selectOption('create')
  await page.getByLabel('Dataset name', { exact: true }).fill(kept)
  await page
    .getByRole('button', { name: 'Use the result’s 10 columns' })
    .click()
  await expect(page.getByText('All 10 result columns fit')).toBeVisible()

  // A try goes as far as the question.
  await page.getByRole('button', { name: 'Try the draft' }).click()
  await expect(page.getByLabel('Try result')).toContainText(
    '14 rows reach the question',
  )

  // Leaving before saving loses nothing.
  await page.reload()
  await expect(page.getByText('Unsaved changes')).toBeVisible()
  expect(await versions(id)).toEqual([])

  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Draft version created').first()).toBeVisible()
  await expect(page.getByText('Unsaved changes')).toHaveCount(0)

  const [draft] = await versions(id)

  expect(draft.lifecycle).toBe('draft')
  expect(draft.configuration.inputs[0].datasetId).toBeTruthy()
  expect(draft.configuration.steps.map((step) => step.kind)).toEqual([
    'filter',
    'ask',
  ])
  expect(draft.configuration.steps[1].ask?.question).toBe(question)

  await page.getByRole('button', { name: /^Publish v1/ }).click()
  const publish = page.getByRole('dialog')
  await publish.getByRole('textbox').fill('First version')
  await publish.getByRole('button', { name: 'Ask for approval' }).click()
  await expect(
    page.getByRole('button', { name: 'Waiting for approval' }),
  ).toBeVisible()

  // Another owner approves it.
  await signInAsNewPerson(page, 'Pipeline approver')
  await open(page, `/pipelines/${id}/steps`)
  await page.getByRole('button', { name: 'Review request' }).click()
  await page.getByRole('button', { name: /^Approve and publish/ }).click()
  const approve = page.getByRole('dialog')
  await approve.getByRole('textbox').fill('Checked')
  await approve.getByRole('button', { name: /^Approve and publish/ }).click()
  await expect
    .poll(async () => (await versions(id)).map((v) => v.lifecycle))
    .toEqual(['published'])
  await signIn(page)
  await open(page, `/pipelines/${id}/steps`)

  // The usual dataset is already chosen, so a run needs nothing filled in.
  await page.getByRole('button', { name: 'Run now' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^Run/ }).click()
  await expect(page).toHaveURL(/runs\/[0-9a-f-]{36}/)
  const prompt = page.getByLabel('Waiting prompt')
  await expect(prompt).toContainText(question, { timeout: 60_000 })
  await prompt.getByRole('textbox', { name: 'Reason' }).fill('Safe to feed')
  await page.getByRole('button', { name: 'Confirm and continue' }).click()
  await expect(page.getByText('Succeeded').first()).toBeVisible({
    timeout: 20_000,
  })

  const rows = await withAdminDb(async (db) => {
    const found = await db.query<{ n: string }>(
      `select count(*)::text as n
         from api.dataset_rows r join api.datasets d on d.id = r.dataset_id
        where d.name = $1`,
      [kept],
    )

    return found.rows[0]?.n
  })

  expect(rows).toBe('14')
})

test.describe('on a phone', () => {
  test.use(PHONE)

  test('SETUP-02 a pipeline is set up and tried on a phone', async ({
    page,
  }) => {
    const id = await newPipeline(page, uniqueName('Phone pipeline'))

    await keepLowGlucose(page)
    await page.getByRole('button', { name: 'Try the draft' }).click()
    await expect(page.getByLabel('Try result')).toContainText('14 rows')

    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect.poll(async () => (await versions(id)).length).toBe(1)

    // Saving what was tried doesn't make the try out of date.
    await expect(page.getByText(/You changed the draft/)).toHaveCount(0)

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    )

    expect(overflow).toBeLessThanOrEqual(0)
  })
})
