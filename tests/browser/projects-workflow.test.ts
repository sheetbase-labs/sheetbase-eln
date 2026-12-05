import { randomUUID } from 'node:crypto'
import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'
import { signInAsDesignUser } from '../visual/sign-in'
import { waitForHydration } from './journeys/helpers'

config({ path: ['.env.local', '.env'] })

test('new project is created from the list and the list stays usable', async ({
  page,
}) => {
  const project = {
    id: '68000000-0000-4000-8000-000000000099',
    workspace_id: '00000000-0000-4000-8000-000000000002',
    key: 'workflow-project',
    title: 'Workflow project',
    status: 'active',
    created_at: '2026-09-07T10:00:00Z',
    updated_at: '2026-09-07T10:00:00Z',
    archived_at: null,
    record_count: 0,
    experiment_count: 0,
    last_activity_at: null,
  }
  let created = false
  await signInAsDesignUser(page, '00000000-0000-4000-8000-000000000310')
  await page.route('**/api/db/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    let body: unknown = []
    if (path.endsWith('/rpc/create_project')) {
      created = true
      body = project
    } else if (path.endsWith('/rpc/project_list_summary'))
      body = created ? [project] : []
    else if (path.endsWith('/projects')) body = [project]
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    })
  })

  await page.setViewportSize({ width: 1800, height: 900 })
  await page.goto('/projects')

  await waitForHydration(page)
  await page
    .getByRole('button', { name: 'New project', exact: true })
    .first()
    .click()

  const dialog = page.getByRole('dialog', { name: 'New project' })
  await dialog
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill(project.title)
  await page
    .getByRole('button', { name: 'Create project', exact: true })
    .click()

  await expect(dialog).not.toBeVisible()
  await expect(
    page.getByText(`Project “${project.title}” created`),
  ).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}$`))
  expect(new URL(page.url()).searchParams.get('new')).toBeNull()

  await page
    .getByRole('navigation', { name: 'Main', exact: true })
    .getByRole('link', { name: 'Projects', exact: true })
    .click()
  await expect(page).toHaveURL(/\/projects$/)
  await expect(
    page.getByRole('heading', { name: 'Projects', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: project.title, exact: true }),
  ).toBeVisible()

  const stage = page.getByRole('columnheader', { name: 'Stage', exact: true })
  const shownBefore = (await stage.count()) > 0
  const flipStage = async () => {
    const item = page.getByRole('menuitem', { name: 'Stage', exact: true })
    if (!(await item.isVisible())) {
      await page.getByRole('button', { name: 'Fields', exact: true }).click()
    }
    await item.click()
  }
  await flipStage()
  await expect(stage).toHaveCount(shownBefore ? 0 : 1)
  await flipStage()
  await expect(stage).toHaveCount(shownBefore ? 1 : 0)
  await page.keyboard.press('Escape')
  await page

    .getByRole('navigation', { name: 'Main', exact: true })
    .getByRole('link', { name: 'Projects', exact: true })
    .click()
  await expect(page).toHaveURL(/\/projects$/)
  await expect(
    page.getByRole('heading', { name: 'Projects', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: project.title, exact: true }),
  ).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })

  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(390)
  const search = page.getByRole('searchbox', { name: 'Search projects' })
  await expect(search).toBeVisible()

  await expect(
    page.getByRole('link', { name: new RegExp(project.title) }),
  ).toBeVisible()

  const searchBox = await search.boundingBox()
  const sortBox = await page
    .getByRole('button', { name: /^Sort/ })
    .boundingBox()
  if (!searchBox || !sortBox) throw new Error('Phone toolbar did not render')
  expect(searchBox.width).toBeGreaterThan(sortBox.width)
  expect(searchBox.x + searchBox.width).toBeLessThanOrEqual(390)
})

test.describe('native project activity', () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  })

  test('shows the current readable identity of the newest record event', async ({
    page,
  }) => {
    const projectTitle = `Activity project ${randomUUID()}`
    const recordTitle = `Activity proof ${randomUUID()}`
    let projectId: string | undefined
    try {
      await signInAsDesignUser(page, '00000000-0000-4000-8000-000000000310')
      await page.goto('/projects')

      await waitForHydration(page)
      await page
        .getByRole('button', { name: 'New project', exact: true })
        .first()
        .click()
      const dialog = page.getByRole('dialog', { name: 'New project' })
      await dialog
        .getByRole('textbox', { name: 'Name', exact: true })
        .fill(projectTitle)
      const creating = page.waitForResponse(
        (result) =>
          result.url().includes('/api/db/rpc/create_project') &&
          result.request().method() === 'POST',
      )
      await page
        .getByRole('button', { name: 'Create project', exact: true })
        .click()
      const project: { id: string } = await (await creating).json()
      projectId = project.id
      await expect(dialog).not.toBeVisible()

      await page.goto(`/experiments/new?project=${projectId}`)

      await expect(
        page.locator('button[data-slot="picker-select"]').first(),
      ).toBeEnabled()
      const titleField = page.getByRole('textbox', { name: /^Title/ })
      await titleField.fill(recordTitle)
      await expect(titleField).toHaveValue(recordTitle)
      const writing = page.waitForResponse(
        (result) =>
          result.url().includes('/api/db/rpc/create_record_with_blocks') &&
          result.request().method() === 'POST',
      )
      await page.getByRole('button', { name: 'Create draft' }).click()
      const created: { record: { id: string } } = await (await writing).json()
      const identity = await page.evaluate(async (id) => {
        const response = await fetch(
          `/api/db/records?id=eq.${id}&select=identifier,title`,
        )
        if (!response.ok) throw new Error('Native record read failed')
        return (await response.json())[0]
      }, created.record.id)
      expect(identity.title).toBe(recordTitle)
      await page.goto('/projects')

      await page
        .getByRole('row', { name: new RegExp(projectTitle) })
        .first()
        .click()
      await expect(
        page.getByText(`${identity.identifier} · ${recordTitle}`).first(),
      ).toBeVisible()
      await page.screenshot({
        path: '.amp/in/artifacts/proj01-integrated-activity.png',
      })
    } finally {
      if (projectId) {
        const database = new Client({
          connectionString: process.env.MIGRATION_DATABASE_URL,
        })
        await database.connect()
        try {
          await database.query(
            'DELETE FROM api.projects WHERE id=$1 AND title LIKE $2',
            [projectId, `${projectTitle}%`],
          )
        } finally {
          await database.end()
        }
      }
    }
  })
})
