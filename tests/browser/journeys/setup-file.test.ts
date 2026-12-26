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
  // The lab shares one term list, with a term linked to a public ontology.
  await withAdminDb(async (db) => {
    const workspace = '00000000-0000-4000-8000-000000000300'

    await db.query(
      `insert into api.term_lists (workspace_id, key, label) values ($1, 'journey-species', 'Journey species')
         on conflict (workspace_id, key) do nothing`,
      [workspace],
    )
    await db.query(
      `insert into api.term_list_terms (term_list_id, workspace_id, key, label, ontology, short_form, iri, ontology_label)
         select l.id, l.workspace_id, t.key, t.label, t.ontology, t.sf, t.iri, t.ol
           from api.term_lists l,
                (values ('mouse', 'Mouse', 'ncbitaxon', '10090', 'http://purl.obolibrary.org/obo/NCBITaxon_10090', 'Mus musculus'),
                        ('rat', 'Rat', null, null, null, null)) as t(key, label, ontology, sf, iri, ol)
          where l.workspace_id = $1 and l.key = 'journey-species'
         on conflict (term_list_id, key) do nothing`,
      [workspace],
    )

    // And one pipeline with Python in it.
    await db.query(
      `insert into api.pipeline_definitions (workspace_id, key, name)
         values ($1, 'journey_python', 'Journey Python')
         on conflict (workspace_id, key) do nothing`,
      [workspace],
    )
    await db.query(
      `insert into api.pipeline_definition_versions (definition_id, workspace_id, version, configuration)
         select d.id, d.workspace_id, 1, $2::jsonb from api.pipeline_definitions d
          where d.workspace_id = $1 and d.key = 'journey_python'
            and not exists (select 1 from api.pipeline_definition_versions v where v.definition_id = d.id)`,
      [
        workspace,
        JSON.stringify({
          configVersion: 2,
          mode: 'standard',
          parameters: [],
          inputs: [{ name: 'readings', required: true }],
          steps: [
            {
              name: 'keep_all',
              kind: 'sql',
              statement: 'select * from readings',
            },
            { name: 'model', kind: 'python', statement: 'result = previous' },
          ],
          pythonRuntime: `sheetbase/python@sha256:${'1'.repeat(64)}`,
          output: { mode: 'none', datasetLabel: '' },
        }),
      ],
    )
  })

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
  expect(setup.contents.termLists.map((list) => list.key)).toContain(
    'journey-species',
  )

  // Named by key, never by a database id; no people.
  const text = JSON.stringify(setup)

  expect(text).not.toContain('askedUserIds')
  expect(text).not.toContain('created_by_user_id')
  // Every demo pipeline names the dataset it usually reads; the next lab has
  // no such dataset.
  expect(text).not.toMatch(/"inputs":\[[^\]]*"datasetId"/)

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

  // A pipeline with Python in it says so and lets the admin read the code.
  await preview.getByText('Read the Python code').first().click()
  await expect(preview.getByText('result = previous').first()).toBeVisible()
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

  const terms = await countIn(
    target,
    `select count(*) n from api.term_list_terms t join api.term_lists l on l.id = t.term_list_id
      where l.workspace_id = $1 and l.key = 'journey-species' and t.lifecycle = 'active'`,
  )

  expect(terms).toBe(2)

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

  // One import is enough: the drafts go for approval together, and once
  // approved and published the rules that came with the type are in force.
  const rulesOf = (key: string) =>
    countIn(
      target,
      `select count(*) n from api.model_rules where workspace_id = $1 and model_key = '${key}'`,
    )

  expect(await rulesOf('cell_bank')).toBe(0)
  await page.getByRole('button', { name: 'Send for approval' }).click()
  await expect(page.getByText(/\d+ sent for approval/)).toBeVisible({
    timeout: 30_000,
  })

  const asked = await countIn(
    target,
    `select count(*) n from api.approval_requests where workspace_id = $1 and object_kind = 'record_model_version' and state = 'pending'`,
  )

  expect(asked).toBeGreaterThan(5)

  // The other types are marked approved to keep the run short; cell_bank,
  // the one carrying rules, is approved by two other people in the app: an
  // owner and a reviewer, then published by the owner.
  await withAdminDb((db) =>
    db.query(
      `update api.approval_requests r set state = 'approved'
        where r.workspace_id = $1 and r.object_kind = 'record_model_version' and r.state = 'pending'
          and r.object_id not in (select v.id from api.record_model_versions v join api.record_models m on m.id = v.model_id
                                   where m.workspace_id = $1 and m.key = 'cell_bank')`,
      [target],
    ),
  )

  const owner2 = await createUser(uniqueName('Second owner'))
  const reviewer = await createUser(uniqueName('Reviewer'))

  await withAdminDb((db) =>
    db.query(
      `insert into api.workspace_memberships(workspace_id, user_id, role)
         values ($1, $2, 'owner'), ($1, $3, 'reviewer')`,
      [target, owner2.id, reviewer.id],
    ),
  )

  for (const person of [reviewer, owner2]) {
    await signInAs(page, person)
    await open(page, '/models/cell_bank/edit')
    await page.getByRole('button', { name: /^Approve v1/ }).click()
    await page.getByRole('button', { name: 'Approve', exact: true }).click()
    await expect(
      page.getByRole('region', { name: 'Approval for v1' }),
    ).toContainText(person.name, { timeout: 30_000 })
  }

  await open(page, '/models/cell_bank/versions')
  await page.getByRole('button', { name: /^Publish v1/ }).click()
  await expect(page.getByText(/v1 is published/)).toBeVisible({
    timeout: 30_000,
  })
  expect(await rulesOf('cell_bank')).toBeGreaterThan(0)

  // Importing the same file again creates nothing new.
  await open(page, '/settings/lab/setup-file')
  await chooseFile(page, path)
  await expect(page.getByText(/\d+ already match/)).toBeVisible({
    timeout: 30_000,
  })

  // Layouts, templates and workflows are the same now; record types wait to
  // be published.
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
