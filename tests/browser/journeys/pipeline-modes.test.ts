import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { open, signIn, uniqueName, withAdminDb } from './helpers'

test.setTimeout(180_000)
test.use({ viewport: { width: 1440, height: 1000 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

async function newPipeline(page: Page, name: string): Promise<string> {
  await open(page, '/pipelines')
  await page.getByRole('button', { name: 'New pipeline' }).click()
  const dialog = page.getByRole('dialog')
  await dialog
    .getByLabel(/^short name for the api/i)
    .fill(`modes_${Date.now().toString(36)}`)
  await dialog.getByLabel(/^name/i).fill(name)
  await dialog.getByRole('button', { name: 'Create pipeline' }).click()
  await expect(page).toHaveURL(/\/pipelines\/[0-9a-f-]{36}(\/steps)?$/)

  return new URL(page.url()).pathname.split('/')[2] ?? ''
}

const withVersion = (id: string, configuration: object) =>
  withAdminDb((db) =>
    db.query(
      `insert into api.pipeline_definition_versions (definition_id, workspace_id, version, lifecycle, configuration)
       select id, workspace_id, 1, 'draft', $2::jsonb from api.pipeline_definitions where id = $1`,
      [id, JSON.stringify(configuration)],
    ),
  )

const config = (mode: string, extra: object = {}) => ({
  configVersion: 2,
  mode,
  parameters: [],
  inputs: [{ name: 'source', required: true }],
  steps: [
    { name: 'lims', kind: 'sql', statement: 'SELECT * FROM source' },
    { name: 'yield_pct', kind: 'sql', statement: 'SELECT * FROM previous' },
  ],
  output: { mode: 'none', datasetLabel: 'out' },
  ...extra,
})

test('Convert to Standard closes the action menu behind it, and a converted-to-Advanced file shows its outline', async ({
  page,
}) => {
  const simple = await newPipeline(page, uniqueName('Modes simple'))

  await withAdminDb(async (db) => {
    const dataset = await db.query<{ id: string }>(
      'select id from api.datasets limit 1',
    )

    await withVersion(
      simple,
      config('simple', {
        recipe: {
          when: { datasetId: dataset.rows[0]?.id },
          join: 'and',
          conditions: [],
          actions: [],
        },
      }),
    )
  })

  await open(page, `/pipelines/${simple}/steps`)
  await page.getByRole('button', { name: 'and…' }).click()
  await expect(page.getByPlaceholder('Find an action')).toBeVisible()
  await page.getByRole('button', { name: /^Convert/ }).click()

  const dialog = page.getByRole('dialog', { name: 'Convert to Standard?' })

  await expect(dialog).toBeVisible()
  await expect(page.getByPlaceholder('Find an action')).toHaveCount(0)

  const standard = await newPipeline(page, uniqueName('Modes advanced'))

  await withVersion(standard, config('standard'))
  await open(page, `/pipelines/${standard}/steps`)
  await page.getByRole('button', { name: /More for pipeline/ }).click()
  await page.getByRole('menuitem', { name: /Convert to Advanced/ }).click()
  await page.getByRole('button', { name: 'Convert to Advanced' }).click()

  const rail = page.getByRole('complementary', { name: 'Problems and source' })

  await expect(rail.getByRole('heading', { name: 'Outline' })).toBeVisible({
    timeout: 30_000,
  })
  await expect(rail.getByRole('button', { name: 'Steps' })).toBeVisible()
  await expect(rail.getByText('lims')).toBeVisible()
  await expect(rail.getByText('yield_pct')).toBeVisible()
  await rail
    .getByRole('button', { name: /Go to line/ })
    .first()
    .click()
  await expect(page.getByRole('button', { name: 'Validate' })).toBeVisible()
})
