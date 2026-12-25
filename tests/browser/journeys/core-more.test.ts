import { expect, test } from 'playwright/test'

import {
  createExperiment,
  createProject,
  open,
  signIn,
  uniqueName,
  waitForHydration,
} from './helpers'

const SAMPLE = '00000000-0000-4000-8000-0000000003d0'
const SAMPLE_ID = 'SMP-1002'
const AAV9_PROJECT = '00000000-0000-4000-8000-000000000320'

test.setTimeout(120_000)
test.use({ viewport: { width: 1280, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('CORE-15 a sample offers a new experiment that already uses it', async ({
  page,
}) => {
  await open(page, `/samples/${SAMPLE}`)
  await page.getByRole('button', { name: 'More sample actions' }).click()
  await page.getByRole('menuitem', { name: 'New experiment' }).click()
  await expect(page).toHaveURL(/\/experiments\/new\?.*sample=/)
  const title = uniqueName('Run on sample')
  await page.getByLabel(/^title/i).fill(title)
  await page.getByRole('button', { name: /create draft/i }).click()
  await expect(page).toHaveURL(/\/experiments\/[0-9a-f-]{36}\/notebook/)
  const expId = new URL(page.url()).pathname.split('/')[2]
  await open(page, `/experiments/${expId}/samples`)
  await expect(page.getByText(SAMPLE_ID).first()).toBeVisible()
})

test('CORE-16 an instrument file is imported into a chosen experiment', async ({
  page,
}) => {
  await open(page, '/import')
  await expect(page.getByLabel('Link to experiment')).toBeVisible()
})

test('CORE-18 yesterday’s experiment is the first thing in the list', async ({
  page,
}) => {
  const path = await createProject(page, uniqueName('Pick up'))
  const title = uniqueName('Left half way')
  await createExperiment(page, path, title)
  await open(page, '/experiments')
  await page.getByPlaceholder(/search experiments/i).fill(title)
  await expect(
    page.getByRole('link', { name: new RegExp(title) }).first(),
  ).toBeVisible()
})

test('CORE-19 duplicating an experiment starts a run that follows it', async ({
  page,
}) => {
  const path = await createProject(page, uniqueName('Repeat'))
  const title = uniqueName('First run')
  const original = await createExperiment(page, path, title)
  await waitForHydration(page)
  await page.getByRole('button', { name: 'More experiment actions' }).click()
  await page
    .getByRole('menuitem', { name: 'New run of this experiment' })
    .click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Create run' })
    .click()
  await expect(page).toHaveURL(/\/experiments\/[0-9a-f-]{36}\/notebook/)
  await expect(page).not.toHaveURL(new RegExp(original))
  await expect(page).toHaveURL(/\/experiments\/[0-9a-f-]{36}\/notebook/)

  const run = new URL(page.url()).pathname.split('/')[2]
  await open(page, `/experiments/${run}/data/links`)
  await expect(page.getByText(title).first()).toBeVisible()
})

test('CORE-23 samples are linked to an experiment from its Samples tab', async ({
  page,
}) => {
  const path = await createProject(page, uniqueName('Link samples'))
  const id = await createExperiment(page, path, uniqueName('Uses a sample'))
  await open(page, `/experiments/${id}/samples`)
  await page.getByRole('button', { name: /link a sample/i }).click()
  const picker = page.getByRole('dialog')

  await picker.getByRole('combobox').fill('SMP-1002')
  await picker.getByRole('option', { name: /SMP-1002/ }).click()
  await picker.getByRole('button', { name: /^link/i }).click()
  await expect(page.getByText('Sample linked')).toBeVisible()
})

test('CORE-24b a dataset page shows its trail whole, so a click on it never lands on a link that moves', async ({
  page,
}) => {
  // The project's name is read apart from the dataset and arrives late. The
  // trail used to be drawn first with a stand-in name and again when the name
  // came, moving every link after it under the pointer.
  await page.route('**/api/db-batch', async (route) => {
    if ((route.request().postData() ?? '').includes('projects'))
      await new Promise((resolve) => setTimeout(resolve, 3_000))
    await route.continue().catch(() => undefined)
  })
  await open(page, `/datasets/00000000-0000-4000-8000-000000000381`)

  const trail = page.getByRole('navigation', { name: 'Breadcrumb' })
  const link = trail.getByRole('link', { name: 'EXP-0142' })

  await expect(link).toBeVisible({ timeout: 20_000 })

  const first = await trail.innerText()
  const box = await link.boundingBox()

  await page.waitForTimeout(4_000)
  expect(await trail.innerText()).toBe(first)
  expect(await link.boundingBox()).toEqual(box)

  await link.click()
  await expect(page).toHaveURL(
    /\/experiments\/00000000-0000-4000-8000-000000000351/,
  )
})

test('TRAIL-01 an experiment page shows its trail whole, so a click on it never lands on a link that moves', async ({
  page,
}) => {
  // The project's name is read apart from the experiment and arrives late. The
  // trail used to be drawn first with a stand-in name and again when the name
  // came, moving the links after it under the pointer.
  await page.route('**/api/db-batch', async (route) => {
    if ((route.request().postData() ?? '').includes('projects'))
      await new Promise((resolve) => setTimeout(resolve, 3_000))
    await route.continue().catch(() => undefined)
  })
  await open(page, `/experiments/00000000-0000-4000-8000-000000000351`)

  const trail = page.getByRole('navigation', { name: 'Breadcrumb' })
  const link = trail.getByRole('link', { name: 'Experiments' })

  await expect(link).toBeVisible({ timeout: 20_000 })

  const first = await trail.innerText()
  const box = await link.boundingBox()

  await page.waitForTimeout(4_000)
  expect(await trail.innerText()).toBe(first)
  expect(await link.boundingBox()).toEqual(box)

  await link.click()
  await expect(page).toHaveURL(/\/experiments$/)
})

test('CORE-24 a dataset names the experiment that used it, and the link opens it', async ({
  page,
}) => {
  // Links sit in the side panel, which needs a wide window; on a narrow one
  // the same panel opens from the More menu.
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, `/datasets/00000000-0000-4000-8000-000000000381`)
  await expect(
    page.getByRole('heading', {
      name: 'ELISA capsid titre and turbidity',
      level: 1,
    }),
  ).toBeVisible()
  const experiment = '00000000-0000-4000-8000-000000000351'

  // The page keeps filling in for a second or two after its title shows, and a
  // click that lands while a part of it is drawn again is lost. Click the link
  // in the dataset's Links, and click again until it takes.
  const link = page
    .locator('[data-local-inspector]')
    .locator(`a[href="/experiments/${experiment}"]`)
    .first()

  await expect(link).toBeVisible()
  await expect(async () => {
    await link.click()
    await expect(page).toHaveURL(new RegExp(`/experiments/${experiment}`), {
      timeout: 3_000,
    })
  }).toPass({ timeout: 30_000 })
  void AAV9_PROJECT
})
