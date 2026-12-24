import { expect, test } from 'playwright/test'

import { DESIGN_USER, open, signIn, uniqueName, withAdminDb } from './helpers'

test.setTimeout(120_000)

test.use({ viewport: { width: 1440, height: 1000 } })

const WORKSPACE = '00000000-0000-4000-8000-000000000300'

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

async function addField(
  label: string,
  name: string,
  description: string | null = 'Measured in the lab.',
  type = 'decimal',
) {
  return withAdminDb(async (db) => {
    const { rows } = await db.query<{ id: string }>(
      `insert into api.record_field_definitions
         (workspace_id, kind, field_name, label, display_order, logical_type, description, lifecycle, created_by_user_id)
       values ($1, 'sample', $2, $3,
         (select coalesce(max(display_order), 0) + 1 from api.record_field_definitions where workspace_id = $1),
         $6, $5, 'active', $4)
       returning id`,
      [WORKSPACE, name, label, DESIGN_USER, description, type],
    )

    return rows[0].id
  })
}

const stored = (id: string) =>
  withAdminDb(
    async (db) =>
      (
        await db.query<{
          unit: { symbol: string } | null
          description: string | null
          label: string
        }>(
          'select unit, description, label from api.record_field_definitions where id = $1',
          [id],
        )
      ).rows[0],
  )

test('a lab fixes a unit written in a field name, undoes it, and leaves another alone', async ({
  page,
}) => {
  const stamp = Date.now().toString(36)
  const label = `Titre ${stamp} (mM)`
  const idle = `Reading ${stamp} (rpm)`
  const fieldId = await addField(label, `titre_${stamp}`)
  const idleId = await addField(idle, `reading_${stamp}`)

  await open(page, '/settings/lab/data-check')

  const row = page.getByRole('row').filter({ hasText: label })
  await expect(row).toBeVisible()

  // One click sets the unit and keeps everything else.
  await row.getByRole('button', { name: 'Set unit' }).click()
  await expect
    .poll(() => stored(fieldId).then((f) => f.unit))
    .toEqual({ symbol: 'mM' })
  expect((await stored(fieldId)).label).toBe(label)
  await expect(page.getByRole('row').filter({ hasText: label })).toHaveCount(0)

  // Undo puts it back.
  await page.getByRole('button', { name: 'Undo' }).first().click()
  await expect.poll(() => stored(fieldId).then((f) => f.unit)).toBeNull()
  await expect(page.getByRole('row').filter({ hasText: label })).toBeVisible()

  // Leaving one alone keeps it out of the list, and it stays out after a reload.
  const other = page.getByRole('row').filter({ hasText: idle })
  await other.getByRole('button', { name: 'Leave as it is' }).click()
  await expect(page.getByRole('row').filter({ hasText: idle })).toHaveCount(0)
  await expect
    .poll(() =>
      withAdminDb(
        async (db) =>
          (
            await db.query(
              'select 1 from api.data_check_dismissals where subject_id = $1',
              [idleId],
            )
          ).rowCount,
      ),
    )
    .toBe(1)
  await open(page, '/settings/lab/data-check')
  await expect(page.getByRole('row').filter({ hasText: idle })).toHaveCount(0)

  // It can be shown again.
  await page.getByRole('tab', { name: /Left as they are/ }).click()
  await page
    .getByRole('row')
    .filter({ hasText: idle })
    .getByRole('button', { name: 'Show again' })
    .click()
  await expect
    .poll(() =>
      withAdminDb(
        async (db) =>
          (
            await db.query(
              'select 1 from api.data_check_dismissals where subject_id = $1',
              [idleId],
            )
          ).rowCount,
      ),
    )
    .toBe(0)
})

test('a field with no description gets one written by the scientist', async ({
  page,
}) => {
  const stamp = Date.now().toString(36)
  const label = uniqueName('Yield note').replace(/\s/g, ' ')
  const fieldId = await addField(label, `yield_${stamp}`, null)
  await withAdminDb((db) =>
    db.query(
      'update api.record_field_definitions set unit = \'{"symbol":"g"}\' where id = $1',
      [fieldId],
    ),
  )

  await open(page, '/settings/lab/data-check')

  await page
    .getByRole('row')
    .filter({ hasText: label })
    .getByRole('button', { name: 'Describe it' })
    .click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('What it means').fill('Mass of product, in grams.')
  await dialog.getByRole('button', { name: 'Save description' }).click()
  await expect
    .poll(() => stored(fieldId).then((f) => f.description))
    .toBe('Mass of product, in grams.')
  expect((await stored(fieldId)).unit).toEqual({ symbol: 'g' })
})

test('a text field named after a record type gets a link beside it, and the link can be undone', async ({
  page,
}) => {
  const stamp = Date.now().toString(36)
  const label = `Batch ${stamp} material`

  // "Material" ends the name, so it points at the material record type.
  const fieldId = await addField(
    label,
    `material_${stamp}`,
    'What it is made of.',
    'text',
  )

  const links = () =>
    withAdminDb(
      async (db) =>
        (
          await db.query<{
            logical_type: string
            lifecycle: string
            target: string
          }>(
            `select logical_type, lifecycle, relationship #>> '{target,modelKey}' as target
               from api.record_field_definitions
              where workspace_id = $1 and field_name = $2`,
            [WORKSPACE, `material_${stamp}_link`],
          )
        ).rows,
    )

  await open(page, '/settings/lab/data-check')
  const row = page.getByRole('row').filter({ hasText: label })
  await row.getByRole('button', { name: 'Add a link to material' }).click()
  await expect
    .poll(links)
    .toEqual([
      { logical_type: 'reference', lifecycle: 'active', target: 'material' },
    ])
  expect((await stored(fieldId)).label).toBe(label)
  await expect(page.getByRole('row').filter({ hasText: label })).toHaveCount(0)

  await page.getByRole('button', { name: 'Undo' }).first().click()
  await expect
    .poll(links)
    .toEqual([
      { logical_type: 'reference', lifecycle: 'retired', target: 'material' },
    ])
  await expect(page.getByRole('row').filter({ hasText: label })).toBeVisible()
})

test('a typed species gets a shared list and a choice field beside it, filled in, and undo takes it back', async ({
  page,
}) => {
  const stamp = Date.now().toString(36)
  const label = `Species ${stamp}`
  const name = `species_${stamp}`
  const typed = `Zebrafish ${stamp}`

  await addField(label, name, 'Where the cells come from.', 'text')
  await withAdminDb(async (db) => {
    for (const index of [1, 2])
      await db.query(
        `insert into api.records (workspace_id, kind, identifier, title, created_by_user_id, custom_fields)
         values ($1, 'sample', $2, $3, $4, $5)`,
        [
          WORKSPACE,
          `DC-${stamp}-${index}`,
          `Species check ${index}`,
          DESIGN_USER,
          JSON.stringify({ [name]: typed }),
        ],
      )
  })

  // The lab's own species list, which already knows this animal.
  await withAdminDb(async (db) => {
    await db.query(
      `insert into api.term_lists (workspace_id, key, label) values ($1, 'species', 'Species')
       on conflict (workspace_id, key) do nothing`,
      [WORKSPACE],
    )
    await db.query(
      `insert into api.term_list_terms (term_list_id, workspace_id, key, label)
       select id, workspace_id, $2, $3 from api.term_lists where workspace_id = $1 and key = 'species'`,
      [WORKSPACE, `zebrafish_${stamp}`, typed],
    )
  })

  const state = () =>
    withAdminDb(async (db) => {
      const field = (
        await db.query<{ lifecycle: string; source: { kind: string } }>(
          `select lifecycle, category_source as source from api.record_field_definitions
            where workspace_id = $1 and field_name = $2`,
          [WORKSPACE, `${name}_list`],
        )
      ).rows[0]

      const picked = (
        await db.query<{ picked: string | null }>(
          `select custom_fields ->> $3 as picked from api.records
            where workspace_id = $1 and kind = 'sample' and identifier like $2 order by identifier`,
          [WORKSPACE, `DC-${stamp}-%`, `${name}_list`],
        )
      ).rows.map((r) => r.picked)

      return {
        lifecycle: field?.lifecycle,
        source: field?.source?.kind,
        picked,
      }
    })

  await open(page, '/settings/lab/data-check')
  const row = page.getByRole('row').filter({ hasText: label })
  await row.getByRole('button', { name: 'Make a shared species list' }).click()
  const slug = `zebrafish_${stamp}`

  await expect.poll(state).toEqual({
    lifecycle: 'active',
    source: 'vocabulary',
    picked: [slug, slug],
  })
  expect(
    await withAdminDb(
      async (db) =>
        (
          await db.query(
            `select 1 from api.term_list_terms t join api.term_lists l on l.id = t.term_list_id
              where l.workspace_id = $1 and l.key = 'species'`,
            [WORKSPACE],
          )
        ).rowCount,
    ),
  ).toBeGreaterThan(0)
  await expect(page.getByRole('row').filter({ hasText: label })).toHaveCount(0)

  await page.getByRole('button', { name: 'Undo' }).first().click()
  await expect.poll(state).toEqual({
    lifecycle: 'retired',
    source: 'vocabulary',
    picked: [null, null],
  })
  await expect(page.getByRole('row').filter({ hasText: label })).toBeVisible()

  // The records were only there for this test; keep them out of the lists.
  await withAdminDb((db) =>
    db.query(
      `delete from api.records where workspace_id = $1 and identifier like $2`,
      [WORKSPACE, `DC-${stamp}-%`],
    ),
  )
})

test('a dataset column is fixed in a draft of its schema and the published one stays', async ({
  page,
}) => {
  const stamp = Date.now().toString(36)
  const key = `plate_${stamp}`

  const schemaId = await withAdminDb(async (db) => {
    const def = (
      await db.query<{ id: string }>(
        `insert into api.dataset_schema_definitions(workspace_id,key,name,lifecycle,created_by_user_id)
         values ($1,$2,$3,'active',$4) returning id`,
        [WORKSPACE, key, `Plate ${stamp}`, DESIGN_USER],
      )
    ).rows[0].id

    const version = (
      await db.query<{ id: string }>(
        `insert into api.dataset_schema_versions(schema_id,version,lifecycle,created_by_user_id)
         values ($1,1,'draft',$2) returning id`,
        [def, DESIGN_USER],
      )
    ).rows[0].id

    await db.query(
      `insert into api.dataset_schema_version_fields(schema_version_id,field_id,key,label,description,logical_type,display_order)
       values ($1,gen_random_uuid(),'titre',$2,'Measured titre.','decimal',1)`,
      [version, `Titre ${stamp} (mM)`],
    )
    await db.query(
      `update api.dataset_schema_versions set lifecycle='active', published_at=now() where id=$1`,
      [version],
    )

    return def
  })

  const columns = () =>
    withAdminDb(
      async (db) =>
        (
          await db.query<{
            version: number
            lifecycle: string
            quantity: { storageUnit: string } | null
          }>(
            `select v.version, v.lifecycle, f.quantity from api.dataset_schema_versions v
               join api.dataset_schema_version_fields f on f.schema_version_id = v.id
              where v.schema_id = $1 order by v.version`,
            [schemaId],
          )
        ).rows,
    )

  await open(page, '/settings/lab/data-check')
  await page
    .getByRole('row')
    .filter({ hasText: `Titre ${stamp} (mM)` })
    .getByRole('button', { name: 'Set unit' })
    .click()
  await expect.poll(columns).toEqual([
    { version: 1, lifecycle: 'active', quantity: null },
    {
      version: 2,
      lifecycle: 'draft',
      quantity: expect.objectContaining({ storageUnit: 'mM' }),
    },
  ])
  await page.getByRole('tab', { name: /Waiting in a draft/ }).click()
  await expect(
    page.getByRole('row').filter({ hasText: `Titre ${stamp} (mM)` }),
  ).toBeVisible()
})
