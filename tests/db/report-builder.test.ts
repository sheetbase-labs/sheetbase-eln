import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { expectDenied, prepareTestDatabase } from './helpers'

const WS_A = '00000000-0000-4000-8000-00000000607a'
const WS_B = '00000000-0000-4000-8000-00000000607b'
const PROJ_A = '00000000-0000-4000-8000-000000007a07'
const OWNER_A = 'ops007-owner-a'
const OWNER_B = 'ops007-owner-b'
const BLOCK_ID = 'blk-ops007-0001'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []
let revAId: string
let lockedRevId: string

function claims(userId: string, workspaceId: string): string {
  return JSON.stringify({
    sub: userId,
    workspace_id: workspaceId,
    role: 'authenticated',
  })
}

async function asAuthenticated(
  userId: string,
  workspaceId: string,
): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await client.query("SELECT set_config('request.jwt.claims', $1, false)", [
    claims(userId, workspaceId),
  ])
  return client
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `INSERT INTO internal.user (id, name, email, "emailVerified") VALUES
      ('${OWNER_A}', 'OPS007 Owner A', 'ops007-owner-a@sheetbase.test', true),
      ('${OWNER_B}', 'OPS007 Owner B', 'ops007-owner-b@sheetbase.test', true);
     INSERT INTO api.workspaces (id, slug, name) VALUES
      ('${WS_A}', 'ops007-a', 'OPS007 A'),
      ('${WS_B}', 'ops007-b', 'OPS007 B');
     INSERT INTO api.workspace_memberships (workspace_id, user_id, role) VALUES
      ('${WS_A}', '${OWNER_A}', 'owner'),
      ('${WS_B}', '${OWNER_B}', 'owner');
     INSERT INTO api.projects (id, workspace_id, key, title, lead_user_id) VALUES
      ('${PROJ_A}', '${WS_A}', 'ops007-proj-a', 'OPS007 Project A', '${OWNER_A}');`,
  )

  await migrator.query(
    `INSERT INTO api.records (workspace_id, project_id, kind, identifier, title, created_by_user_id) VALUES
      ('${WS_A}', '${PROJ_A}', 'experiment', 'EXP-2025-OPS7', 'Stability Experiment', '${OWNER_A}');`,
  )
  const { rows: recRows } = await migrator.query(
    `SELECT id::text FROM api.records WHERE workspace_id='${WS_A}'`,
  )
  const recordId = recRows[0].id
  const blockSnapshot = JSON.stringify([
    { id: BLOCK_ID, type: 'rich_text', payload: { text: 'Frozen methods' } },
  ])
  const { rows: revRows } = await migrator.query(
    `INSERT INTO api.revisions (record_id, structure_version, metadata_version, metadata_snapshot, block_snapshot, reason, created_by_user_id) VALUES
      ($1, 1, 1, '{"title":"Stability Experiment"}'::jsonb, $2::jsonb, 'submit', '${OWNER_A}') RETURNING id::text`,
    [recordId, blockSnapshot],
  )
  revAId = revRows[0].id

  await migrator.query(
    `INSERT INTO api.records (workspace_id, project_id, kind, identifier, title, created_by_user_id) VALUES
      ('${WS_A}', '${PROJ_A}', 'experiment', 'EXP-2025-OPS7L', 'Locked Experiment', '${OWNER_A}');`,
  )
  const { rows: lockedRecRows } = await migrator.query(
    `SELECT id::text FROM api.records WHERE identifier='EXP-2025-OPS7L'`,
  )
  const lockedRecordId = lockedRecRows[0].id
  const { rows: lockedRevRows } = await migrator.query(
    `INSERT INTO api.revisions (record_id, structure_version, metadata_version, metadata_snapshot, block_snapshot, reason, created_by_user_id) VALUES
      ($1, 1, 1, '{"title":"Locked Experiment"}'::jsonb, '[]'::jsonb, 'submit', '${OWNER_A}') RETURNING id::text`,
    [lockedRecordId],
  )
  lockedRevId = lockedRevRows[0].id
  await migrator.query(
    `UPDATE api.records SET locked_at=now(), locked_by_revision_id='${lockedRevId}' WHERE id='${lockedRecordId}'`,
  )
})

afterAll(async () => {
  for (const client of clients) await client.end()
  await migrator.end()
})

async function createReport(
  client: Client,
  title: string,
): Promise<Record<string, any>> {
  const { rows } = await client.query(
    `SELECT * FROM api.create_report_definition($1, $2)`,
    [WS_A, title],
  )
  return rows[0]
}

async function addSection(
  client: Client,
  reportId: string,
  title: string,
  sourceType = 'free_text',
): Promise<Record<string, any>> {
  const { rows } = await client.query(
    `SELECT * FROM api.add_report_section($1, $2, $3, NULL, 'text', $4)`,
    [WS_A, reportId, title, sourceType],
  )
  return rows[0]
}

describe('OPS-007 create_report_definition', () => {
  it('creates a draft report with a workspace-scoped identifier', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Stability Report')
    expect(report).toMatchObject({
      workspace_id: WS_A,
      title: 'Stability Report',
      status: 'draft',
      version: 1,
    })
    expect(report.document_identifier).toMatch(/^RPT-\d{4}-\d{4}$/)
  })

  it('rejects empty titles', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    await expectDenied(
      owner.query(`SELECT * FROM api.create_report_definition($1, $2)`, [
        WS_A,
        '   ',
      ]),
      'SB044',
    )
  })

  it('rejects cross-workspace creation', async () => {
    const ownerB = await asAuthenticated(OWNER_B, WS_B)
    await expectDenied(
      ownerB.query(`SELECT * FROM api.create_report_definition($1, $2)`, [
        WS_A,
        'Forbidden report',
      ]),
      'SB033',
    )
  })
})

describe('OPS-007 report sections and ordering', () => {
  it('appends sections with increasing positions', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Ordered report')
    const s1 = await addSection(owner, report.id, 'Summary')
    const s2 = await addSection(owner, report.id, 'Methods')
    expect(s1.position).toBe(0)
    expect(s2.position).toBe(1)
    const { rows: reordered } = await owner.query(
      `SELECT api.reorder_report_sections($1, $2, $3::jsonb)`,
      [WS_A, report.id, JSON.stringify([s2.id, s1.id])],
    )
    expect(reordered).toBeDefined()
    const { rows: after } = await owner.query(
      `SELECT id, position FROM api.report_sections WHERE report_id=$1 ORDER BY position`,
      [report.id],
    )
    expect(after.map((r: any) => r.id)).toEqual([s2.id, s1.id])
    expect(after.map((r: any) => r.position)).toEqual([0, 1])
  })
})

describe('OPS-007 bind_report_section_source (frozen evidence)', () => {
  it('freezes the referenced block from the revision snapshot', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Frozen report')
    const section = await addSection(
      owner,
      report.id,
      'Methods',
      'revision_block',
    )
    const { rows } = await owner.query(
      `SELECT * FROM api.bind_report_section_source($1, $2, $3, $4::jsonb)`,
      [WS_A, section.id, revAId, JSON.stringify({ blockId: BLOCK_ID })],
    )
    const bound = rows[0]
    expect(bound.source_revision_id).toBe(revAId)
    expect(bound.validation_status).toBe('valid')
    expect(bound.frozen_payload.block.id).toBe(BLOCK_ID)
    expect(bound.frozen_payload.revisionDigest).toMatch(/^[0-9a-f]{64}$/)
  })

  it('flags a missing block as missing_source', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Missing source report')
    const section = await addSection(
      owner,
      report.id,
      'Missing',
      'revision_block',
    )
    const { rows } = await owner.query(
      `SELECT * FROM api.bind_report_section_source($1, $2, $3, $4::jsonb)`,
      [WS_A, section.id, revAId, JSON.stringify({ blockId: 'does-not-exist' })],
    )
    expect(rows[0].validation_status).toBe('missing_source')
    expect(rows[0].validation_detail.blockId).toBe('does-not-exist')
  })

  it('flags a locked source record as locked but still freezes evidence', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Locked source report')
    const section = await addSection(
      owner,
      report.id,
      'Locked',
      'revision_block',
    )
    const { rows } = await owner.query(
      `SELECT * FROM api.bind_report_section_source($1, $2, $3, '{}'::jsonb)`,
      [WS_A, section.id, lockedRevId],
    )
    expect(rows[0].validation_status).toBe('locked')
    expect(rows[0].frozen_payload.revisionDigest).toMatch(/^[0-9a-f]{64}$/)
  })

  it('rejects cross-workspace binding', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Cross bind report')
    const section = await addSection(owner, report.id, 'X')
    const ownerB = await asAuthenticated(OWNER_B, WS_B)
    await expectDenied(
      ownerB.query(
        `SELECT * FROM api.bind_report_section_source($1, $2, $3, '{}'::jsonb)`,
        [WS_A, section.id, revAId],
      ),

      '42501',
    )
  })
})

describe('OPS-007 validate_report', () => {
  it('makes an all-free-text report ready to export', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Ready report')
    await addSection(owner, report.id, 'Executive summary')
    await addSection(owner, report.id, 'Conclusions')

    const { rows } = await owner.query(
      `SELECT * FROM api.validate_report($1, $2)`,
      [WS_A, report.id],
    )
    const summary = rows[0].validate_report
    expect(summary).toMatchObject({
      sections: 2,
      valid: 2,
      missingSource: 0,
      stale: 0,
      locked: 0,
      ready: true,
    })
  })

  it('reports stale live references and missing sources', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Validation report')

    await addSection(owner, report.id, 'Stale section', 'revision_block')

    const validSec = await addSection(
      owner,
      report.id,
      'Valid section',
      'revision_block',
    )
    await owner.query(
      `SELECT * FROM api.bind_report_section_source($1, $2, $3, $4::jsonb)`,
      [WS_A, validSec.id, revAId, JSON.stringify({ blockId: BLOCK_ID })],
    )
    const { rows } = await owner.query(
      `SELECT * FROM api.validate_report($1, $2)`,
      [WS_A, report.id],
    )
    const summary = rows[0].validate_report
    expect(summary.sections).toBe(2)
    expect(summary.valid).toBe(1)
    expect(summary.stale).toBe(1)
    expect(summary.ready).toBe(false)
  })
})

describe('OPS-007 generate_report (deterministic)', () => {
  it('produces an HTML document, records a checksum, and is deterministic', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Deterministic report')
    const section = await addSection(
      owner,
      report.id,
      'Methods',
      'revision_block',
    )
    await owner.query(
      `SELECT * FROM api.bind_report_section_source($1, $2, $3, $4::jsonb)`,
      [WS_A, section.id, revAId, JSON.stringify({ blockId: BLOCK_ID })],
    )

    const { rows: gen1Rows } = await owner.query(
      `SELECT * FROM api.generate_report($1, $2, 'html')`,
      [WS_A, report.id],
    )
    const gen1 = gen1Rows[0]
    expect(gen1.output_format).toBe('html')
    expect(gen1.output_checksum).toMatch(/^[0-9a-f]{64}$/)
    expect(Number(gen1.output_size_bytes)).toBeGreaterThan(0)
    expect(gen1.actor_user_id).toBe(OWNER_A)
    expect(gen1.output_html).toContain('Deterministic report')
    expect(gen1.output_html).toContain('<!DOCTYPE html>')
    expect(gen1.report_version).toBe(1)

    const { rows: gen2Rows } = await owner.query(
      `SELECT * FROM api.generate_report($1, $2, 'html')`,
      [WS_A, report.id],
    )
    expect(gen2Rows[0].output_checksum).toBe(gen1.output_checksum)
  })

  it('changes the checksum when the section order changes', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Reorder checksum report')
    const s1 = await addSection(owner, report.id, 'Alpha', 'free_text')
    const s2 = await addSection(owner, report.id, 'Beta', 'free_text')
    const { rows: genA } = await owner.query(
      `SELECT * FROM api.generate_report($1, $2, 'html')`,
      [WS_A, report.id],
    )
    await owner.query(`SELECT api.reorder_report_sections($1, $2, $3::jsonb)`, [
      WS_A,
      report.id,
      JSON.stringify([s2.id, s1.id]),
    ])
    const { rows: genB } = await owner.query(
      `SELECT * FROM api.generate_report($1, $2, 'html')`,
      [WS_A, report.id],
    )
    expect(genA[0].output_checksum).not.toBe(genB[0].output_checksum)
  })

  it('deterministically regenerates from a locked source revision', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Locked regenerate report')
    const section = await addSection(
      owner,
      report.id,
      'Locked methods',
      'revision_block',
    )
    await owner.query(
      `SELECT * FROM api.bind_report_section_source($1, $2, $3, '{}'::jsonb)`,
      [WS_A, section.id, lockedRevId],
    )
    const { rows: g1 } = await owner.query(
      `SELECT * FROM api.generate_report($1, $2, 'html')`,
      [WS_A, report.id],
    )
    const { rows: g2 } = await owner.query(
      `SELECT * FROM api.generate_report($1, $2, 'html')`,
      [WS_A, report.id],
    )
    expect(g2[0].output_checksum).toBe(g1[0].output_checksum)
  })

  it('rejects cross-workspace generation', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Cross gen report')
    const ownerB = await asAuthenticated(OWNER_B, WS_B)
    await expectDenied(
      ownerB.query(`SELECT * FROM api.generate_report($1, $2, 'html')`, [
        WS_A,
        report.id,
      ]),
      '42501',
    )
  })
})

describe('report builder: sections that hold a notebook block', () => {
  const words = (text: string) => ({
    type: 'rich_text',
    payload: {
      doc: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      },
    },
  })

  const addBlock = async (
    client: Client,
    reportId: string,
    content: object,
    position: number | null = null,
  ): Promise<Record<string, any>> => {
    const { rows } = await client.query(
      `SELECT * FROM api.add_report_section($1, $2, '', 'words', p_content => $3::jsonb, p_position => $4)`,
      [WS_A, reportId, JSON.stringify(content), position],
    )
    return rows[0]
  }

  it('adds a block with no heading, at a place, and moves the rest down', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Block report')
    const first = await addSection(owner, report.id, 'First')
    const last = await addSection(owner, report.id, 'Last')
    const block = await addBlock(owner, report.id, words('Between'), 1)
    expect(block).toMatchObject({ content: words('Between'), version: 1 })
    const { rows } = await owner.query(
      `SELECT id FROM api.report_sections WHERE report_id=$1 ORDER BY position`,
      [report.id],
    )
    expect(rows.map(({ id }) => id)).toEqual([first.id, block.id, last.id])
    await expect(addSection(owner, report.id, ' ')).rejects.toMatchObject({
      code: 'SB044',
    })
  })

  it('refuses a save over someone else’s newer one', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Versions report')
    const block = await addBlock(owner, report.id, words('One'))
    const save = (text: string, version: number) =>
      owner.query(
        `SELECT * FROM api.update_report_section($1, $2, p_content => $3::jsonb, p_expected_version => $4)`,
        [WS_A, block.id, JSON.stringify(words(text)), version],
      )
    const { rows } = await save('Two', 1)
    expect(rows[0]).toMatchObject({ content: words('Two'), version: 2 })
    await expect(save('Three', 1)).rejects.toMatchObject({ code: 'SB001' })
    // Moving a section changes nothing it says.
    const other = await addBlock(owner, report.id, words('Other'))
    await owner.query(`SELECT api.reorder_report_sections($1, $2, $3::jsonb)`, [
      WS_A,
      report.id,
      JSON.stringify([other.id, block.id]),
    ])
    const { rows: moved } = await owner.query(
      `SELECT version, position FROM api.report_sections WHERE id=$1`,
      [block.id],
    )
    expect(moved[0]).toEqual({ version: 2, position: 1 })
  })

  it('takes new words for a text block and refuses them for another kind', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Words report')
    const text = await addBlock(owner, report.id, words('Old'))
    const { rows } = await owner.query(
      `SELECT * FROM api.update_report_section($1, $2, p_title => 'New', p_description => 'Newer words')`,
      [WS_A, text.id],
    )
    expect(rows[0]).toMatchObject({
      title: 'New',
      description: 'Newer words',
      content: null,
    })
    const list = await addBlock(owner, report.id, {
      type: 'checklist',
      payload: { items: [] },
    })
    await expect(
      owner.query(
        `SELECT * FROM api.update_report_section($1, $2, p_description => 'Words')`,
        [WS_A, list.id],
      ),
    ).rejects.toMatchObject({ code: 'SB047' })
  })

  it('keeps lab-work blocks, and blocks beside a result, out', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Kinds report')
    await expect(
      addBlock(owner, report.id, { type: 'procedure_step', payload: {} }),
    ).rejects.toMatchObject({ code: '23514' })
    const result = await addSection(
      owner,
      report.id,
      'Result',
      'revision_block',
    )
    await expect(
      owner.query(
        `SELECT * FROM api.update_report_section($1, $2, p_content => $3::jsonb)`,
        [WS_A, result.id, JSON.stringify(words('No'))],
      ),
    ).rejects.toMatchObject({ code: '23514' })
  })

  it('keeps the block in what a download is made from', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Kept report')
    await addBlock(owner, report.id, words('Kept'))
    const { rows } = await owner.query(
      `SELECT generation_inputs FROM api.generate_report($1, $2, 'html')`,
      [WS_A, report.id],
    )
    expect(rows[0].generation_inputs.sections[0].content).toEqual(words('Kept'))
  })
})

describe('report builder: remove a section, safe generated HTML', () => {
  it('removes a section and closes the gap in positions', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Removal report')
    const first = await addSection(owner, report.id, 'First')
    const second = await addSection(owner, report.id, 'Second')
    const third = await addSection(owner, report.id, 'Third')
    await owner.query(`SELECT api.remove_report_section($1, $2)`, [
      WS_A,
      second.id,
    ])
    const { rows } = await owner.query(
      `SELECT id, title, position FROM api.report_sections WHERE report_id = $1 ORDER BY position`,
      [report.id],
    )
    expect(rows.map((r) => [r.id, r.position])).toEqual([
      [first.id, 0],
      [third.id, 1],
    ])
  })

  it('refuses to remove a section from another workspace or a missing one', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Removal report 2')
    const section = await addSection(owner, report.id, 'Keep me')
    const other = await asAuthenticated(OWNER_B, WS_B)
    await expect(
      other.query(`SELECT api.remove_report_section($1, $2)`, [
        WS_B,
        section.id,
      ]),
    ).rejects.toMatchObject({ code: 'SB048' })
    await expect(
      owner.query(`SELECT api.remove_report_section($1, $2)`, [
        WS_A,
        '00000000-0000-4000-8000-000000000999',
      ]),
    ).rejects.toMatchObject({ code: 'SB048' })
  })

  it('keeps the sections of a locked report as they were, but still lets them be checked', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Locked report')
    const section = await addSection(owner, report.id, 'Fixed')
    const { rows: frozen } = await migrator.query(
      `INSERT INTO api.revisions (record_id, structure_version, metadata_version, metadata_snapshot, block_snapshot, reason, created_by_user_id) VALUES
        ($1, 1, 1, '{"title":"Locked report"}'::jsonb, '[]'::jsonb, 'submit', '${OWNER_A}') RETURNING id::text`,
      [report.record_id],
    )
    await migrator.query(
      `UPDATE api.records SET locked_at = now(), locked_by_revision_id = $2 WHERE id = $1`,
      [report.record_id, frozen[0].id],
    )
    await expect(
      owner.query(
        `SELECT * FROM api.update_report_section($1, $2, 'Changed')`,
        [WS_A, section.id],
      ),
    ).rejects.toMatchObject({ code: 'SB011' })
    await expect(addSection(owner, report.id, 'Another')).rejects.toMatchObject(
      { code: 'SB011' },
    )
    await expect(
      owner.query(`SELECT api.remove_report_section($1, $2)`, [
        WS_A,
        section.id,
      ]),
    ).rejects.toMatchObject({ code: 'SB011' })
    const { rows } = await owner.query(
      `SELECT api.validate_report($1, $2) AS summary`,
      [WS_A, report.id],
    )
    expect(rows[0].summary.sections).toBe(1)
  })

  it('escapes what people typed and shows the words of a frozen block', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, '<script>alert(1)</script> Report')
    const { rows: described } = await owner.query(
      `SELECT * FROM api.add_report_section($1, $2, $3, $4, 'text', 'free_text')`,
      [WS_A, report.id, 'A & B', '<img src=x onerror=alert(1)> done'],
    )
    expect(described[0].id).toBeTruthy()
    const section = await addSection(
      owner,
      report.id,
      'Methods',
      'revision_block',
    )
    await owner.query(
      `SELECT * FROM api.bind_report_section_source($1, $2, $3, $4::jsonb)`,
      [
        WS_A,
        section.id,
        revAId,
        JSON.stringify({
          blockId: BLOCK_ID,
          recordIdentifier: 'EXP-2025-OPS7',
        }),
      ],
    )
    const { rows } = await owner.query(
      `SELECT output_html FROM api.generate_report($1, $2, 'html')`,
      [WS_A, report.id],
    )
    const html: string = rows[0].output_html
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; Report')
    expect(html).toContain('A &amp; B')
    expect(html).toContain('From EXP-2025-OPS7')
    expect(html).toContain('Frozen methods')
  })
})

describe('OPS-007 report_generations audit + RLS', () => {
  it('records the generation row and enforces read isolation', async () => {
    const owner = await asAuthenticated(OWNER_A, WS_A)
    const report = await createReport(owner, 'Audit report')
    await owner.query(`SELECT * FROM api.generate_report($1, $2, 'html')`, [
      WS_A,
      report.id,
    ])
    const { rows: ownGens } = await owner.query(
      `SELECT count(*)::int AS n FROM api.report_generations WHERE report_id=$1`,
      [report.id],
    )
    expect(ownGens[0].n).toBeGreaterThanOrEqual(1)

    const ownerB = await asAuthenticated(OWNER_B, WS_B)
    const { rows: crossGens } = await ownerB.query(
      `SELECT count(*)::int AS n FROM api.report_generations WHERE report_id=$1`,
      [report.id],
    )
    expect(crossGens[0].n).toBe(0)
  })
})
