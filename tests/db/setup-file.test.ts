import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase, setActorJwt } from './helpers'

const SRC = '00000000-0000-4000-8000-0000007e0001'
const DST = '00000000-0000-4000-8000-0000007e0002'
const ADMIN = 'sf-admin'
const SCI = 'sf-scientist'
const REVIEWER = 'sf-reviewer'
const OWNER2 = 'sf-owner2'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function actor(userId: string, ws: string) {
  const c = await asRole('authenticator')
  clients.push(c)
  await c.query('SET ROLE authenticated')
  await setActorJwt(c, userId, ws)

  return c
}

type Item = { section: string; key: string; action: string }

const plan = (r: { p: { items: Item[] } }) => r.p.items

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(`
    INSERT INTO internal."user"(id, name, email, "emailVerified") VALUES
      ('${ADMIN}', 'Admin', 'sf-admin@test.invalid', true),
      ('${SCI}', 'Scientist', 'sf-sci@test.invalid', true),
      ('${REVIEWER}', 'Reviewer', 'sf-reviewer@test.invalid', true),
      ('${OWNER2}', 'Second owner', 'sf-owner2@test.invalid', true);
    INSERT INTO api.workspaces(id, slug, name) VALUES
      ('${SRC}', 'sf-src', 'Source lab'), ('${DST}', 'sf-dst', 'Target lab');
    INSERT INTO api.workspace_memberships(workspace_id, user_id, role) VALUES
      ('${SRC}', '${ADMIN}', 'owner'), ('${DST}', '${ADMIN}', 'owner'),
      ('${SRC}', '${SCI}', 'scientist'), ('${DST}', '${REVIEWER}', 'reviewer'), ('${DST}', '${OWNER2}', 'owner');
  `)
})

afterAll(async () => {
  for (const c of clients) await c.end().catch(() => {})
})

describe('lab setup file', () => {
  it('exports a versioned, named file with no people or lab data', async () => {
    const c = await actor(ADMIN, SRC)

    const { rows } = await c.query<{ f: Record<string, unknown> }>(
      'SELECT api.export_lab_setup() AS f',
    )

    const file = rows[0].f

    expect(file.format).toBe('sheetbase-setup')
    expect(file.formatVersion).toBe(1)
    expect(JSON.stringify(file)).not.toContain('created_by_user_id')
  })

  it('leaves the dataset a pipeline usually reads behind', async () => {
    const c = await actor(ADMIN, SRC)

    const made = await c.query<{ id: string }>(
      "SELECT id FROM api.create_pipeline_definition($1, 'usual_dataset', 'Usual dataset', NULL)",
      [SRC],
    )

    await c.query(
      'SELECT api.create_pipeline_definition_version($1, $2, $3::jsonb)',
      [
        SRC,
        made.rows[0].id,
        JSON.stringify({
          configVersion: 2,
          mode: 'standard',
          parameters: [],
          inputs: [
            {
              name: 'readings',
              required: true,
              description: 'Daily readings',
              datasetId: '0e030000-0000-4000-8000-000000000001',
              schemaId: '0e030000-0000-4000-8000-000000000002',
            },
          ],
          steps: [
            { name: 'all', kind: 'sql', statement: 'SELECT * FROM readings' },
          ],
          output: { mode: 'none', datasetLabel: '' },
        }),
      ],
    )

    const { rows } = await c.query<{
      f: {
        contents: {
          pipelines: Array<{ key: string; configuration: { inputs: unknown } }>
        }
      }
    }>('SELECT api.export_lab_setup() AS f')

    expect(
      rows[0].f.contents.pipelines.find((item) => item.key === 'usual_dataset')
        ?.configuration.inputs,
    ).toEqual([
      { name: 'readings', required: true, description: 'Daily readings' },
    ])
  })

  it('refuses people who cannot edit the schema', async () => {
    const c = await actor(SCI, SRC)

    await expect(c.query('SELECT api.export_lab_setup()')).rejects.toThrow(
      /schema.edit/,
    )
  })

  it('previews and applies twice without changing anything the second time', async () => {
    const src = await actor(ADMIN, SRC)
    const dst = await actor(ADMIN, DST)

    const file = (await src.query('SELECT api.export_lab_setup() AS f')).rows[0]
      .f

    const first = await dst.query(
      'SELECT api.preview_lab_setup_import($1) AS p',
      [file],
    )
    await dst.query('SELECT api.apply_lab_setup_import($1, $2) AS r', [
      file,
      {},
    ])
    const again = await dst.query(
      'SELECT api.preview_lab_setup_import($1) AS p',
      [file],
    )

    expect(plan(first.rows[0] as never)).toBeDefined()
    expect(
      plan(again.rows[0] as never).filter(
        (i) => i.action === 'create' && i.section !== 'pipelines',
      ),
    ).toEqual([])
  })

  it('rejects a file in another format', async () => {
    const dst = await actor(ADMIN, DST)

    const { rows } = await dst.query<{ p: { ok: boolean } }>(
      'SELECT api.preview_lab_setup_import($1) AS p',
      [{ format: 'nope' }],
    )

    expect(rows[0].p.ok).toBe(false)
  })

  it('carries a shared term list by key, adds only missing terms, and never overwrites', async () => {
    const src = await actor(ADMIN, SRC)
    const dst = await actor(ADMIN, DST)

    const { rows: made } = await src.query<{ id: string }>(
      `SELECT id FROM api.create_term_list('species', 'Species')`,
    )

    await src.query(
      `SELECT api.add_term($1, 'mouse', 'Mouse', NULL, 'ncbitaxon', '10090', 'http://purl.obolibrary.org/obo/NCBITaxon_10090', 'Mus musculus')`,
      [made[0].id],
    )
    await src.query(`SELECT api.add_term($1, 'rat', 'Rat')`, [made[0].id])

    const file = (
      await src.query<{ f: { contents: { termLists: unknown[] } } }>(
        "SELECT api.export_lab_setup(ARRAY['termLists']) AS f",
      )
    ).rows[0].f

    expect(file.contents.termLists).toMatchObject([
      {
        key: 'species',
        terms: [
          { key: 'mouse', ontology: { source: 'ncbitaxon', id: '10090' } },
          { key: 'rat' },
        ],
      },
    ])
    expect(JSON.stringify(file)).not.toMatch(/"id":"[0-9a-f-]{36}"/)

    await dst.query('SELECT api.apply_lab_setup_import($1, $2)', [file, {}])

    const { rows: listed } = await dst.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM api.term_list_terms t JOIN api.term_lists l ON l.id = t.term_list_id WHERE l.key = 'species'`,
    )

    expect(listed[0].n).toBe(2)

    // The target lab renames a term; the source gains one more. Importing adds
    // the new term and keeps the target's name.
    await dst.query(
      `SELECT api.update_term(t.id, 'Mus') FROM api.term_list_terms t WHERE t.key = 'mouse'`,
    )
    await src.query(`SELECT api.add_term($1, 'human', 'Human')`, [made[0].id])

    const next = (
      await src.query("SELECT api.export_lab_setup(ARRAY['termLists']) AS f")
    ).rows[0].f

    const preview = await dst.query<{
      p: { items: Array<{ choices: string[]; action: string }> }
    }>('SELECT api.preview_lab_setup_import($1) AS p', [next])

    expect(preview.rows[0].p.items[0]).toMatchObject({
      action: 'conflict',
      choices: ['add', 'skip'],
    })

    await dst.query('SELECT api.apply_lab_setup_import($1, $2)', [
      next,
      { 'termLists/species': 'add' },
    ])

    const { rows: after } = await dst.query<{ key: string; label: string }>(
      `SELECT t.key, t.label FROM api.term_list_terms t ORDER BY t.key`,
    )

    expect(after).toEqual([
      { key: 'human', label: 'Human' },
      { key: 'mouse', label: 'Mus' },
      { key: 'rat', label: 'Rat' },
    ])
  })

  it('holds rules with a draft, sends drafts for approval together, and applies them once published', async () => {
    const dst = await actor(ADMIN, DST)
    const reviewer = await actor(REVIEWER, DST)
    const owner2 = await actor(OWNER2, DST)

    const file = {
      format: 'sheetbase-setup',
      formatVersion: 1,
      contents: {
        recordTypes: [
          {
            key: 'fu_stock',
            name: 'Follow-up stock',
            prefix: 'FUS',
            fields: [
              { name: 'vials', label: 'Vials', type: 'integer' },
              { name: 'note', label: 'Note', type: 'text' },
            ],
            rules: [
              {
                name: 'Vials stay above zero',
                effect: 'block',
                fields: ['vials'],
                message: 'Vials cannot go below 0',
                condition: { op: 'lt', field: 'vials', value: 0 },
              },
            ],
          },
        ],
      },
    }

    const applied = await dst.query<{
      r: { items: Array<{ message: string }> }
    }>('SELECT api.apply_lab_setup_import($1, $2) AS r', [file, {}])

    expect(applied.rows[0].r.items[0].message).toMatch(
      /held and apply when it is approved/,
    )

    const rules = () =>
      dst.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM api.model_rules WHERE model_key = 'fu_stock'`,
      )

    expect((await rules()).rows[0].n).toBe(0)

    const sent = await dst.query<{ r: { submitted: number } }>(
      'SELECT api.submit_lab_setup_drafts() AS r',
    )

    expect(sent.rows[0].r.submitted).toBe(1)

    const again = await dst.query<{
      r: { submitted: number; items: Array<{ status: string }> }
    }>('SELECT api.submit_lab_setup_drafts() AS r')

    expect(again.rows[0].r.submitted).toBe(0)
    expect(again.rows[0].r.items[0].status).toBe('already waiting')

    const { rows: request } = await reviewer.query<{
      id: string
      object_id: string
    }>(
      `SELECT id, object_id FROM api.approval_requests WHERE object_kind = 'record_model_version' AND state = 'pending'`,
    )

    await reviewer.query('SELECT api.approve_approval_request($1)', [
      request[0].id,
    ])
    await owner2.query('SELECT api.approve_approval_request($1)', [
      request[0].id,
    ])
    await owner2.query('SELECT api.publish_record_model_version($1)', [
      request[0].object_id,
    ])

    const held = await migrator.query(
      `SELECT problem FROM internal.lab_setup_held`,
    )
    expect(held.rows).toEqual([])
    expect((await rules()).rows[0].n).toBe(1)
  })

  it('brings a Python pipeline across as a draft that cannot be approved, published or run until the runner is pinned', async () => {
    const dst = await actor(ADMIN, DST)

    const file = {
      format: 'sheetbase-setup',
      formatVersion: 1,
      contents: {
        pipelines: [
          {
            key: 'py_import',
            name: 'Python import',
            configuration: {
              mode: 'standard',
              configVersion: 2,
              inputs: [{ name: 'traces', required: false }],
              parameters: [],
              output: { mode: 'none', datasetLabel: '' },
              steps: [
                { kind: 'sql', name: 'analysis', statement: 'select 1 as a' },
                {
                  kind: 'python',
                  name: 'work',
                  statement: 'result = previous',
                },
              ],
            },
          },
        ],
      },
    }

    const preview = await dst.query<{
      p: {
        items: Array<{
          action: string
          note: string
          code: Array<{ source: string }>
        }>
      }
    }>('SELECT api.preview_lab_setup_import($1) AS p', [file])

    expect(preview.rows[0].p.items[0].action).toBe('create')
    expect(preview.rows[0].p.items[0].note).toMatch(/Contains Python code/)
    expect(preview.rows[0].p.items[0].code[0].source).toBe('result = previous')

    await dst.query('SELECT api.apply_lab_setup_import($1, $2)', [file, {}])

    const { rows } = await dst.query<{
      id: string
      revision: string
      configuration: { pythonRuntime: string }
    }>(
      `SELECT v.id, v.revision, v.configuration FROM api.pipeline_definition_versions v
         JOIN api.pipeline_definitions d ON d.id = v.definition_id WHERE d.key = 'py_import'`,
    )

    expect(rows[0].configuration.pythonRuntime).toMatch(
      /^sheetbase-pending\/runtime@sha256:0{64}$/,
    )

    await expect(
      dst.query('SELECT api.request_pipeline_publish($1, $2, $3)', [
        DST,
        rows[0].id,
        'go',
      ]),
    ).rejects.toThrow(/no Python runner yet/)

    // Saving it from the editor pins a real runner, after which it can go on.
    const pinned = `registry.example/runner@sha256:${'a'.repeat(64)}`

    await dst.query(
      'SELECT api.update_pipeline_definition_version_draft($1, $2, $3, $4)',
      [
        DST,
        rows[0].id,
        rows[0].revision,
        { ...rows[0].configuration, pythonRuntime: pinned },
      ],
    )
    await dst.query('SELECT api.request_pipeline_publish($1, $2, $3)', [
      DST,
      rows[0].id,
      'go',
    ])
  })

  it('carries a calculated field, with its formula, and refuses one that reads another calculated field', async () => {
    const dst = await actor(ADMIN, DST)

    const type = (fields: unknown[]) => ({
      format: 'sheetbase-setup',
      formatVersion: 1,
      contents: {
        recordTypes: [
          { key: 'calc_stock', name: 'Calc stock', prefix: 'CLC', fields },
        ],
      },
    })

    await dst.query('SELECT api.apply_lab_setup_import($1, $2)', [
      type([
        { name: 'vials', label: 'Vials', type: 'integer' },
        {
          name: 'doubled',
          label: 'Doubled',
          type: 'integer',
          validation: { formula: '=[vials]*2' },
        },
      ]),
      {},
    ])

    const kept = await migrator.query<{ fields: Array<Record<string, any>> }>(
      `SELECT v.definition->'fields' AS fields
         FROM api.record_model_versions v JOIN api.record_models m ON m.id = v.model_id
        WHERE m.workspace_id = $1 AND m.key = 'calc_stock'`,
      [DST],
    )

    expect(
      kept.rows[0].fields.find((f) => f.field_name === 'doubled')?.validation,
    ).toEqual({ formula: '=[vials]*2' })

    const chained = await dst.query<{
      r: { items: Array<{ status: string; message: string }> }
    }>('SELECT api.apply_lab_setup_import($1, $2) AS r', [
      {
        ...type([]),
        contents: {
          recordTypes: [
            {
              key: 'calc_chain',
              name: 'Calc chain',
              prefix: 'CCH',
              fields: [
                { name: 'a', label: 'A', type: 'integer' },
                {
                  name: 'b',
                  label: 'B',
                  type: 'integer',
                  validation: { formula: '=[a]*2' },
                },
                {
                  name: 'c',
                  label: 'C',
                  type: 'integer',
                  validation: { formula: '=[b]+1' },
                },
              ],
            },
          ],
        },
      },
      {},
    ])

    expect(chained.rows[0].r.items[0]).toMatchObject({
      status: 'failed',
      message: 'A calculated field cannot read another calculated field.',
    })
  })
})
