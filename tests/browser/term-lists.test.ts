import { randomUUID } from 'node:crypto'

import { config } from 'dotenv'
import { Client } from 'pg'
import { expect, test } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'
import { waitForHydration } from './journeys/helpers'

config({ path: ['.env.local', '.env'] })

const DESIGN_USER = '00000000-0000-4000-8000-000000000310'

async function rows<T>(sql: string, params: unknown[]): Promise<T[]> {
  const db = new Client({
    connectionString: process.env.MIGRATION_DATABASE_URL,
  })

  await db.connect()

  try {
    // SAFETY: each caller names the columns its own query selects.
    return (await db.query(sql, params)).rows as T[]
  } finally {
    await db.end()
  }
}

test.use({ viewport: { width: 1600, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signInAsDesignUser(page, DESIGN_USER)
})

test('a shared list is made, given terms with a public term, and read back as field meaning', async ({
  page,
}) => {
  const code = randomUUID().slice(0, 6).replace(/\d/g, 'x')
  const name = `Species ${code}`
  const key = `species-${code}`

  const list = () =>
    rows<{ id: string; label: string; lifecycle: string }>(
      'select id, label, lifecycle from api.term_lists where key = $1',
      [key],
    )

  const terms = () =>
    rows<{
      key: string
      label: string
      ontology: string | null
      iri: string | null
      lifecycle: string
    }>(
      `select t.key, t.label, t.ontology, t.iri, t.lifecycle
         from api.term_list_terms t join api.term_lists l on l.id = t.term_list_id
        where l.key = $1 order by t.display_order, t.key`,
      [key],
    )

  await page.goto('/settings/lab/term-lists')
  await waitForHydration(page)

  // 1. Make the list.
  await page.getByRole('button', { name: 'New list' }).click()
  await page.getByRole('textbox', { name: 'Name' }).fill(name)
  await expect(page.getByRole('textbox', { name: 'Key' })).toHaveValue(key)
  await page.getByRole('button', { name: 'Save list' }).click()
  await expect.poll(async () => (await list()).length).toBe(1)
  expect((await list())[0]?.label).toBe(name)

  // 2. Add a term that carries a public term.
  await page.getByRole('button', { name: 'New term' }).click()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Mouse')
  await page.getByRole('textbox', { name: 'Source' }).fill('ncbitaxon')

  await page
    .getByRole('textbox', { name: 'Web address' })
    .fill('http://purl.obolibrary.org/obo/NCBITaxon_10090')

  await page.getByRole('textbox', { name: 'Name there' }).fill('Mus musculus')
  await page.getByRole('button', { name: 'Save term' }).click()

  await expect
    .poll(async () => (await terms()).map((term) => term.key))
    .toEqual(['mouse'])

  const mouse = (await terms())[0]
  expect(mouse.ontology).toBe('ncbitaxon')
  expect(mouse.iri).toBe('http://purl.obolibrary.org/obo/NCBITaxon_10090')

  // 3. A second term with no public term, then retire the first.
  await page.getByRole('button', { name: 'New term' }).click()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Rat')
  await page.getByRole('button', { name: 'Save term' }).click()

  await expect
    .poll(async () => (await terms()).map((term) => term.key))
    .toEqual(['mouse', 'rat'])

  await page.getByRole('row', { name: /Rat/ }).click()
  await page.getByRole('button', { name: 'Retire term' }).click()

  await expect
    .poll(
      async () => (await terms()).find((term) => term.key === 'rat')?.lifecycle,
    )
    .toBe('retired')

  // 4. The table shows what was stored.
  await expect(
    page.getByRole('row', { name: /Mouse.*Mus musculus/ }),
  ).toBeVisible()
  await expect(page.getByRole('row', { name: /Rat.*Retired/ })).toBeVisible()
})

const WORKSPACE = '00000000-0000-4000-8000-000000000300'
const SHEET_TEMPLATE = '00000000-0000-4000-8000-000000000382'
const SHEET_DEFINITION = '00000000-0000-4000-8000-000000000800'

test('one list serves a sheet column and a dataset column, and a lab unit carries its UCUM code', async ({
  page,
}) => {
  test.setTimeout(120_000)

  const code = randomUUID()
    .replaceAll('-', '')
    .slice(0, 8)
    .replaceAll(/\d/g, (digit) => 'ghijklmnop'[Number(digit)])
  const label = `Strain ${code}`

  // The list the columns will share, set up as a steward would.
  const list = (
    await rows<{ id: string }>(
      `insert into api.term_lists(workspace_id, key, label)
       values ($1, $2, $3) returning id`,
      [WORKSPACE, `strain-${code}`, label],
    )
  )[0]

  await rows(
    `insert into api.term_list_terms(term_list_id, workspace_id, key, label, display_order)
     values ($1, $2, 'c57bl6', 'C57BL/6', 1), ($1, $2, 'balbc', 'BALB/c', 2)`,
    [list.id, WORKSPACE],
  )

  const termIds = async () =>
    (
      await rows<{ id: string }>(
        'select id from api.term_list_terms where term_list_id = $1 order by display_order',
        [list.id],
      )
    ).map((term) => term.id)

  // 1. A lab unit with its own UCUM code.
  const unit = `vial${code}`

  await page.goto('/settings/lab/units')
  await waitForHydration(page)
  await page.getByRole('button', { name: 'New unit' }).click()
  await page.getByRole('textbox', { name: 'Symbol' }).fill(unit)
  await page.getByRole('combobox', { name: 'Kind' }).fill('count')
  await page.getByRole('textbox', { name: 'UCUM code' }).fill(`{${unit}}`)
  await page.getByRole('button', { name: 'Save unit' }).click()

  await expect
    .poll(async () => {
      const found = await rows<{
        ucum: string | null
        resolved: string | null
      }>(
        `select ucum, internal.lab_unit_ucum(workspace_id, symbol) as resolved
           from api.workspace_units where symbol = $1`,
        [unit],
      )

      return found[0]?.resolved ?? null
    })
    .toBe(`{${unit}}`)

  // 2. A sheet column that takes its choices from the list.
  await page.goto(`/templates/${SHEET_TEMPLATE}`)
  await waitForHydration(page)
  // The template has two sheets that load on their own, so whichever button is
  // first can belong to the other one.
  await page
    .getByRole('group', { name: /^template_sheet block/ })
    .filter({ hasText: 'Max ΔP' })
    .getByRole('button', { name: 'Add column' })
    .click()

  const dialog = page.getByRole('dialog')

  await dialog.getByRole('textbox', { name: 'Name' }).fill(`Strain ${code}`)
  await dialog.getByRole('combobox', { name: 'Type' }).selectOption('category')
  await expect(
    dialog.getByRole('button', { name: 'Add column' }),
  ).toBeDisabled()
  await dialog
    .getByRole('combobox', { name: 'Choices come from' })
    .selectOption(list.id)
  await dialog.getByRole('button', { name: 'Add column' }).click()

  const sheetColumn = async () => {
    const latest = await rows<{
      configuration: {
        columns: {
          field: {
            label: string
            category: {
              vocabularyId?: string
              options: { id: string; label: string; lifecycle: string }[]
            } | null
          }
        }[]
      }
    }>(
      `select configuration from api.sheet_definition_versions
        where definition_id = $1 order by version desc limit 1`,
      [SHEET_DEFINITION],
    )

    return latest[0]?.configuration.columns.find(
      (column) => column.field.label === `Strain ${code}`,
    )?.field.category
  }

  await expect
    .poll(async () => (await sheetColumn())?.vocabularyId)
    .toBe(list.id)
  expect((await sheetColumn())?.options.map((o) => o.id)).toEqual(
    await termIds(),
  )

  // 2b. Change the list of that existing column to another one. The choice it
  // had stays, retired, so nothing recorded against it is lost.
  const other = (
    await rows<{ id: string }>(
      `insert into api.term_lists(workspace_id, key, label)
       values ($1, $2, $3) returning id`,
      [WORKSPACE, `line-${code}`, `Line ${code}`],
    )
  )[0]

  await rows(
    `insert into api.term_list_terms(term_list_id, workspace_id, key, label, display_order)
     values ($1, $2, 'nsg', 'NSG', 1)`,
    [other.id, WORKSPACE],
  )

  await page.goto(`/templates/${SHEET_TEMPLATE}`)
  await waitForHydration(page)
  await page
    .getByRole('row', { name: new RegExp(`Strain ${code}`) })
    .getByRole('button', { name: 'Choices' })
    .click()
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Choices come from' })
    .selectOption(other.id)
  await page.getByRole('button', { name: 'Save choices' }).click()

  await expect
    .poll(async () => (await sheetColumn())?.vocabularyId)
    .toBe(other.id)

  const changed = await sheetColumn()

  expect(
    changed?.options.map((option) => [option.label, option.lifecycle]),
  ).toEqual([
    ['NSG', 'active'],
    ['C57BL/6', 'retired'],
    ['BALB/c', 'retired'],
  ])

  // 3. A dataset column on the same list.
  const schema = (
    await rows<{ id: string; version_id: string }>(
      `with s as (
         insert into api.dataset_schema_definitions(workspace_id, key, name)
         values ($1, $2, $3) returning id
       ), v as (
         insert into api.dataset_schema_versions(schema_id, version)
         select id, 1 from s returning id, schema_id
       ), f as (
         insert into api.dataset_schema_version_fields(schema_version_id, field_id, key, label, logical_type, category, display_order)
         select id, gen_random_uuid(), 'strain', 'Strain', 'category',
                '{"kind":"embedded","options":[]}'::jsonb, 1 from v
       )
       select schema_id as id, id as version_id from v`,
      [WORKSPACE, `strains_${code}`, `Strains ${code}`],
    )
  )[0]

  await page.goto(`/models/${schema.id}/edit`)
  await waitForHydration(page)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page
    .getByRole('combobox', { name: 'Choices come from' })
    .selectOption(list.id)

  const datasetCategory = async () =>
    (
      await rows<{
        category: { vocabularyId?: string; options: { id: string }[] }
      }>(
        `select category from api.dataset_schema_version_fields
          where schema_version_id = $1 and key = 'strain'`,
        [schema.version_id],
      )
    )[0]?.category

  await expect
    .poll(async () => (await datasetCategory())?.vocabularyId)
    .toBe(list.id)
  expect((await datasetCategory())?.options.map((o) => o.id)).toEqual(
    await termIds(),
  )
})
