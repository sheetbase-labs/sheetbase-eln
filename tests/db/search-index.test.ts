import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { BLOCK_TYPES } from '#/lib/blocks/registry'

import { prepareTestDatabase } from './helpers'

const WS = '0d052000-0000-4000-8000-00000000000a'
const OPEN = '0d052000-0000-4000-8000-0000000001a1'
const CLOSED = '0d052000-0000-4000-8000-0000000001a2'
const ADMIN = 'si-admin'
const AUTHOR = 'si-author'
const MEMBER = 'si-member'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function actor(userId: string): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('set role authenticated')
  await client.query(`select set_config('request.jwt.claims',$1,false)`, [
    JSON.stringify({ sub: userId, workspace_id: WS, role: 'authenticated' }),
  ])
  return client
}

async function ids(
  client: Client,
  query: string,
  extra = '',
): Promise<string[]> {
  const { rows } = await client.query<{ identifier: string }>(
    `select identifier from api.search(p_query := $1::text${extra}, p_limit := 100)`,
    [query],
  )
  return rows.map((r) => r.identifier).sort()
}

async function record(
  identifier: string,
  title: string,
  opts: { project?: string; kind?: string; status?: string; by?: string } = {},
): Promise<string> {
  const { rows } = await migrator.query<{ id: string }>(
    `insert into api.records(workspace_id,project_id,kind,identifier,title,status,created_by_user_id)
     values($1,$2,$3,$4,$5,$6,$7) returning id`,
    [
      WS,
      opts.project ?? null,
      opts.kind ?? 'experiment',
      identifier,
      title,
      opts.status ?? 'in_progress',
      opts.by ?? ADMIN,
    ],
  )
  return rows[0].id
}

async function block(
  recordId: string,
  type: string,
  payload: unknown,
  order = 1,
): Promise<void> {
  await migrator.query(
    `insert into api.blocks(record_id,type,payload,"order",created_by_user_id) values($1,$2,$3::jsonb,$4,$5)`,
    [recordId, type, JSON.stringify(payload), order, ADMIN],
  )
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  for (const u of [ADMIN, AUTHOR, MEMBER]) {
    await migrator.query(
      `insert into internal."user"(id,name,email,"emailVerified") values($1,$1,$2,true)`,
      [u, `${u}@test.invalid`],
    )
  }
  await migrator.query(
    `insert into api.workspaces(id,slug,name) values($1,'si','Search index')`,
    [WS],
  )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role)
     values($1,$2,'owner'),($1,$3,'member'),($1,$4,'member')`,
    [WS, ADMIN, AUTHOR, MEMBER],
  )
  await migrator.query(
    `insert into api.projects(id,workspace_id,key,title,lead_user_id) values
       ($1,$3,'SIA','Open project',$4),($2,$3,'SIB','Closed project',$4)`,
    [OPEN, CLOSED, WS, ADMIN],
  )

  await migrator.query(
    `insert into api.project_access(workspace_id,project_id,user_id,can_view,granted_by_user_id)
     values($1,$2,$3,true,$3),($1,$2,$4,true,$3),($1,$2,$5,true,$3),($1,$6,$3,true,$3)
     on conflict do nothing`,
    [WS, OPEN, ADMIN, AUTHOR, MEMBER, CLOSED],
  )
})

afterAll(async () => {
  for (const c of clients) await c.end()
  await migrator.end()
})

describe('visibility mirrors the source tables', () => {
  let draft: string
  beforeAll(async () => {
    await record('SI-OPEN-1', 'Quokka assay open', { project: OPEN })
    await record('SI-CLOSED-1', 'Quokka assay closed', { project: CLOSED })
    draft = await record('SI-DRAFT-1', 'Quokka draft notebook', {
      project: OPEN,
      status: 'draft',
      by: AUTHOR,
    })
    const author = await actor(AUTHOR)
    await author.query(
      `select api.create_record_comment($1, 'record', '{}'::jsonb, 'quokka comment on the draft')`,
      [draft],
    )
  })

  it('shows a member without access to a project nothing from it', async () => {
    const member = await actor(MEMBER)
    expect(await ids(member, 'quokka')).toEqual(['SI-OPEN-1'])
  })

  it('shows a draft experiment, and the comments on it, to its author only', async () => {
    const author = await actor(AUTHOR)
    const found = await ids(author, 'quokka')
    expect(found).toContain('SI-DRAFT-1')
    const { rows } = await author.query(
      `select 1 from api.search(p_query := 'quokka comment', p_result_type := 'comment')`,
    )
    expect(rows).toHaveLength(1)
    const member = await actor(MEMBER)
    const { rows: hidden } = await member.query(
      `select 1 from api.search(p_query := 'quokka comment', p_result_type := 'comment')`,
    )
    expect(hidden).toHaveLength(0)
  })

  it('shows an admin everything', async () => {
    const admin = await actor(ADMIN)
    expect((await ids(admin, 'quokka')).filter(Boolean)).toEqual([
      'SI-CLOSED-1',
      'SI-DRAFT-1',
      'SI-OPEN-1',
    ])
  })

  it('does not index email addresses', async () => {
    const admin = await actor(ADMIN)
    expect(await ids(admin, 'test.invalid')).toEqual([])
  })
})

describe('what each block type contributes', () => {
  const SAMPLES: Record<string, unknown> = {
    rich_text: {
      doc: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'zebrafinch ' },
              { type: 'text', text: 'incubation', marks: [{ type: 'bold' }] },
            ],
          },
        ],
      },
    },
    checklist: { items: [{ text: 'zebrafinch item', checked: false }] },
    linked_record: {
      targetKind: 'sample',
      targetIdentifier: 'SMP-ZEBRA',
      linkType: 'uses',
      label: 'zebrafinch sample',
    },
    callout: { text: 'zebrafinch warning', variant: 'warning' },
    conclusion: { text: 'zebrafinch result', verdict: 'supported' },
    sheet: { instanceId: '0d052000-0000-4000-8000-0000000000ff' },
    chart: { title: 'zebrafinch chart', spec: {} },
    analysis: { title: 'zebrafinch analysis' },
    plate_map: {
      title: 'zebrafinch plate',
      spec: { wells: [{ wellCode: 'A1', role: 'blank' }] },
    },
    file: {
      fileRecordId: '0d052000-0000-4000-8000-0000000000fe',
      fileIdentifier: 'FILE-ZEBRA',
      displayName: 'zebrafinch.csv',
      mediaType: 'text/csv',
      byteSize: 1,
    },
    metric: { label: 'zebrafinch yield', value: 4, unit: '%' },
    procedure_step: { text: 'zebrafinch step', note: 'done' },
    protocol_reference: {
      protocolIdentifier: 'PRT-ZEBRA',
      protocolTitle: 'zebrafinch protocol',
      version: '2',
      approvalStatus: 'approved',
    },
    materials: {
      items: [
        {
          identifier: 'MAT-ZEBRA',
          title: 'zebrafinch buffer',
          unit: { symbol: 'mL' },
        },
      ],
    },
    pipeline_output: { label: 'zebrafinch output' },
    signature_request: {
      requestedUserName: 'zebrafinch signer',
      meaning: 'reviewed',
      note: '',
    },
    corrective_actions: {
      items: [{ action: 'zebrafinch fix', ownerName: 'Pat', status: 'open' }],
    },
    dataset_import: { sheetName: 'zebrafinch sheet' },
    structure: {
      title: 'zebrafinch target',
      name: 'Aspirin',
      formula: 'C9H8O4',
      molfile: 'not words',
    },
    gate: {
      label: 'zebra confluence check',
      mode: 'warn',
      conditions: [{ kind: 'samples_linked', min: 2 }],
    },
    reaction: {
      title: 'zebrafinch acetylation',
      rows: [{ id: 'r1', role: 'reactant', name: 'Salicylic acid' }],
    },
    code_cell: {
      language: 'sql',
      source: 'select * from zebra',
      inputs: [{ alias: 'zebra', label: 'Readings' }],
      output: null,
    },
    plugin: { plugin: 'colony-counter', block: 'counter', state: { count: 3 } },
    plate_run: {
      runId: '00000000-0000-4000-8000-0000000000aa',
      pinned: { reference: 'PLR-0001', name: 'zebrafinch screen' },
    },
  }

  it('has a sample for every block type', () => {
    expect(Object.keys(SAMPLES).sort()).toEqual([...BLOCK_TYPES].sort())
  })

  it.each(BLOCK_TYPES.map((t) => [t]))(
    '%s yields readable text',
    async (type) => {
      const { rows } = await migrator.query<{ t: string }>(
        `select internal.block_search_text($1, $2::jsonb) t`,
        [type, JSON.stringify(SAMPLES[type])],
      )
      const text = rows[0].t

      if (type !== 'sheet' && type !== 'plugin')
        expect(text.toLowerCase()).toContain(
          type === 'dataset_import' || type === 'pipeline_output'
            ? 'zebrafinch'
            : type === 'linked_record'
              ? 'smp-zebra'
              : 'zebra',
        )

      expect(text).not.toMatch(/\b(paragraph|doc|payload|targetKind|marks)\b/)
    },
  )

  it('reads a rich-text paragraph the way it is written', async () => {
    const { rows } = await migrator.query<{ t: string }>(
      `select internal.block_search_text('rich_text', $1::jsonb) t`,
      [JSON.stringify(SAMPLES.rich_text)],
    )
    expect(rows[0].t).toBe('zebrafinch incubation')
  })

  it('falls back to string values for an unknown type', async () => {
    const { rows } = await migrator.query<{ t: string }>(
      `select internal.block_search_text('quantum_state', '{"label":"entangled"}'::jsonb) t`,
    )
    expect(rows[0].t).toBe('entangled')
  })
})

describe('keeping the index current', () => {
  it('finds a notebook by its block text and by a renamed link target', async () => {
    const target = await record('SI-TGT-1', 'Original target name', {
      project: OPEN,
    })
    const nb = await record('SI-NB-1', 'Notebook with a link', {
      project: OPEN,
    })
    await block(nb, 'linked_record', {
      targetKind: 'sample',
      targetIdentifier: 'SI-TGT-1',
      linkType: 'uses',
      targetId: target,
    })
    await block(
      nb,
      'rich_text',
      {
        doc: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'ocelot lysate' }],
            },
          ],
        },
      },
      2,
    )
    const admin = await actor(ADMIN)
    expect(await ids(admin, 'ocelot')).toEqual(['SI-NB-1'])
    expect(await ids(admin, 'Original')).toContain('SI-NB-1')

    await migrator.query(
      `update api.records set title = 'Renamed marmoset target' where id = $1`,
      [target],
    )
    expect(await ids(admin, 'marmoset')).toEqual(['SI-NB-1', 'SI-TGT-1'])
    expect(await ids(admin, 'Original')).toEqual([])
  })

  it('drops a deleted record from the index', async () => {
    const r = await record('SI-DEL-1', 'Platypus to delete', { project: OPEN })
    const admin = await actor(ADMIN)
    expect(await ids(admin, 'platypus')).toEqual(['SI-DEL-1'])
    await migrator.query(
      `update api.records set deleted_at = now() where id = $1`,
      [r],
    )
    expect(await ids(admin, 'platypus')).toEqual([])
  })

  it('rebuilds to the same rows (the backfill and the triggers agree)', async () => {
    const before = await migrator.query(
      `select object_type, object_id, tsv::text, body from api.search_documents order by 1, 2`,
    )
    await migrator.query(`select internal.search_reindex_all()`)
    const after = await migrator.query(
      `select object_type, object_id, tsv::text, body from api.search_documents order by 1, 2`,
    )
    expect(after.rows).toEqual(before.rows)
  })
})

describe('the query', () => {
  beforeAll(async () => {
    await record('DS-0311-X', 'Chromatography fractions', { project: OPEN })
    await record('SI-Q-2', 'Buffer exchange with tris', { project: OPEN })
    await record('SI-Q-3', 'Buffer exchange only', { project: OPEN })
    await record('SI-Q-4', 'Tris alone', { project: OPEN })
  })

  it('excludes a -word', async () => {
    const admin = await actor(ADMIN)
    expect(await ids(admin, 'buffer -tris')).toEqual(['SI-Q-3'])
  })

  it('reads OR', async () => {
    const admin = await actor(ADMIN)
    expect(await ids(admin, 'buffer OR tris')).toEqual([
      'SI-Q-2',
      'SI-Q-3',
      'SI-Q-4',
    ])
  })

  it('reads a quoted phrase', async () => {
    const admin = await actor(ADMIN)
    expect(await ids(admin, '"buffer exchange"')).toEqual(['SI-Q-2', 'SI-Q-3'])
  })

  it('matches the word being typed as a prefix', async () => {
    const admin = await actor(ADMIN)
    expect(await ids(admin, 'chrom')).toEqual(['DS-0311-X'])
  })

  it('finds an identifier from its first characters', async () => {
    const admin = await actor(ADMIN)
    expect(await ids(admin, 'DS-03')).toEqual(['DS-0311-X'])
    expect(await ids(admin, '0311')).toEqual(['DS-0311-X'])
  })

  it('finds a lot number written in the text by its number alone', async () => {
    const admin = await actor(ADMIN)
    const buffer = await record('SI-LOT-1', 'Rinse solution', { project: OPEN })
    await block(buffer, 'callout', {
      text: 'Lot L-73519, catalogue M-48206',
      variant: 'info',
    })
    for (const query of [
      '73519',
      '735',
      'L-73519',
      'rinse 73519',
      '73519 rinse',
      '"73519"',
      '48206',
    ]) {
      expect(await ids(admin, query), query).toEqual(['SI-LOT-1'])
    }
    expect(await ids(admin, 'rinse -73519')).toEqual([])
    const { rows } = await admin.query<{ matched_context: string }>(
      `select matched_context from api.search(p_query := '73519', p_limit := 1)`,
    )
    expect(rows[0].matched_context).toMatch(/<b>L-73519<\/b>/)
  })

  it('puts the record with that number in its ID first', async () => {
    const admin = await actor(ADMIN)
    await record('SI-64027', 'Titration', { project: OPEN })
    const repeat = await record('SI-REF-1', 'Repeat', { project: OPEN })
    await block(repeat, 'callout', {
      text: 'SI-64027 SI-64027 SI-64027',
      variant: 'info',
    })
    const { rows } = await admin.query<{ identifier: string }>(
      `select identifier from api.search(p_query := '64027', p_limit := 10)`,
    )
    expect(rows.map((r) => r.identifier)).toEqual(['SI-64027', 'SI-REF-1'])
  })

  it('does not take a short number for the day or month of a date', async () => {
    const admin = await actor(ADMIN)
    const dated = await record('SI-DATED', 'Expiry check', { project: OPEN })
    await block(dated, 'callout', {
      text: 'Expires 2027-12-30',
      variant: 'info',
    })
    expect(await ids(admin, 'expiry 30')).toEqual([])
    expect(await ids(admin, 'expiry 2027')).toEqual(['SI-DATED'])
  })

  it('browses by recency when the query is empty', async () => {
    const admin = await actor(ADMIN)
    const { rows } = await admin.query(
      `select 1 from api.search(p_query := '', p_limit := 5)`,
    )
    expect(rows).toHaveLength(5)
  })
})

describe('the filter tree', () => {
  const group = (combinator: string, ...children: unknown[]) => ({
    type: 'group',
    combinator,
    children,
  })
  const cond = (field: string, operator: string, value?: unknown) => ({
    type: 'condition',
    field,
    operator,
    value,
  })

  async function filtered(
    filter: unknown,
    query = 'buffer',
  ): Promise<string[]> {
    const admin = await actor(ADMIN)
    const { rows } = await admin.query<{ identifier: string }>(
      `select identifier from api.search(p_query := $1::text, p_filter := $2::jsonb, p_limit := 100)`,
      [query, JSON.stringify(filter)],
    )
    return rows.map((r) => r.identifier).sort()
  }

  it('combines AND, OR and NOT', async () => {
    expect(
      await filtered(
        group(
          'AND',
          cond('type', 'eq', 'record'),
          cond('kind', 'eq', 'experiment'),
        ),
      ),
    ).toEqual(['SI-Q-2', 'SI-Q-3'])
  })

  it('NOT means none of the children match', async () => {
    expect(
      await filtered(group('NOT', cond('status', 'eq', 'in_progress'))),
    ).toEqual([])
    expect(
      await filtered(
        group('OR', cond('status', 'eq', 'nope'), cond('project', 'eq', OPEN)),
      ),
    ).toEqual(['SI-Q-2', 'SI-Q-3'])
  })

  it('filters on tags, dates, archived and fields', async () => {
    await migrator.query(
      `update api.records set tags = array['wet-lab'] where identifier = 'SI-Q-2'`,
    )
    expect(await filtered(cond('tags', 'eq', 'wet-lab'))).toEqual(['SI-Q-2'])
    expect(await filtered(cond('updated', 'withinLastDays', 1))).toEqual([
      'SI-Q-2',
      'SI-Q-3',
    ])
    expect(await filtered(cond('created', 'lt', '2000-01-01'))).toEqual([])
    expect(await filtered(cond('archived', 'eq', false))).toEqual([
      'SI-Q-2',
      'SI-Q-3',
    ])
    expect(await filtered(cond('fields.locked', 'eq', false))).toEqual([
      'SI-Q-2',
      'SI-Q-3',
    ])
  })

  it('treats an empty group as no filter', async () => {
    expect(await filtered(group('AND'))).toEqual(['SI-Q-2', 'SI-Q-3'])
  })

  it.each([
    ['unknown field', cond('password', 'eq', 'x')],
    ['unknown operator', cond('status', 'drop', 'x')],
    ['unknown combinator', group('XOR', cond('status', 'eq', 'x'))],
    ['a bad date', cond('created', 'gt', 'tomorrow-ish')],
    ['a quote that tries to escape', cond("fields.a'b", 'eq', 'x')],
  ])('rejects %s with 22023', async (_name, filter) => {
    const admin = await actor(ADMIN)
    await expect(
      admin.query(
        `select * from api.search(p_query := 'buffer', p_filter := $1::jsonb)`,
        [JSON.stringify(filter)],
      ),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('rejects a filter that nests too deep or has too many conditions', async () => {
    let deep: unknown = cond('status', 'eq', 'x')
    for (let i = 0; i < 6; i++) deep = group('AND', deep)
    const admin = await actor(ADMIN)
    await expect(
      admin.query(`select * from api.search(p_filter := $1::jsonb)`, [
        JSON.stringify(deep),
      ]),
    ).rejects.toMatchObject({ code: '22023' })
    const wide = group(
      'AND',
      ...Array.from({ length: 51 }, () => cond('status', 'eq', 'x')),
    )
    await expect(
      admin.query(`select * from api.search(p_filter := $1::jsonb)`, [
        JSON.stringify(wide),
      ]),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('keeps a value from becoming SQL', async () => {
    const ok = await filtered(
      cond('kind', 'eq', "x'; drop table api.records; --"),
    )
    expect(ok).toEqual([])
    const admin = await actor(ADMIN)
    const { rows } = await admin.query(
      `select count(*)::int n from api.records`,
    )
    expect(rows[0].n).toBeGreaterThan(0)
  })
})

describe('facets', () => {
  it('add up to the search total for text, filtered and browse queries', async () => {
    const admin = await actor(ADMIN)
    const filter = JSON.stringify({
      type: 'group',
      combinator: 'NOT',
      children: [
        { type: 'condition', field: 'project', operator: 'eq', value: CLOSED },
      ],
    })
    for (const q of ['quokka', 'buffer OR tris', 'chrom', '']) {
      const { rows: total } = await admin.query<{ n: string }>(
        `select coalesce(max(total_count), 0) n from api.search(p_query := $1::text, p_filter := $2::jsonb, p_limit := 1)`,
        [q, filter],
      )
      const { rows: facets } = await admin.query<{ n: string }>(
        `select coalesce(sum(match_count), 0) n from api.search_facets(p_query := $1::text, p_filter := $2::jsonb)`,
        [q, filter],
      )
      expect(Number(facets[0].n), q).toBe(Number(total[0].n))
    }
  })
})

describe('office files embedded in a notebook', () => {
  let fileId: string
  let notebookId: string
  let blockId: string

  async function fileVersion(
    recordId: string,
    version: number,
    text: string,
    previous: string | null,
    name = 'plate-reader.xlsx',
  ): Promise<string> {
    const key = `${WS}/${recordId}/${String(version).padStart(32, '0')}`
    const { rows } = await migrator.query<{ id: string }>(
      `insert into api.file_objects(workspace_id,record_id,storage_key,display_name,media_type,byte_size,
         status,storage_backend,version,previous_version_id,extracted_text,created_by_user_id)
       values($1,$2,$3,$4,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',10,
         'active','local',$5,$6,$7,$8) returning id`,
      [WS, recordId, key, name, version, previous, text, ADMIN],
    )
    return rows[0].id
  }

  async function fileBlock(
    recordId: string,
    payload: Record<string, unknown>,
    order: number,
  ): Promise<string> {
    const { rows: target } = await migrator.query<{ identifier: string }>(
      `select identifier from api.records where id = $1`,
      [payload.fileRecordId],
    )
    const { rows } = await migrator.query<{ id: string }>(
      `insert into api.blocks(record_id,type,payload,"order",created_by_user_id)
       values($1,'file',$2::jsonb,$3,$4) returning id`,
      [
        recordId,
        JSON.stringify({
          fileIdentifier: target[0].identifier,
          mediaType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          byteSize: 10,
          ...payload,
        }),
        order,
        ADMIN,
      ],
    )
    return rows[0].id
  }

  async function hits(client: Client, query: string) {
    const { rows } = await client.query<{
      identifier: string
      result_type: string
      matched_field: string
      matched_file_name: string | null
      matched_block_id: string | null
      matched_context: string
    }>(
      `select identifier, result_type, matched_field, matched_file_name, matched_block_id, matched_context
         from api.search(p_query := $1::text, p_limit := 100)`,
      [query],
    )
    return rows
  }

  beforeAll(async () => {
    fileId = await record('SI-XLS-FILE', 'Plate reader export', {
      project: OPEN,
      kind: 'file',
    })
    const v1 = await fileVersion(
      fileId,
      1,
      'Sheet1\nsample absorbance aardvarkine 0.42',
      null,
    )
    await fileVersion(fileId, 2, 'Sheet1\nsample absorbance okapine 0.43', v1)
    notebookId = await record('SI-XLS-EXP', 'Titration run', { project: OPEN })
    blockId = await fileBlock(
      notebookId,
      {
        fileRecordId: fileId,
        displayName: 'plate-reader.xlsx',
        fileVersion: 1,
      },
      1,
    )
    await block(
      notebookId,
      'rich_text',
      { doc: { type: 'doc', content: [] } },
      2,
    )
  })

  it('finds the notebook by the text of the file version its block shows', async () => {
    const admin = await actor(ADMIN)
    const found = (await hits(admin, 'aardvarkine')).find(
      (h) => h.identifier === 'SI-XLS-EXP',
    )
    expect(found?.result_type).toBe('record')
    expect(found?.matched_field).toBe('embedded_file')
    expect(found?.matched_file_name).toBe('plate-reader.xlsx')
    expect(found?.matched_block_id).toBe(blockId)
    expect(found?.matched_context).toContain('<b>aardvarkine</b>')
  })

  it('does not find it by text that only a version it does not show holds', async () => {
    const admin = await actor(ADMIN)
    const found = await hits(admin, 'okapine')
    expect(found.map((h) => h.identifier)).not.toContain('SI-XLS-EXP')

    expect(found.map((h) => h.identifier)).toContain('SI-XLS-FILE')
  })

  it('follows the newest version while the block pins none', async () => {
    const unpinned = await record('SI-XLS-LATEST', 'Unpinned run', {
      project: OPEN,
    })
    const unpinnedBlock = await fileBlock(
      unpinned,
      { fileRecordId: fileId, displayName: 'plate-reader.xlsx' },
      1,
    )
    const admin = await actor(ADMIN)
    const found = (await hits(admin, 'okapine')).find(
      (h) => h.identifier === 'SI-XLS-LATEST',
    )
    expect(found?.matched_block_id).toBe(unpinnedBlock)
  })

  it('picks the block whose file matches when a notebook embeds several', async () => {
    const other = await record('SI-XLS-OTHER', 'Second file', {
      project: OPEN,
      kind: 'file',
    })
    await fileVersion(other, 1, 'Sheet1\nwombatine yield', null, 'yield.xlsx')
    const multi = await record('SI-XLS-MULTI', 'Two files', { project: OPEN })
    await fileBlock(
      multi,
      {
        fileRecordId: fileId,
        displayName: 'plate-reader.xlsx',
        fileVersion: 1,
      },
      1,
    )
    const second = await fileBlock(
      multi,
      { fileRecordId: other, displayName: 'yield.xlsx' },
      2,
    )
    const admin = await actor(ADMIN)
    const found = (await hits(admin, 'wombatine')).find(
      (h) => h.identifier === 'SI-XLS-MULTI',
    )
    expect(found?.matched_file_name).toBe('yield.xlsx')
    expect(found?.matched_block_id).toBe(second)
  })

  it('does not search a file from another project through a notebook', async () => {
    const hidden = await record('SI-XLS-HIDDEN-FILE', 'Closed export', {
      project: CLOSED,
      kind: 'file',
    })
    await fileVersion(
      hidden,
      1,
      'Sheet1\nplatypusine secret',
      null,
      'closed.xlsx',
    )
    const notebook = await record('SI-XLS-LEAK', 'Open notebook', {
      project: OPEN,
    })
    await fileBlock(
      notebook,
      { fileRecordId: hidden, displayName: 'closed.xlsx' },
      1,
    )
    const member = await actor(MEMBER)
    expect(await hits(member, 'platypusine')).toEqual([])
    const admin = await actor(ADMIN)
    const adminHits = await hits(admin, 'platypusine')
    expect(adminHits.map((h) => h.identifier)).not.toContain('SI-XLS-LEAK')
  })

  it('leaves other hits unlabelled', async () => {
    const admin = await actor(ADMIN)
    const plain = (await hits(admin, 'quokka'))[0]
    expect(plain.matched_file_name).toBeNull()
    expect(plain.matched_block_id).toBeNull()
  })
})
