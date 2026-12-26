import type { Client } from 'pg'
import { beforeAll, describe, expect, it } from 'vitest'

import { expectDenied, prepareTestDatabase } from './helpers'

const WS = '00000000-0000-4000-8000-00000000e101'
const OPEN = '00000000-0000-4000-8000-00000000e102'
const CLOSED = '00000000-0000-4000-8000-00000000e103'
const OWNER = 'report-evidence-owner'
const SHEET = '00000000-0000-4000-8000-00000000e201'

const SHEET_STATE = {
  bindings: [],
  provenance: { createdFrom: 'ad_hoc' },
  presentation: {
    sorts: [],
    density: 'standard',
    filters: [],
    columnOrder: [],
    columnWidths: {},
    hiddenColumnIds: [],
    frozenColumnCount: 0,
  },
  calculationOverrides: {},
  localFields: [],
  localValues: {},
}

let migrator: Client
let owner: Client
const records: Record<string, string> = {}

function sql<Row = Record<string, string>>(
  client: Client,
  text: string,
  values: unknown[] = [],
) {
  return client.query(text, values).then((result) => result.rows as Row[])
}

async function experiment(
  identifier: string,
  title: string,
  blocks: object[] | null,
) {
  const [record] = await sql(
    migrator,
    `INSERT INTO api.records (workspace_id, project_id, kind, identifier, title, created_by_user_id)
     VALUES ($1, $2, 'experiment', $3, $4, $5) RETURNING id::text`,
    [WS, OPEN, identifier, title, OWNER],
  )

  records[identifier] = record?.id ?? ''

  if (!blocks) return
  await submit(identifier, 1, blocks)
}

async function submit(identifier: string, version: number, blocks: object[]) {
  const [revision] = await sql(
    migrator,
    `INSERT INTO api.revisions (record_id, workspace_id, structure_version, metadata_version, metadata_snapshot, block_snapshot, reason, created_by_user_id, created_at)
     VALUES ($1, $2, $3::int, 1, '{}', $4, 'submit', $5, now() + make_interval(secs => $3::int)) RETURNING id::text`,
    [records[identifier], WS, version, JSON.stringify(blocks), OWNER],
  )

  await migrator.query(
    "SELECT set_config('sheetbase.sheet_instance_write', 'rpc-v1', false)",
  )
  await migrator.query(
    `WITH sheet AS (
       INSERT INTO api.sheet_instances (workspace_id, name, created_by_user_id, state) VALUES ($1, 'Flux', $5, $6) RETURNING id
     )
     INSERT INTO api.revision_sheet_evidence (workspace_id, revision_id, block_id, instance_id, instance_revision, instance_state, dataset_versions, composed_grid)
     SELECT $1, $2, $3, sheet.id, 1, '{}', '[]', $4 FROM sheet`,
    [
      WS,
      revision?.id,
      SHEET,
      JSON.stringify({
        columns: [
          { id: 'load', label: 'Load' },
          { id: 'flux', label: 'Flux (LMH)' },
        ],
        rows: [['300 <L/m²>', 39.1]],
      }),
      OWNER,
      JSON.stringify(SHEET_STATE),
    ],
  )
}

const results = (value: string, verdict: string) => [
  { id: 'intro', type: 'rich_text', order: 0, payload: {} },
  { id: SHEET, type: 'sheet', order: 1, payload: {} },
  {
    id: 'metric',
    type: 'metric',
    order: 2,
    payload: { label: 'Best flux', value, unit: 'LMH' },
  },
  {
    id: 'conclusion',
    type: 'conclusion',
    order: 3,
    payload: { text: `Use ${value}`, verdict },
  },
]

interface Section {
  title: string
  source_type: string
  frozen_payload: {
    sheet?: { composedGrid: { rows: unknown[][] } }
    comparison?: { rows: Array<Record<string, unknown>> }
  }
  validation_status: string
}

function sectionsOf(reportId: string) {
  return sql<Section>(
    owner,
    'SELECT title, source_type, frozen_payload, validation_status FROM api.report_sections WHERE report_id=$1 ORDER BY position',
    [reportId],
  )
}

async function draft(title: string, identifiers: string[]) {
  const [report] = await sql(
    owner,
    'SELECT id::text FROM api.draft_report($1, $2, $3::uuid[], $4)',
    [WS, title, identifiers.map((id) => records[id]), OPEN],
  )

  return report?.id ?? ''
}

beforeAll(async () => {
  const db = await prepareTestDatabase()

  migrator = db.migrator
  owner = await db.asRole('authenticator')
  await migrator.query(
    `INSERT INTO internal.user (id, name, email, "emailVerified") VALUES ('${OWNER}', 'Owner', 'report-evidence@sheetbase.test', true);
     INSERT INTO api.workspaces (id, slug, name) VALUES ('${WS}', 'report-evidence', 'Report evidence');
     INSERT INTO api.workspace_memberships (workspace_id, user_id, role) VALUES ('${WS}', '${OWNER}', 'owner');
     INSERT INTO api.projects (id, workspace_id, key, title, lead_user_id) VALUES
       ('${OPEN}', '${WS}', 'rep-open', 'Open', '${OWNER}'), ('${CLOSED}', '${WS}', 'rep-closed', 'Closed', '${OWNER}');`,
  )
  await experiment('EXP-R1', 'First load', results('39.1', 'supported'))
  await experiment('EXP-R2', 'Second load', results('34.7', 'not_supported'))
  await experiment('EXP-R3', 'Not submitted', null)
  await owner.query('SET ROLE authenticated')
  await owner.query("SELECT set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: OWNER, workspace_id: WS, role: 'authenticated' }),
  ])
})

describe('what a report keeps', () => {
  it('drafts a report from one experiment, with its table and words', async () => {
    const sections = await sectionsOf(await draft('One', ['EXP-R1']))

    expect(sections.map((s) => s.title)).toEqual([
      'Summary',
      'Flux (LMH)',
      'Best flux',
      'Conclusion',
    ])
    expect(sections[1]?.frozen_payload.sheet?.composedGrid.rows).toEqual([
      ['300 <L/m²>', 39.1],
    ])
  })

  it('drafts a report that compares several, in the order given', async () => {
    const report = await draft('Two', ['EXP-R2', 'EXP-R1'])
    const sections = await sectionsOf(report)

    expect(sections.map((s) => s.title)).toEqual([
      'Summary',
      'Results compared',
      'Second load',
      'First load',
    ])
    expect(sections[1]?.frozen_payload.comparison?.rows).toMatchObject([
      {
        identifier: 'EXP-R2',
        value: '34.7',
        unit: 'LMH',
        verdict: 'not_supported',
        conclusion: 'Use 34.7',
      },
      { identifier: 'EXP-R1', value: '39.1', verdict: 'supported' },
    ])

    const [check] = await sql<{ result: { ready: boolean } }>(
      owner,
      'SELECT api.validate_report($1, $2) AS result',
      [WS, report],
    )

    expect(check?.result.ready).toBe(true)
  })

  it('puts the table, values and comparison in the generated report', async () => {
    const [made] = await sql(
      owner,
      'SELECT output_html FROM api.generate_report($1, $2)',
      [WS, await draft('Three', ['EXP-R1', 'EXP-R2'])],
    )

    expect(made?.output_html).toContain('<th>Flux (LMH)</th>')
    expect(made?.output_html).toContain(
      '<td>300 &lt;L/m²&gt;</td><td>39.1</td>',
    )
    expect(made?.output_html).toContain(
      '<td>34.7 LMH</td><td>not supported</td>',
    )
  })

  it('brings a comparison up to date only when asked', async () => {
    const report = await draft('Four', ['EXP-R1', 'EXP-R2'])
    const value = async () =>
      (await sectionsOf(report))[1]?.frozen_payload.comparison?.rows[0]?.value

    await submit('EXP-R1', 2, results('41.0', 'supported'))
    expect(await value()).toBe('39.1')

    await owner.query(
      `SELECT api.compare_report_records($1, (SELECT id FROM api.report_sections WHERE report_id=$2 AND source_type='comparison'), $3::uuid[])`,
      [WS, report, [records['EXP-R1'], records['EXP-R2']]],
    )
    expect(await value()).toBe('41.0')
  })

  it('counts a change to a section as a change to the report, a check as none', async () => {
    const report = await draft('Touched', ['EXP-R1'])

    const changed = async () =>
      (
        await sql(
          owner,
          'SELECT updated_at::text AS at FROM api.report_definitions WHERE id=$1',
          [report],
        )
      )[0]?.at

    const made = await changed()

    await owner.query('SELECT api.validate_report($1, $2)', [WS, report])
    expect(await changed()).toBe(made)
    await owner.query(
      `SELECT api.remove_report_section($1, (SELECT id FROM api.report_sections WHERE report_id=$2 AND title='Summary'))`,
      [WS, report],
    )
    expect(await changed()).not.toBe(made)
  })

  it('leaves a report that was signed off as it is', async () => {
    const report = await draft('Signed', ['EXP-R1', 'EXP-R2'])
    const before = await sectionsOf(report)

    await migrator.query(
      `UPDATE api.records SET locked_at=now(), locked_by_revision_id=(SELECT id FROM api.revisions WHERE record_id=$2 LIMIT 1)
        WHERE id=(SELECT record_id FROM api.report_definitions WHERE id=$1)`,
      [report, records['EXP-R1']],
    )

    await expectDenied(
      owner.query(
        `SELECT api.compare_report_records($1, (SELECT id FROM api.report_sections WHERE report_id=$2 AND source_type='comparison'), $3::uuid[])`,
        [WS, report, [records['EXP-R2']]],
      ),
      'SB011',
    )
    expect(await sectionsOf(report)).toEqual(before)
  })

  it('refuses an experiment that has not been submitted, and keeps no half report', async () => {
    await expectDenied(
      owner.query('SELECT api.draft_report($1, $2, $3::uuid[], $4)', [
        WS,
        'Unfinished',
        [records['EXP-R1'], records['EXP-R3']],
        OPEN,
      ]),
      'SB049',
    )

    expect(
      await sql(
        owner,
        "SELECT id FROM api.report_definitions WHERE title='Unfinished'",
      ),
    ).toEqual([])
  })

  it('hides a report from someone who cannot read a compared experiment', async () => {
    const report = await draft('Five', ['EXP-R1', 'EXP-R2'])

    await migrator.query(
      `INSERT INTO internal.user (id, name, email, "emailVerified") VALUES ('report-outsider', 'Outsider', 'report-outsider@sheetbase.test', true);
       INSERT INTO api.workspaces (id, slug, name) VALUES ('00000000-0000-4000-8000-00000000e1ff', 'report-other', 'Other');
       INSERT INTO api.workspace_memberships (workspace_id, user_id, role) VALUES ('00000000-0000-4000-8000-00000000e1ff', 'report-outsider', 'owner');`,
    )

    const claims = (sub: string, workspace: string) =>
      owner.query("SELECT set_config('request.jwt.claims', $1, false)", [
        JSON.stringify({ sub, workspace_id: workspace, role: 'authenticated' }),
      ])

    await claims('report-outsider', '00000000-0000-4000-8000-00000000e1ff')
    expect(await sectionsOf(report)).toEqual([])
    await claims(OWNER, WS)
    expect(await sectionsOf(report)).toHaveLength(4)
  })
})
