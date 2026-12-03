/**
 * The top bar's New button is context aware: its primary action makes the
 * natural item for the page behind it, the rest of the menu stays one click
 * away, and no page carries a second New button of its own. Each step asserts
 * what the button says and what it carries, not only that something opened.
 */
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

/** The workspace's panes, as the multiplex tests count them. */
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

  // The project page: the button names the item, and the page has no second
  // New button for it.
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

  // The click lands on the create form with the project chosen.
  await primary(page).click()
  await expect(page).toHaveURL(
    new RegExp(`/experiments/new\\?.*project=${projectId}`),
  )
  await expect(page.getByText(title).first()).toBeVisible({ timeout: 30_000 })

  // Leaving the project moves the button with the page: a list of another
  // kind makes that kind.
  await open(page, '/templates')
  await waitForHydration(page)
  await expect(primary(page)).toHaveText('New template')
})

test('on a list the New button makes that kind, in place, and the menu keeps the rest', async ({
  page,
}) => {
  // Shipments make theirs in a dialog on the page: the URL does not move.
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

  // Projects open their own dialog too.
  await open(page, '/projects')
  await waitForHydration(page)
  await expect(primary(page)).toHaveText('New project')
  await primary(page).click()
  await expect(page.getByRole('dialog', { name: 'New project' })).toBeVisible()
  await page.keyboard.press('Escape')

  // The other things to create are still in the menu beside it.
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

/**
 * Every list page: the New button opens that kind's create flow without a
 * single script error. A list that registered nothing, or a handler that threw,
 * would leave the click doing nothing or breaking the page.
 */
const LISTS: readonly [path: string, label: string][] = [
  ['/projects', 'New project'],
  ['/experiments', 'New experiment'],
  ['/samples', 'Register sample'],
  ['/materials', 'Receive lot'],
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
    await primary(page).click()

    // A dialog on the page, or the create form it navigated to.
    await expect(async () => {
      const dialog = await page.getByRole('dialog').count()

      expect(dialog > 0 || page.url() !== before, path).toBe(true)
    }).toPass({ timeout: 15_000 })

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
