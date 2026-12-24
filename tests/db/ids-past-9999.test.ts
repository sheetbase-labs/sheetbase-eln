import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

const OWNER = 'ids-owner'
const WS = '00000000-0000-4000-8000-0000000009a1'

let migrator: Client
let owner: Client
let project = ''
let titles = 0

beforeAll(async () => {
  let asRole: (role: 'authenticator') => Promise<Client>

  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `INSERT INTO internal.user (id, name, email, "emailVerified") VALUES ($1, 'Ids Owner', 'ids-owner@sheetbase.test', true)`,
    [OWNER],
  )
  await migrator.query(
    `INSERT INTO api.workspaces (id, slug, name) VALUES ($1, 'ids-ws', 'Ids') ON CONFLICT (id) DO NOTHING`,
    [WS],
  )
  await migrator.query(
    `INSERT INTO api.workspace_memberships (workspace_id, user_id, role) VALUES ($1, $2, 'owner')`,
    [WS, OWNER],
  )
  owner = await asRole('authenticator')
  await owner.query('SET ROLE authenticated')
  await owner.query("SELECT set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ role: 'authenticated', sub: OWNER, workspace_id: WS }),
  ])

  const made = await owner.query<{ id: string }>(
    `SELECT (p).id FROM (SELECT api.create_project('Big lab') p) x`,
  )

  project = made.rows[0].id
})

afterAll(async () => {
  await owner.end()
  await migrator.end()
})

/** Make a record of a kind, as a person would. */
async function make(kind: string): Promise<string> {
  const { rows } = await owner.query<{ identifier: string }>(
    `SELECT (r).identifier FROM (SELECT api.create_model_record(
       p_project_id => $1, p_kind => $2, p_title => $3,
       p_status => 'available', p_tags => ARRAY[]::text[],
       p_properties => '{}'::jsonb, p_custom_fields => '{}'::jsonb) r) x`,
    [project, kind, `Item ${++titles}`],
  )

  return rows[0].identifier
}

/** Jump every ID counter in the lab that has been used once to 9,999. */
async function jumpCounters(): Promise<void> {
  await migrator.query(
    `UPDATE internal.id_sequences SET last_number = 9999 WHERE workspace_id = $1 AND last_number < 9999`,
    [WS],
  )
}

describe('numbered IDs past 9,999', () => {
  it('keep counting for samples, materials, registry entries and experiments', async () => {
    await owner.query(
      `SELECT api.create_registry_model('strain', 'Strain', 'STR', null, $1::jsonb, '{}', null)`,
      [JSON.stringify([{ field_name: 'name', label: 'Name' }])],
    )

    const kinds = ['sample', 'material', 'strain']
    const first = await Promise.all(kinds.map((kind) => make(kind)))

    const experiment = await owner.query<{ identifier: string }>(
      `SELECT (r).identifier FROM (SELECT api.create_record($1, 'experiment', 'Run') r) x`,
      [project],
    )

    await jumpCounters()

    for (const [i, kind] of kinds.entries()) {
      const prefix = first[i].replace(/-\d+$/, '')

      expect(await make(kind)).toBe(`${prefix}-10000`)
      expect(await make(kind)).toBe(`${prefix}-10001`)
    }

    const next = await owner.query<{ identifier: string }>(
      `SELECT (r).identifier FROM (SELECT api.create_record($1, 'experiment', 'Run') r) x`,
      [project],
    )

    expect(next.rows[0].identifier).toBe(
      `${experiment.rows[0].identifier.replace(/-\d+$/, '')}-10000`,
    )
  })

  it('keep counting for projects and datasets', async () => {
    await migrator.query(
      `UPDATE internal.id_sequences SET last_number = 9999 WHERE workspace_id = $1 AND kind = 'display:project'`,
      [WS],
    )

    const next = await owner.query<{ display_id: string }>(
      `SELECT (p).display_id FROM (SELECT api.create_project('Ten thousandth') p) x`,
    )

    expect(next.rows[0].display_id).toMatch(/-10000$/)

    const schema = await owner.query<{ result: { schema_version_id: string } }>(
      `SELECT api.create_dataset_schema_definition($1, 'ids_schema', 'Ids', NULL,
         '[{"key":"value","label":"Value","logicalType":"integer","nullable":false}]'::jsonb) result`,
      [WS],
    )

    const version = schema.rows[0].result.schema_version_id

    await owner.query('SELECT api.publish_dataset_schema_version($1)', [
      version,
    ])

    const dataset = (name: string, displayId: string | null) =>
      migrator.query<{ display_id: string }>(
        `INSERT INTO api.datasets (workspace_id, schema_version_id, name, created_by_user_id, display_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING display_id`,
        [WS, version, name, OWNER, displayId],
      )

    await dataset('Old', 'DS-9999')
    expect((await dataset('Next', null)).rows[0].display_id).toBe('DS-10000')
    expect((await dataset('After', null)).rows[0].display_id).toBe('DS-10001')
  })

  it('pads every number in one shared place, never cut', async () => {
    const padded = await migrator.query<{ a: string; b: string; c: string }>(
      `SELECT internal.pad_number(42) a, internal.pad_number(10000) b, internal.pad_number(7, 6) c`,
    )

    expect(padded.rows[0]).toEqual({ a: '0042', b: '10000', c: '000007' })

    // A function that pads a number itself would cut it past its width again
    // (labels of plate runs, worklists, orders, shipments, datasets...).
    const own = await migrator.query<{ fn: string }>(
      `SELECT p.oid::regprocedure::text AS fn
         FROM pg_proc p
        WHERE p.pronamespace IN ('api'::regnamespace, 'internal'::regnamespace)
          AND p.proname <> 'pad_number'
          AND p.prosrc ~ 'lpad\\([^;]*::text\\s*,\\s*\\w+\\s*,\\s*''0''\\s*\\)'`,
    )

    expect(own.rows.map((r) => r.fn)).toEqual([])
  })

  it('refuses a record ID another record in the lab already has', async () => {
    const taken = await make('sample')

    const other = await owner.query<{ id: string }>(
      `SELECT (p).id FROM (SELECT api.create_project('Other') p) x`,
    )

    await expect(
      migrator.query(
        `INSERT INTO api.records (workspace_id, project_id, kind, identifier, title, created_by_user_id)
         VALUES ($1, $2, 'sample', $3, 'Copy', $4)`,
        [WS, other.rows[0].id, taken, OWNER],
      ),
    ).rejects.toThrow(/already used in this lab/)
  })

  it('leaves records that already share an ID as they are, and editable', async () => {
    const third = await owner.query<{ id: string }>(
      `SELECT (p).id FROM (SELECT api.create_project('Third') p) x`,
    )

    const twin = (projectId: string) =>
      migrator.query(
        `INSERT INTO api.records (workspace_id, project_id, kind, identifier, title, created_by_user_id)
         VALUES ($1, $2, 'sample', 'OLD-0001', 'From before', $3)`,
        [WS, projectId, OWNER],
      )

    // As an install that got shared IDs before the rule existed.
    await migrator.query(
      'ALTER TABLE api.records DISABLE TRIGGER trg_records_identifier_unique',
    )
    await twin(project)
    await twin(third.rows[0].id)
    await migrator.query(
      'ALTER TABLE api.records ENABLE TRIGGER trg_records_identifier_unique',
    )

    const edited = await migrator.query(
      `UPDATE api.records SET title = 'Renamed' WHERE workspace_id = $1 AND identifier = 'OLD-0001'`,
      [WS],
    )

    expect(edited.rowCount).toBe(2)
  })

  it('sorts IDs by their number', async () => {
    const { rows } = await migrator.query<{ id: string }>(
      `SELECT v.id FROM (VALUES ('SMP-9999'), ('SMP-10000'), ('SMP-1000'), ('SMP-0002')) v(id)
        ORDER BY internal.identifier_sort_key(v.id)`,
    )

    expect(rows.map((r) => r.id)).toEqual([
      'SMP-0002',
      'SMP-1000',
      'SMP-9999',
      'SMP-10000',
    ])
  })
})
