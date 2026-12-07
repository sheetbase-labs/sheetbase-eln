import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createProject,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

test.setTimeout(150_000)
test.use({ viewport: { width: 1400, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

const ELISA_DATASET = '00000000-0000-4000-8000-000000000381'

const fileRow = (page: Page, name: string) =>
  page.getByRole('row').filter({ hasText: name })

async function storedFile(name: string) {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{
      status: string
      display_name: string
      title: string
      version: number
    }>(
      `select f.status, f.display_name, r.title, f.version
         from api.file_objects f join api.records r on r.id = f.record_id
        where f.display_name = $1 or r.title = $1`,
      [name],
    )

    return rows[0]
  })
}

test('a project file is uploaded, renamed, deleted and restored, and the database says so at each step', async ({
  page,
}) => {
  const project = await createProject(page, uniqueName('Files journey'))
  const projectId = project.split('/').pop() ?? ''
  const first = `${uniqueName('plate').replaceAll(' ', '-')}.csv`
  const second = first.replace('plate', 'renamed')

  await open(page, `/projects/${projectId}/files`)
  await expect(page.getByText('No files yet')).toBeVisible()

  await page.getByTestId('project-file-input').setInputFiles({
    name: first,
    mimeType: 'text/csv',
    buffer: Buffer.from('well,od\nA1,0.4\n'),
  })

  await expect(fileRow(page, first)).toBeVisible()
  await expect(page.getByText('1 file uploaded')).toBeVisible()
  expect(await storedFile(first)).toMatchObject({ status: 'active' })

  await page.getByRole('button', { name: `Actions for ${first}` }).click()
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  await page.getByLabel('File name').fill(second)
  await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click()
  await expect(fileRow(page, second)).toBeVisible()
  await expect(fileRow(page, first)).toHaveCount(0)

  expect(await storedFile(second)).toMatchObject({
    status: 'active',
    display_name: second,
    title: second,
  })

  await page.getByRole('button', { name: `Actions for ${second}` }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(page.getByText(`“${second}” deleted`)).toBeVisible()
  await expect(fileRow(page, second)).toHaveCount(0)
  expect(await storedFile(second)).toMatchObject({ status: 'deleted' })

  await page.getByRole('button', { name: 'Show deleted' }).click()
  await expect(fileRow(page, second)).toBeVisible()
  await fileRow(page, second).getByRole('button', { name: 'Restore' }).click()
  await expect(page.getByText(`“${second}” restored`)).toBeVisible()
  await expect(fileRow(page, second)).toHaveCount(0)
  expect(await storedFile(second)).toMatchObject({ status: 'active' })

  await page.getByRole('button', { name: 'Show files' }).click()
  await expect(fileRow(page, second)).toBeVisible()
})

async function placement(kind: string, id: string) {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ name: string }>(
      `select f.name from api.folder_items i join api.folders f on f.id = i.folder_id
        where i.object_kind = $1 and i.object_id = $2`,
      [kind, id],
    )

    return rows[0]?.name ?? null
  })
}

async function moveTo(page: Page, folder: string) {
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Destination folder' }).click()
  const picker = page.getByRole('dialog').last()
  await picker.getByRole('combobox', { name: 'Search folders' }).fill(folder)
  await picker.getByRole('option', { name: new RegExp(`${folder}$`) }).click()
  await dialog.getByRole('button', { name: 'Move', exact: true }).click()
  await expect(dialog).toBeHidden()
}

test('a sheet, a dataset and a pipeline are filed into a folder from their own pages and show in the project folder', async ({
  page,
}) => {
  const project = await createProject(page, uniqueName('Folders journey'))
  const projectId = project.split('/').pop() ?? ''
  const folder = uniqueName('Plates')

  await open(page, `/projects/${projectId}/files?view=folders`)
  await page.getByRole('button', { name: 'New folder' }).first().click()
  await page.getByRole('dialog').getByLabel('Name').fill(folder)
  await page.getByRole('button', { name: 'Add folder' }).click()
  await expect(
    page.getByRole('heading', { name: folder, exact: true }),
  ).toBeVisible()

  // A sheet of this project.
  await open(page, `/sheets/new?project=${projectId}`)
  await page.getByRole('button', { name: /create blank sheet/i }).click()
  await expect(page).toHaveURL(/\/sheets\/[0-9a-f-]{36}/)
  const sheetId = new URL(page.url()).pathname.split('/')[2] ?? ''
  await waitForHydration(page)
  expect(await placement('sheet_instance', sheetId)).toBeNull()
  await page.getByRole('button', { name: 'More sheet actions' }).click()
  await page.getByRole('menuitem', { name: 'Move to folder…' }).click()
  await moveTo(page, folder)
  await expect.poll(() => placement('sheet_instance', sheetId)).toBe(folder)

  // The folder lists it, and it can be taken out again from there.
  await open(page, `/projects/${projectId}/files?view=folders`)
  await page.getByRole('button', { name: new RegExp(`^${folder}`) }).click()
  const filed = page.locator('[data-folder-filed-items]')
  await expect(filed.getByText('Sheet', { exact: true })).toBeVisible()
  await filed.getByRole('button', { name: /^Move/ }).click()
  await moveTo(page, 'Unfiled')
  await expect.poll(() => placement('sheet_instance', sheetId)).toBeNull()

  // A pipeline has no project, so it can sit in any folder of the workspace.
  const pipelineId = await withAdminDb(async (db) => {
    const { rows } = await db.query<{ id: string }>(
      `select id from api.pipeline_definitions order by created_at limit 1`,
    )

    return rows[0]?.id ?? ''
  })

  await open(page, `/pipelines/${pipelineId}/steps`)
  await page.getByRole('button', { name: /^More for pipeline/ }).click()
  await page.getByRole('menuitem', { name: 'Move to folder…' }).click()
  await moveTo(page, folder)
  await expect
    .poll(() => placement('pipeline_definition', pipelineId))
    .toBe(folder)

  // A dataset of another project is filed in that project's folders.
  await open(page, `/datasets/${ELISA_DATASET}`)
  await page.getByRole('button', { name: 'More dataset actions' }).click()
  await page.getByRole('menuitem', { name: 'Move to folder…' }).click()
  await page.getByRole('button', { name: 'Destination folder' }).click()
  await page.getByRole('dialog').last().getByRole('option').nth(1).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Move', exact: true })
    .click()
  await expect.poll(() => placement('dataset', ELISA_DATASET)).not.toBeNull()

  // Put the shared fixtures back.
  await withAdminDb((db) =>
    db.query(`delete from api.folder_items where object_id in ($1, $2)`, [
      pipelineId,
      ELISA_DATASET,
    ]),
  )
})
