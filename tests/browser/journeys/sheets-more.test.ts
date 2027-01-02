import { expect, test } from 'playwright/test'

import type { Page } from 'playwright/test'

import {
  createProject,
  createPublishedModel,
  createUser,
  open,
  pickRecord,
  signIn,
  signInAs,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

const DESIGN_WORKSPACE = '00000000-0000-4000-8000-000000000300'
const DESIGN_USER = '00000000-0000-4000-8000-000000000310'

test.setTimeout(60_000)
test.use({ viewport: { width: 1280, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

function table(column = 'Titre'): string {
  return `Sample\tWell\t${column}\nSMP-1\tA1\t5.2\nSMP-2\tA2\t4.8\nSMP-3\tA3\t6.1\n`
}

async function sheetFromPaste(
  page: Page,
  column = 'Titre',
): Promise<{ sheet: string; projectId: string }> {
  const project = await createProject(page, uniqueName('Scratch'))
  const projectId = project.split('/').pop() ?? ''
  await open(page, `/sheets/new?project=${projectId}`)
  await page.getByRole('radio', { name: /Paste a table/ }).click()
  await page.getByRole('button', { name: 'Create sheet and paste' }).click()
  await expect(page).toHaveURL(/\/sheets\/[0-9a-f-]{36}/)
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Pasted data').fill(table(column))
  await expect(
    dialog.getByText(
      new RegExp(`3 rows in 3 columns: Sample, Well, ${column}`),
    ),
  ).toBeVisible()
  await dialog.getByRole('button', { name: 'Add to sheet' }).click()
  await expect(
    page.getByText('Pasted 3 rows into 3 new local columns.'),
  ).toBeVisible()
  return { sheet: new URL(page.url()).pathname, projectId }
}

async function showDetails(page: Page) {
  await page.getByRole('button', { name: 'More sheet tools' }).click()
  await page.getByRole('menuitem', { name: 'Details' }).click()
}

async function openReuse(page: Page) {
  await page.getByRole('button', { name: 'More sheet tools' }).click()
  await page
    .getByRole('menuitem', { name: 'Reuse or link this sheet…' })
    .click()
}

async function columnMenu(page: Page, column: string, entry: string) {
  await page
    .getByRole('columnheader', { name: new RegExp(column) })
    .click({ button: 'right' })
  await page
    .getByRole('menu', { name: new RegExp(`${column} column menu`) })
    .getByRole('button', { name: entry })
    .click()
}

test('DATA-08 a pasted table becomes local columns in a new sheet', async ({
  page,
}) => {
  const { sheet } = await sheetFromPaste(page)
  await waitForHydration(page)
  await page.reload()
  await expect(page).toHaveURL(new RegExp(sheet))
  await page.getByRole('button', { name: 'More sheet tools' }).click()
  await expect(
    page.getByRole('menuitem', { name: 'Paste data…' }),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('columnheader', { name: /Titre/ })).toBeVisible()
})

test('DATA-10 a local column is promoted into a dataset when a steward approves it', async ({
  page,
}) => {
  const model = uniqueName('Titre readings')
  await createPublishedModel(model)
  const column = `Titre${Date.now().toString(36)}`
  const { sheet, projectId } = await sheetFromPaste(page, column)
  await columnMenu(page, column, 'Add to dataset…')
  const dialog = page.getByRole('dialog')
  await pickRecord(
    page,
    dialog.getByRole('button', { name: /^Dataset structure/ }),
    model,
  )
  await dialog.getByLabel('Reason').fill('Titre belongs with the ELISA model.')
  await dialog.getByRole('button', { name: 'Request to add' }).click()
  await expect(page.getByTestId('column-promotions')).toContainText(
    'Awaiting approval',
  )

  const steward = await createUser('Journey Steward')
  await withAdminDb((db) =>
    db.query(
      `insert into api.workspace_memberships(workspace_id, user_id, role) values ($1, $2, 'steward')`,
      [DESIGN_WORKSPACE, steward.id],
    ),
  )

  await withAdminDb((db) =>
    db.query(
      `insert into api.project_access(workspace_id, project_id, user_id, access_level, can_view, can_edit, can_review, can_manage, granted_by_user_id) values ($1, $2, $3, 'editor', true, true, true, false, $4)`,
      [DESIGN_WORKSPACE, projectId, steward.id, DESIGN_USER],
    ),
  )
  await signInAs(page, steward)
  await open(page, sheet)
  const panel = page.getByTestId('column-promotions')
  await panel.getByRole('button', { name: 'Approve' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Approve', exact: true })
    .click()
  await expect(panel).toContainText('Approved')

  await signIn(page)
  await open(page, sheet)
  await page
    .getByTestId('column-promotions')
    .getByRole('button', { name: 'Add to dataset' })
    .click()
  await expect(page).toHaveURL(/\/datasets\/[0-9a-f-]{36}/)
})

test('DATA-11 a sheet with local columns only is told how to keep its data', async ({
  page,
}) => {
  await sheetFromPaste(page)
  await openReuse(page)
  await page.getByRole('button', { name: 'More options' }).click()
  await page
    .getByLabel('Name for the dataset')
    .fill(uniqueName('Kept readings'))
  await page.getByRole('button', { name: 'Check first' }).last().click()

  await expect(page.getByRole('alert')).toContainText(
    'add a column to a dataset',
  )
})

test('DATA-12 a sheet with no reference column is told why it cannot become a definition', async ({
  page,
}) => {
  await sheetFromPaste(page)
  await openReuse(page)
  await page.getByRole('button', { name: 'More options' }).click()
  await page
    .getByLabel('Template code')
    .fill(`journey_${Date.now().toString(36)}`)
  await page.getByLabel('Template name').fill(uniqueName('Plate layout'))
  await page.getByRole('button', { name: 'Save template as draft' }).click()
  await expect(page.getByRole('alert')).toContainText(
    'add a column to a dataset',
  )
})

test('DATA-24 a yes or no column is added from the form, ticked, and keeps its value', async ({
  page,
}) => {
  const { sheet } = await sheetFromPaste(page)
  await waitForHydration(page)
  await page.getByRole('button', { name: 'More sheet tools' }).click()
  await page.getByRole('menuitem', { name: 'New column…' }).click()
  await page.getByLabel('New column', { exact: true }).fill('Passed')
  await page
    .getByLabel('New column type', { exact: true })
    .selectOption({ label: 'Yes or no' })
  await page.getByRole('button', { name: 'Add column', exact: true }).click()

  const boxes = page.getByRole('checkbox', { name: /^Passed/ })
  await expect(boxes).toHaveCount(3)

  const stored = () =>
    withAdminDb(async (db) => {
      const { rows } = await db.query<{
        state: {
          localFields: { label: string; fieldId: string; logicalType: string }[]
          localValues: Record<string, Record<string, string | boolean | null>>
        }
      }>('select state from api.sheet_instances where id = $1', [
        sheet.split('/').pop(),
      ])

      const { localFields, localValues } = rows[0].state
      const field = localFields.find((item) => item.label === 'Passed')

      return {
        type: field?.logicalType,
        values: Object.values(localValues)
          .map((row) => row[field?.fieldId ?? ''])
          .filter((value) => value !== undefined && value !== null),
      }
    })

  await boxes.first().click()
  await expect(boxes.first()).toBeChecked()
  await expect.poll(stored).toEqual({ type: 'boolean', values: [true] })
  await page.reload()
  await expect(boxes.first()).toBeChecked()
  await expect(boxes.nth(1)).not.toBeChecked()

  await waitForHydration(page)
  await boxes.first().click()
  await expect(boxes.first()).not.toBeChecked()
  await expect.poll(stored).toEqual({ type: 'boolean', values: [false] })
  await page.reload()
  await expect(boxes.first()).toHaveAccessibleName('Passed')
  await expect(boxes.first()).not.toBeChecked()
})
