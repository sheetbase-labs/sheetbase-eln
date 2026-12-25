import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createPublishedModel,
  open,
  signIn,
  uniqueName,
  withAdminDb,
} from './helpers'

test.setTimeout(180_000)

test.use({ viewport: { width: 1440, height: 1000 } })

const WORKSPACE = '00000000-0000-4000-8000-000000000300'

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

async function choices(label: string) {
  return withAdminDb(
    async (db) =>
      (
        await db.query<{
          label: string
          lifecycle: string
          display_order: number
        }>(
          `select o.label, o.lifecycle, o.display_order
           from api.model_field_options o
           join api.record_field_definitions d on d.id = o.definition_id
          where d.workspace_id = $1 and d.label = $2
          order by o.display_order, o.label`,
          [WORKSPACE, label],
        )
      ).rows,
  )
}

test('GAP-15 choices on a built-in kind can be added, renamed, reordered and retired after the field exists', async ({
  page,
}) => {
  const label = uniqueName('Condition')

  await open(page, '/models/sample/fields')
  await page.getByRole('button', { name: 'Add field' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill(label)
  await dialog.getByLabel('Type').selectOption('Choice')
  await dialog.getByLabel('Choices').fill('Fresh\nFrozen')
  await dialog.getByRole('button', { name: 'Add field' }).click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(async () => (await choices(label)).map((c) => c.label))
    .toEqual(['Fresh', 'Frozen'])

  // The new field is selected: its choices are managed in the inspector.
  const panel = page.getByRole('complementary', { name: 'Field details' })
  await expect(panel.getByRole('list', { name: 'Choices' })).toBeVisible()

  await panel.getByLabel('New choice').fill('Thawed')
  await panel.getByRole('button', { name: 'Add', exact: true }).click()
  await expect
    .poll(async () => (await choices(label)).map((c) => c.label))
    .toEqual(['Fresh', 'Frozen', 'Thawed'])

  const frozen = panel.getByLabel('Name of choice Frozen')
  await frozen.fill('Deep frozen')
  await frozen.press('Enter')
  await expect
    .poll(async () => (await choices(label)).map((c) => c.label))
    .toEqual(['Fresh', 'Deep frozen', 'Thawed'])

  await panel.getByRole('button', { name: 'Move Thawed up' }).click()
  await expect
    .poll(async () => (await choices(label)).map((c) => c.label))
    .toEqual(['Fresh', 'Thawed', 'Deep frozen'])

  await panel.getByRole('button', { name: 'Retire Fresh' }).click()
  await expect
    .poll(
      async () =>
        (await choices(label)).find((c) => c.label === 'Fresh')?.lifecycle,
    )
    .toBe('retired')
  await expect(panel.getByLabel('Name of choice Fresh')).toHaveCount(0)
  await expect(panel.getByText('No longer offered: Fresh')).toBeVisible()
})

async function ruleRow(name: string) {
  return withAdminDb(async (db) =>
    (
      await db.query<{
        name: string
        effect: string
        message: string
        condition: { field: string; op: string; value: number }
      }>(
        `select name, effect, message, condition from api.model_rules
          where workspace_id = $1 and model_key = 'cell_bank' and name = $2`,
        [WORKSPACE, name],
      )
    ).rows.at(0),
  )
}

test('GAP-16 a model rule can be edited, not just added and removed', async ({
  page,
}) => {
  const name = uniqueName('Passage cap')

  await open(page, '/models/cell_bank/rules')
  await page.getByRole('button', { name: 'Add rule' }).click()

  const form = page.getByRole('dialog')

  await form.getByLabel('Rule name').fill(name)
  await page.getByLabel('Rule value').fill('30')
  await page.getByLabel('Rule message').fill('Passage is high')
  await form.getByRole('checkbox').first().check()
  await form.getByRole('button', { name: 'Add rule' }).click()
  await expect(form).toHaveCount(0)
  await expect
    .poll(async () => (await ruleRow(name))?.message)
    .toBe('Passage is high')

  await page
    .getByRole('row', { name: new RegExp(name) })
    .getByRole('button', { name: `Actions for ${name}` })
    .click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await expect(
    page.getByRole('heading', { name: `Edit ${name}` }),
  ).toBeVisible()
  await expect(page.getByLabel('Rule value')).toHaveValue('30')
  await page.getByLabel('Rule value').fill('25')
  await page.getByLabel('Rule message').fill('Passage is over 25')
  await page.getByLabel('Rule effect').selectOption('block')
  await page.getByRole('button', { name: 'Save rule' }).click()

  await expect
    .poll(async () => {
      const row = await ruleRow(name)

      return row && [row.effect, row.message, row.condition.value]
    })
    .toEqual(['block', 'Passage is over 25', 25])
  // Still one rule with that name, and the form is out of the way.
  await expect(page.getByRole('row', { name: new RegExp(name) })).toHaveCount(1)
  await expect(form).toHaveCount(0)
})

async function retireAndRestore(
  page: Page,
  noun: string,
  state: () => Promise<string | undefined>,
) {
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: `Retire ${noun}` }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: `Retire ${noun}` })
    .click()
  await expect.poll(state).toBe('retired')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: `Restore ${noun}` }).click()
  await expect.poll(state).toBe('active')
}

test('GAP-17 a measurement table is retired and brought back from its More menu', async ({
  page,
}) => {
  const name = uniqueName('Retire me')

  await createPublishedModel(name)

  const id = await withAdminDb(
    async (db) =>
      (
        await db.query<{ id: string }>(
          'select id from api.dataset_schema_definitions where name = $1',
          [name],
        )
      ).rows[0]?.id,
  )

  await open(page, `/models/${id}/fields`)
  await expect(page.getByRole('heading', { name })).toBeVisible()
  await retireAndRestore(page, 'measurement table', () =>
    withAdminDb(
      async (db) =>
        (
          await db.query<{ lifecycle: string }>(
            'select lifecycle from api.dataset_schema_definitions where id = $1',
            [id],
          )
        ).rows[0]?.lifecycle,
    ),
  )
})

test('GAP-17 a sheet layout is retired and brought back from its More menu', async ({
  page,
}) => {
  const id = '00000000-0000-4000-8000-000000000801'

  await open(page, `/sheet-definitions/${id}`)
  await retireAndRestore(page, 'sheet layout', () =>
    withAdminDb(
      async (db) =>
        (
          await db.query<{ lifecycle: string }>(
            'select lifecycle from api.sheet_definitions where id = $1',
            [id],
          )
        ).rows[0]?.lifecycle,
    ),
  )
})

test('GAP-17 a published pipeline version is retired from the pipeline history', async ({
  page,
}) => {
  const name = uniqueName('Retire version')

  await open(page, '/pipelines')
  await page.getByRole('button', { name: 'New pipeline' }).click()
  const dialog = page.getByRole('dialog')
  await dialog
    .getByLabel(/^short name for the api/i)
    .fill(`retire_${Date.now().toString(36)}`)
  await dialog.getByLabel(/^name/i).fill(name)
  await dialog.getByRole('button', { name: 'Create pipeline' }).click()
  await expect(page).toHaveURL(/\/pipelines\/[0-9a-f-]{36}(\/steps)?$/)
  const id = new URL(page.url()).pathname.split('/')[2] ?? ''

  await withAdminDb((db) =>
    db.query(
      `insert into api.pipeline_definition_versions
         (definition_id, workspace_id, version, lifecycle, published_at, configuration)
       select id, workspace_id, 1, 'published', now(), $2::jsonb
         from api.pipeline_definitions where id = $1`,
      [
        id,
        JSON.stringify({
          configVersion: 2,
          mode: 'advanced',
          parameters: [],
          inputs: [],
          steps: [{ name: 'one', kind: 'sql', statement: 'SELECT 1' }],
          output: { mode: 'none', datasetLabel: 'out' },
        }),
      ],
    ),
  )

  await open(page, `/pipelines/${id}/triggers`)
  const row = page.getByRole('row', { name: /v1/ })
  await expect(row).toContainText(/published/i)
  await row.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Retire pipeline version' }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Retire pipeline version' })
    .click()
  await expect
    .poll(() =>
      withAdminDb(
        async (db) =>
          (
            await db.query<{ lifecycle: string }>(
              'select lifecycle from api.pipeline_definition_versions where definition_id = $1',
              [id],
            )
          ).rows[0]?.lifecycle,
      ),
    )
    .toBe('retired')
  await expect(row).toContainText(/retired/i)
  await expect(
    row.getByRole('button', { name: 'More', exact: true }),
  ).toHaveCount(0)
})

test('GAP-18 a dataset’s intended use is changed with a reason that lands in its history', async ({
  page,
}) => {
  const datasetId = '00000000-0000-4000-8000-0000000003f6'
  const reason = uniqueName('Moving to controlled development')

  await withAdminDb((db) =>
    db.query(
      `update api.datasets set intended_use = 'exploratory_research' where id = $1`,
      [datasetId],
    ),
  )
  await open(page, `/datasets/${datasetId}`)
  await expect(page.getByText('Exploratory research').first()).toBeVisible()
  await page.getByRole('button', { name: 'Change…' }).click()
  const dialog = page.getByRole('dialog')
  const save = dialog.getByRole('button', { name: 'Save' })
  await expect(save).toBeDisabled()
  await dialog.getByRole('radio', { name: 'Controlled development' }).click()
  await expect(save).toBeDisabled()
  await dialog.getByLabel('Reason for the change').fill(reason)
  await save.click()

  await expect
    .poll(() =>
      withAdminDb(
        async (db) =>
          (
            await db.query<{ intended_use: string }>(
              'select intended_use from api.datasets where id = $1',
              [datasetId],
            )
          ).rows[0]?.intended_use,
      ),
    )
    .toBe('controlled_development')
  await expect(page.getByText('Controlled development').first()).toBeVisible()

  const logged = await withAdminDb(
    async (db) =>
      (
        await db.query<{ payload: unknown }>(
          `select payload from api.change_events
            where entity_uuid = $1 and payload::text like $2 limit 1`,
          [datasetId, `%${reason}%`],
        )
      ).rowCount,
  )

  expect(logged).toBe(1)
})
