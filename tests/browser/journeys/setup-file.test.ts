import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createUser,
  createWorkspace,
  open,
  signIn,
  signInAs,
  uniqueName,
  withAdminDb,
} from './helpers'

test.setTimeout(180_000)
test.use({ viewport: { width: 1440, height: 1000 } })

interface SetupItem {
  key: string
  name?: string
  fields?: { name: string }[]
}

interface SetupFile {
  format: string
  formatVersion: number
  contents: Record<string, SetupItem[]>
}

// The picker is server-rendered and React takes it over while the page
// settles; a file chosen in that moment is lost, so choose again until the
// page has taken it.
async function chooseFile(page: Page, path: string) {
  const input = page.getByLabel('Setup file to read')

  await expect(async () => {
    await input.setInputFiles(path)
    await expect(
      page.getByRole('button', { name: 'Choose another file' }),
    ).toBeVisible({ timeout: 4_000 })
  }).toPass({ timeout: 60_000 })
}

const countIn = (workspaceId: string, sql: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<{ n: string }>(sql, [workspaceId])

    return Number(rows[0]?.n)
  })

test('a lab’s setup is exported, imported into an empty workspace, and importing it again changes nothing', async ({
  page,
}) => {
  // Export from the lab with the design data.
  await signIn(page)
  await open(page, '/settings/lab/setup-file')
  await expect(page.getByRole('heading', { name: 'Setup file' })).toBeVisible()

  const download = page.waitForEvent('download')

  await page.getByRole('button', { name: 'Download setup file' }).click()
  const file = await download

  expect(file.suggestedFilename()).toMatch(/-setup-\d{4}-\d{2}-\d{2}\.json$/)
  // A plain path: the test output folder is named after the test and holds
  // a curly apostrophe, which the file picker does not take.
  const path = join(tmpdir(), `setup-file-journey-${Date.now()}.json`)

  await file.saveAs(path)
  const setup = JSON.parse(await readFile(path, 'utf8')) as SetupFile

  expect(setup.format).toBe('sheetbase-setup')
  expect(setup.formatVersion).toBe(1)
  expect(setup.contents.recordTypes.length).toBeGreaterThan(5)
  expect(setup.contents.templates.length).toBeGreaterThan(0)
  expect(setup.contents.sheetLayouts.length).toBeGreaterThan(0)

  // Named by key, never by a database id; no people.
  const text = JSON.stringify(setup)

  expect(text).not.toContain('askedUserIds')
  expect(text).not.toContain('created_by_user_id')

  // An empty workspace of someone else.
  const owner = await createUser(uniqueName('Setup owner'))
  const target = await createWorkspace(owner, uniqueName('Empty lab'), {
    setUp: true,
  })

  const before = await countIn(
    target,
    `select count(*) n from api.sheet_definitions where workspace_id = $1`,
  )

  expect(before).toBe(0)
  await signInAs(page, owner)
  await open(page, '/settings/lab/setup-file')

  await chooseFile(page, path)
  const preview = page.getByRole('table', { name: 'Items in the setup file' })

  await expect(preview).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/items? will be added/)).toBeVisible()
  await expect(preview.getByText('New to your lab').first()).toBeVisible()
  await page.getByRole('button', { name: 'Import setup' }).click()
  await expect(page.getByText('What was imported')).toBeVisible({
    timeout: 60_000,
  })

  // The data is really there.
  const layouts = await countIn(
    target,
    `select count(*) n from api.sheet_definitions where workspace_id = $1`,
  )

  const templates = await countIn(
    target,
    `select count(*) n from api.notebook_templates where workspace_id = $1`,
  )

  const models = await countIn(
    target,
    `select count(*) n from api.record_models where workspace_id = $1`,
  )

  const pipelines = await countIn(
    target,
    `select count(*) n from api.pipeline_definitions where workspace_id = $1`,
  )

  expect(layouts).toBe(setup.contents.sheetLayouts.length)
  expect(templates).toBe(setup.contents.templates.length)
  expect(models).toBeGreaterThan(5)
  expect(pipelines).toBeGreaterThan(0)

  const cellBank = await withAdminDb((db) =>
    db.query<{ n: string }>(
      `select jsonb_array_length(v.definition->'fields') n
         from api.record_model_versions v join api.record_models m on m.id = v.model_id
        where m.workspace_id = $1 and m.key = 'cell_bank'`,
      [target],
    ),
  )

  expect(Number(cellBank.rows[0]?.n)).toBe(
    setup.contents.recordTypes.find((type) => type.key === 'cell_bank')?.fields
      ?.length,
  )

  // Nothing of the lab's data came with it.
  expect(
    await countIn(
      target,
      `select count(*) n from api.records where workspace_id = $1`,
    ),
  ).toBe(0)

  // Importing the same file again creates nothing new.
  await open(page, '/settings/lab/setup-file')
  await chooseFile(page, path)
  await expect(page.getByText(/\d+ already match/)).toBeVisible({
    timeout: 30_000,
  })

  // Layouts, templates and workflows are the same now; record types wait to
  // be published, and a pipeline that needs a Python runtime can't be added.
  const matching = Number(
    (await page.getByText(/\d+ already match/).innerText()).match(
      /(\d+) already match/,
    )?.[1],
  )

  expect(matching).toBeGreaterThanOrEqual(layouts + templates)
  await expect(page.getByText('Waiting to be published').first()).toBeVisible()

  expect(
    await countIn(
      target,
      `select count(*) n from api.sheet_definitions where workspace_id = $1`,
    ),
  ).toBe(layouts)
})
