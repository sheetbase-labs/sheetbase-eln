import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createProject,
  open,
  signIn,
  uniqueName,
  waitForHydration,
} from './helpers'

test.setTimeout(180_000)

test.use({ viewport: { width: 1400, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

const primary = (page: Page) => page.getByTestId('new-primary')

const panes = (page: Page) =>
  page
    .getByRole('region', { name: 'Workspace', exact: true })
    .locator('[data-workspace-pane]')

test('on a project the New button makes an experiment already in that project', async ({
  page,
}) => {
  const title = uniqueName('Context project')
  const path = await createProject(page, title)
  const projectId = path.split('/').pop() ?? ''

  await open(page, `${path}/experiments`)
  await waitForHydration(page)
  await expect(primary(page)).toHaveText('New experiment')
  await expect(primary(page)).toHaveAttribute(
    'href',
    new RegExp(`/experiments/new\\?.*project=${projectId}`),
  )
  await expect(
    page.getByRole('button', { name: 'New experiment' }),
  ).toHaveCount(1)

  await primary(page).click()
  await expect(page).toHaveURL(
    new RegExp(`/experiments/new\\?.*project=${projectId}`),
  )
  await expect(page.getByText(title).first()).toBeVisible({ timeout: 30_000 })

  await open(page, '/templates')
  await waitForHydration(page)
  await expect(primary(page)).toHaveText('New template')
})

test('on a list the New button makes that kind, in place, and the menu keeps the rest', async ({
  page,
}) => {
  await open(page, '/shipments')
  await waitForHydration(page)
  await expect(primary(page)).toHaveText('New shipment')
  await expect(page.getByRole('button', { name: 'New shipment' })).toHaveCount(
    1,
  )
  await primary(page).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page).toHaveURL(/\/shipments$/)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()

  await open(page, '/projects')
  await waitForHydration(page)
  await expect(primary(page)).toHaveText('New project')
  await primary(page).click()
  await expect(page.getByRole('dialog', { name: 'New project' })).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByTestId('new-primary').click({ button: 'right' })

  for (const name of ['Experiment', 'Sample', 'Project', 'Working sheet']) {
    await expect(page.getByRole('menuitem', { name })).toBeVisible()
  }

  await page.getByRole('menuitem', { name: 'Sample' }).click()

  await expect(page).toHaveURL(/\/samples/)
})

test('Alt-click on the New button opens its destination beside, in a pane', async ({
  page,
}) => {
  const path = await createProject(page, uniqueName('Pane project'))

  await open(page, `${path}/experiments`)
  await waitForHydration(page)
  await expect(panes(page)).toHaveCount(1)
  await primary(page).click({ modifiers: ['Alt'] })
  await expect(panes(page)).toHaveCount(2)
})

const LISTS: readonly [path: string, label: string][] = [
  ['/projects', 'New project'],
  ['/experiments', 'New experiment'],
  ['/samples', 'Register sample'],
  ['/materials', 'New material'],
  ['/instruments', 'New instrument'],
  ['/templates', 'New template'],
  ['/protocols', 'New protocol'],
  ['/pipelines', 'New pipeline'],
  ['/models', 'New model'],
  ['/reports', 'New report'],
  ['/plates', 'New plate run'],
  ['/shipments', 'New shipment'],
  ['/requests', 'New request'],
  ['/incidents', 'Report incident'],
  ['/analysis', 'New analysis'],
]

test('the New button opens its create flow on every list page without an error', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  for (const [path, label] of LISTS) {
    await open(page, path)
    await waitForHydration(page)
    await expect(primary(page), path).toHaveAttribute('aria-label', label)

    const before = page.url()

    // A click the instant the page hydrates can land before the top bar's
    // handler is attached, so press it again until something opens.
    await expect(async () => {
      const opened =
        (await page.getByRole('dialog').count()) > 0 || page.url() !== before

      if (!opened) await primary(page).click()
      await expect(async () => {
        const dialog = await page.getByRole('dialog').count()

        expect(dialog > 0 || page.url() !== before, path).toBe(true)
      }).toPass({ timeout: 3_000 })
    }).toPass({ timeout: 20_000 })

    expect(errors, path).toEqual([])
  }
})

test('the New button works from a record page of a kind with a list', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await open(page, '/pipelines')
  await waitForHydration(page)
  await page.getByRole('link', { name: /PL-/ }).first().click()
  await expect(page).toHaveURL(/\/pipelines\/[^/]+/)
  await expect(primary(page)).toHaveAttribute('aria-label', 'New pipeline')
  await primary(page).click()
  await expect(page.getByRole('dialog', { name: 'New pipeline' })).toBeVisible()
  expect(errors).toEqual([])
})

test('a page with nothing of its own to create offers the whole New menu', async ({
  page,
}) => {
  await open(page, '/inbox')
  await waitForHydration(page)
  await expect(primary(page)).toHaveAttribute('aria-label', 'New')
  await primary(page).click()
  await page.getByRole('menuitem', { name: 'Project', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'New project' })).toBeVisible()
})

/** Units and lists open their form beside the list; the others open a dialog. */
const SETTINGS: readonly [
  path: string,
  label: string,
  opens: 'complementary' | 'dialog',
][] = [
  ['/settings/lab/units', 'New unit', 'complementary'],
  ['/settings/lab/term-lists', 'New list', 'complementary'],
  ['/settings/workspace/clients', 'New client', 'dialog'],
  ['/settings/workspace/plugins', 'Add a plugin', 'dialog'],
]

test('a settings page adds from the New button, and gives it back on leaving', async ({
  page,
}) => {
  for (const [path, label, opens] of SETTINGS) {
    await open(page, path)
    await waitForHydration(page)
    await expect(primary(page), path).toHaveAttribute('aria-label', label)
    await expect(page.getByRole('button', { name: label })).toHaveCount(1)
    await primary(page).click()
    await expect(
      page.getByRole(opens).getByRole('heading').first(),
      path,
    ).toBeVisible()
  }

  await open(page, '/settings/workspace/general')
  await waitForHydration(page)
  await expect(primary(page)).toHaveAttribute('aria-label', 'New')
})
