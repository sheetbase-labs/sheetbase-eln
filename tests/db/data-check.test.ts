import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase, setActorJwt } from './helpers'

const WS = '15000000-0000-4000-8000-0000000000d1'
const OWNER = 'check-owner'
const VIEWER = 'check-viewer'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function actor(user: string) {
  const client = await asRole('authenticator')

  clients.push(client)
  await client.query('set role authenticated')
  await setActorJwt(client, user, WS)

  return client
}

async function addField(
  label: string,
  type: string,
  extra: { unit?: object; description?: string } = {},
) {
  const name = label.toLowerCase().replace(/[^a-z0-9]+/g, '_')

  const { rows } = await migrator.query(
    `insert into api.record_field_definitions
       (workspace_id,kind,field_name,label,description,display_order,logical_type,unit,lifecycle,created_by_user_id)
     values ($1,'sample',$2,$3,$4,(select coalesce(max(display_order),0)+1 from api.record_field_definitions where workspace_id=$1),$5,$6,'active',$7)
     returning id`,
    [
      WS,
      name,
      label,
      extra.description ?? null,
      type,
      extra.unit ? JSON.stringify(extra.unit) : null,
      OWNER,
    ],
  )

  return rows[0].id as string
}

type Finding = {
  key: string
  check: string
  subject_id: string
  subject_kind: string
  field_label: string
  suggestion: string
  known_unit: boolean | null
  dismissed: boolean
  draft_version: number | null
}

const report = async (client: Client) =>
  (await client.query(`select api.data_check_report() r`)).rows[0].r as {
    findings: Finding[]
    open: number
    in_draft: number
    dismissed: number
    summary: Record<string, number>
  }

let ic50: string
let purity: string
let passage: string
let titre: string
let assayModel: string
let materialText: string
let schemaId: string
const COLUMNS = {
  sample: '15000000-0000-4000-8000-0000000000e1',
  titre: '15000000-0000-4000-8000-0000000000e2',
}

// A dataset schema with one published version.
async function addDatasetSchema() {
  schemaId = (
    await migrator.query(
      `insert into api.dataset_schema_definitions(workspace_id,key,name,lifecycle,created_by_user_id)
       values ($1,'plate_read','Plate read','active',$2) returning id`,
      [WS, OWNER],
    )
  ).rows[0].id as string

  const version = (
    await migrator.query(
      `insert into api.dataset_schema_versions(schema_id,version,lifecycle,published_at,created_by_user_id)
       values ($1,1,'draft',null,$2) returning id`,
      [schemaId, OWNER],
    )
  ).rows[0].id as string

  for (const [i, [id, key, label, type]] of [
    [COLUMNS.sample, 'sample', 'Sample', 'text'],
    [COLUMNS.titre, 'titre', 'Titre (vg/mL)', 'decimal'],
  ].entries())
    await migrator.query(
      `insert into api.dataset_schema_version_fields(schema_version_id,field_id,key,label,logical_type,display_order)
       values ($1,$2,$3,$4,$5,$6)`,
      [version, id, key, label, type, i + 1],
    )
  await migrator.query(
    `update api.dataset_schema_versions set lifecycle='active', published_at=now() where id=$1`,
    [version],
  )
}

const datasetVersions = async () =>
  (
    await migrator.query(
      `select v.version, v.lifecycle, f.key, f.label, f.quantity, f.description, f.logical_type, f.lifecycle as field_lifecycle
         from api.dataset_schema_versions v
         join api.dataset_schema_version_fields f on f.schema_version_id = v.id
        where v.schema_id = $1 order by v.version, f.display_order`,
      [schemaId],
    )
  ).rows as {
    version: number
    lifecycle: string
    key: string
    quantity: Record<string, unknown> | null
    description: string | null
    logical_type: string
    field_lifecycle: string
  }[]

const ASSAY_FIELDS = [
  {
    id: '15000000-0000-4000-8000-0000000000f1',
    field_name: 'titre',
    label: 'Titre (vg/mL)',
    logical_type: 'decimal',
  },
  {
    id: '15000000-0000-4000-8000-0000000000f2',
    field_name: 'operator',
    label: 'Operator',
    logical_type: 'text',
  },
]

// A record type the lab made: its fields live in a published version.
async function addAssayModel() {
  const model = (
    await migrator.query(
      `insert into api.record_models(workspace_id,key,name,identifier_prefix,lifecycle,created_by_user_id)
       values ($1,'assay','Assay','ASY','published',$2) returning id`,
      [WS, OWNER],
    )
  ).rows[0].id as string

  const fields = ASSAY_FIELDS.map((f, index) => ({
    ...f,
    nullable: true,
    display_order: index + 1,
    lifecycle: 'active',
    validation: {},
    cardinality: 'one',
    description: null,
    unit: null,
    quantity: null,
  }))

  await migrator.query(
    `insert into api.record_model_versions(workspace_id,model_id,version,revision,lifecycle,definition,reason,published_at,created_by_user_id)
     values ($1,$2,1,1,'published',$3,'First version',now(),$4)`,
    [WS, model, JSON.stringify({ fields }), OWNER],
  )
  for (const f of fields)
    await migrator.query(
      `insert into api.record_field_definitions(id,workspace_id,kind,field_name,label,display_order,logical_type,lifecycle,created_by_user_id)
       values ($1,$2,'assay',$3,$4,$5,$6,'active',$7)`,
      [f.id, WS, f.field_name, f.label, f.display_order, f.logical_type, OWNER],
    )

  return model
}

const latestSnapshot = async () =>
  (
    await migrator.query(
      `select version, lifecycle, definition from api.record_model_versions
        where model_id=$1 order by version desc limit 1`,
      [assayModel],
    )
  ).rows[0] as {
    version: number
    lifecycle: string
    definition: { fields: Record<string, unknown>[] }
  }

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  for (const [id, role] of [
    [OWNER, 'owner'],
    [VIEWER, 'viewer'],
  ]) {
    await migrator.query(
      `insert into internal."user"(id,name,email,"emailVerified") values ($1,$1,$2,true)`,
      [id, `${id}@test.invalid`],
    )
    if (id === OWNER)
      await migrator.query(
        `insert into api.workspaces(id,slug,name) values ($1,'check','Check')`,
        [WS],
      )
    await migrator.query(
      `insert into api.workspace_memberships(workspace_id,user_id,role) values ($1,$2,$3)`,
      [WS, id, role],
    )
  }
  ic50 = await addField('IC50 (nM)', 'decimal')
  purity = await addField('Purity [%]', 'decimal', {
    description: 'Share pure.',
  })
  passage = await addField('Passage', 'integer')
  await addField('Solubility', 'decimal', {
    unit: { symbol: 'mg/mL' },
    description: 'How much dissolves.',
  })
  await addField('Target (primary)', 'text')
  materialText = await addField('Material', 'text', {
    description: 'What it is made of.',
  })
  await addDatasetSchema()
  assayModel = await addAssayModel()
  titre = ASSAY_FIELDS[0].id
})

afterAll(async () => {
  await Promise.all(clients.map((client) => client.end()))
  await migrator?.end()
})

describe('the unit in a name', () => {
  it('reads the last bracket group and strips it', async () => {
    const { rows } = await migrator.query(
      `select internal.data_check_unit_in_label(l) u, internal.data_check_label_without_unit(l) n
         from unnest(array['IC50 (nM)','Purity [%]','Titre (vg/mL)','Passage','Target (primary lead)','Count (12)','Temp (°C)']) l`,
    )

    expect(rows.map((r) => r.u)).toEqual([
      'nM',
      '%',
      'vg/mL',
      null,
      null,
      null,
      '°C',
    ])
    expect(rows[0].n).toBe('IC50')
    expect(rows[3].n).toBe('Passage')
  })

  it('finds a number whose name holds the unit and no unit is set', async () => {
    const owner = await actor(OWNER)
    const { findings, summary } = await report(owner)

    const units = findings.filter(
      (f) => f.check === 'unit_in_name' && f.subject_kind === 'model_field',
    )

    expect(units.map((f) => [f.field_label, f.suggestion])).toEqual([
      ['Titre (vg/mL)', 'vg/mL'],
      ['IC50 (nM)', 'nM'],
      ['Purity [%]', '%'],
    ])
    expect(units[0].known_unit).toBe(false)
    expect(units[1].known_unit).toBe(true)
    expect(summary).toMatchObject({
      numbers: 6,
      numbers_with_unit: 1,
      described: 3,
    })
  })

  it('also lists a field that never says what it means', async () => {
    const owner = await actor(OWNER)
    const { findings } = await report(owner)

    const missing = findings.filter(
      (f) => f.check === 'no_description' && f.subject_kind === 'model_field',
    )

    expect(missing.map((f) => f.field_label)).toEqual([
      'Titre (vg/mL)',
      'Operator',
      'IC50 (nM)',
      'Passage',
      'Target (primary)',
    ])
    expect(missing[0].suggestion).toBe('Titre of a assay, in vg/mL.')
    expect(missing[3].suggestion).toBe('Passage of a sample.')
    expect(missing[2].suggestion).toBe('IC50 of a sample, in nM.')
    expect(missing[4].suggestion).toBe('Target (primary) of a sample.')
  })
})

describe('fixing and undoing', () => {
  it('sets the unit, keeps everything else, and undoes it', async () => {
    const owner = await actor(OWNER)

    const fix = (
      await owner.query(
        `select * from api.apply_data_check_fix('unit_in_name',$1)`,
        [ic50],
      )
    ).rows[0]

    expect(fix.after).toEqual({ unit: { symbol: 'nM' } })
    const row = (
      await migrator.query(
        `select label, unit from api.record_field_definitions where id=$1`,
        [ic50],
      )
    ).rows[0]

    expect(row).toEqual({ label: 'IC50 (nM)', unit: { symbol: 'nM' } })
    expect(
      (await report(owner)).findings.some(
        (f) => f.check === 'unit_in_name' && f.subject_id === ic50,
      ),
    ).toBe(false)

    await owner.query(`select api.undo_data_check_fix($1)`, [fix.id])
    const back = (
      await migrator.query(
        `select unit from api.record_field_definitions where id=$1`,
        [ic50],
      )
    ).rows[0]

    expect(back.unit).toBeNull()
    await expect(
      owner.query(`select api.undo_data_check_fix($1)`, [fix.id]),
    ).rejects.toThrow(/already undone/)
  })

  it('will not replace a unit or a description someone wrote', async () => {
    const owner = await actor(OWNER)

    await owner.query(`select api.apply_data_check_fix('unit_in_name',$1)`, [
      ic50,
    ])
    await expect(
      owner.query(`select api.apply_data_check_fix('unit_in_name',$1,'µM')`, [
        ic50,
      ]),
    ).rejects.toThrow(/already has a unit/)
    await expect(
      owner.query(
        `select api.apply_data_check_fix('no_description',$1,'Anything')`,
        [purity],
      ),
    ).rejects.toThrow(/already has a description/)
  })

  it('refuses to undo a unit that was changed since', async () => {
    const owner = await actor(OWNER)

    const fix = (
      await owner.query(
        `select * from api.apply_data_check_fix('unit_in_name',$1)`,
        [purity],
      )
    ).rows[0]

    await migrator.query(
      `update api.record_field_definitions set unit='{"symbol":"percent"}' where id=$1`,
      [purity],
    )
    await expect(
      owner.query(`select api.undo_data_check_fix($1)`, [fix.id]),
    ).rejects.toThrow(/changed since/)
  })

  it('writes a description from what the person typed', async () => {
    const owner = await actor(OWNER)

    await expect(
      owner.query(`select api.apply_data_check_fix('no_description',$1)`, [
        passage,
      ]),
    ).rejects.toThrow(/write what the field means/)
    const fix = (
      await owner.query(
        `select * from api.apply_data_check_fix('no_description',$1,'  How many times it was split. ')`,
        [passage],
      )
    ).rows[0]

    expect(fix.after).toEqual({ description: 'How many times it was split.' })
    await owner.query(`select api.undo_data_check_fix($1)`, [fix.id])
    expect(
      (
        await migrator.query(
          `select description from api.record_field_definitions where id=$1`,
          [passage],
        )
      ).rows[0].description,
    ).toBeNull()
  })
})

describe('a record type the lab made', () => {
  it('puts the change in a draft version and leaves the published one alone', async () => {
    const owner = await actor(OWNER)

    const fix = (
      await owner.query(
        `select * from api.apply_data_check_fix('unit_in_name',$1,'vg/mL')`,
        [titre],
      )
    ).rows[0]

    expect(fix.model_version).toBe(2)
    const draft = await latestSnapshot()

    expect(draft).toMatchObject({ version: 2, lifecycle: 'draft' })
    expect(draft.definition.fields[0]).toMatchObject({
      label: 'Titre (vg/mL)',
      unit: { symbol: 'vg/mL' },
    })
    expect(draft.definition.fields[1]).toMatchObject({ label: 'Operator' })
    const published = (
      await migrator.query(
        `select definition from api.record_model_versions where model_id=$1 and version=1`,
        [assayModel],
      )
    ).rows[0].definition

    expect(published.fields[0].unit).toBeNull()

    const finding = (await report(owner)).findings.find(
      (f) => f.check === 'unit_in_name' && f.subject_id === titre,
    )

    expect(finding?.draft_version).toBe(2)
    expect((await report(owner)).in_draft).toBe(1)
    await expect(
      owner.query(`select api.apply_data_check_fix('unit_in_name',$1)`, [
        titre,
      ]),
    ).rejects.toThrow(/waiting in a draft/)

    await owner.query(`select api.undo_data_check_fix($1)`, [fix.id])
    expect(
      (await latestSnapshot()).definition.fields[0].unit ?? null,
    ).toBeNull()
    expect(
      (await report(owner)).findings.find(
        (f) => f.check === 'unit_in_name' && f.subject_id === titre,
      )?.draft_version,
    ).toBeNull()
  })

  it('adds a second change to the same draft', async () => {
    const owner = await actor(OWNER)

    await owner.query(`select api.apply_data_check_fix('unit_in_name',$1)`, [
      titre,
    ])
    await owner.query(
      `select api.apply_data_check_fix('no_description',$1,'Who ran it.')`,
      [ASSAY_FIELDS[1].id],
    )
    const draft = await latestSnapshot()

    expect(draft.version).toBe(2)
    expect(
      draft.definition.fields.map((f) => [f.unit ?? null, f.description]),
    ).toEqual([
      [{ symbol: 'vg/mL' }, null],
      [null, 'Who ran it.'],
    ])
  })

  it('undoes a change that was published since by drafting its reverse', async () => {
    const owner = await actor(OWNER)

    await migrator.query(
      `update api.record_model_versions set lifecycle='published', published_at=now() where model_id=$1 and version=2`,
      [assayModel],
    )
    const fix = (
      await migrator.query(
        `select id from api.data_check_fixes where subject_id=$1 and undone_at is null order by applied_at desc limit 1`,
        [titre],
      )
    ).rows[0]

    await owner.query(`select api.undo_data_check_fix($1)`, [fix.id])
    const draft = await latestSnapshot()

    expect(draft).toMatchObject({ version: 3, lifecycle: 'draft' })
    expect(draft.definition.fields[0].unit ?? null).toBeNull()
  })
})

describe('a text field that names a record type', () => {
  it('is offered a link, and the fix adds one beside it and can be undone', async () => {
    const owner = await actor(OWNER)

    const found = (await report(owner)).findings.find(
      (f) => f.check === 'text_should_link' && f.subject_id === materialText,
    )

    expect(found?.suggestion).toBe('material')

    const fix = (
      await owner.query(
        `select * from api.apply_data_check_fix('text_should_link',$1)`,
        [materialText],
      )
    ).rows[0]

    expect(fix.after.link.target).toBe('material')
    const fields = (
      await migrator.query(
        `select field_name, logical_type, relationship, lifecycle from api.record_field_definitions
          where workspace_id=$1 and kind='sample' and field_name in ('material','material_link') order by field_name`,
        [WS],
      )
    ).rows

    expect(fields.map((f) => [f.field_name, f.logical_type])).toEqual([
      ['material', 'text'],
      ['material_link', 'reference'],
    ])
    expect(fields[1].relationship.target.modelKey).toBe('material')
    expect(
      (await report(owner)).findings.some(
        (f) => f.check === 'text_should_link' && f.subject_id === materialText,
      ),
    ).toBe(false)

    await owner.query(`select api.undo_data_check_fix($1)`, [fix.id])
    expect(
      (
        await migrator.query(
          `select lifecycle from api.record_field_definitions where workspace_id=$1 and field_name='material_link'`,
          [WS],
        )
      ).rows[0].lifecycle,
    ).toBe('retired')
    expect(
      (await report(owner)).findings.some(
        (f) => f.check === 'text_should_link' && f.subject_id === materialText,
      ),
    ).toBe(true)
  })
})

describe('dataset columns', () => {
  it('finds the unit, the link and the missing descriptions', async () => {
    const owner = await actor(OWNER)
    const { findings } = await report(owner)

    const mine = findings.filter((f) => f.subject_kind === 'dataset_column')

    expect(mine.map((f) => `${f.check}:${f.field_label}`).sort()).toEqual([
      'no_description:Sample',
      'no_description:Titre (vg/mL)',
      'text_should_link:Sample',
      'unit_in_name:Titre (vg/mL)',
    ])
  })

  it('fixes each in a draft version, leaves the published one alone, and undoes', async () => {
    const owner = await actor(OWNER)

    const unit = (
      await owner.query(
        `select * from api.apply_data_check_fix('unit_in_name',$1)`,
        [COLUMNS.titre],
      )
    ).rows[0]

    expect(unit.model_version).toBe(2)
    const link = (
      await owner.query(
        `select * from api.apply_data_check_fix('text_should_link',$1)`,
        [COLUMNS.sample],
      )
    ).rows[0]

    expect(link.model_version).toBe(2)
    let rows = await datasetVersions()

    expect(
      rows.filter((r) => r.version === 1).every((r) => r.quantity === null),
    ).toBe(true)
    expect(rows.filter((r) => r.version === 1)).toHaveLength(2)
    expect(
      rows.find((r) => r.version === 2 && r.key === 'titre')?.quantity
        ?.storageUnit,
    ).toBe('vg/mL')
    expect(
      rows.find((r) => r.version === 2 && r.key === 'sample_link')
        ?.logical_type,
    ).toBe('reference')

    await owner.query(`select api.undo_data_check_fix($1)`, [unit.id])
    await owner.query(`select api.undo_data_check_fix($1)`, [link.id])
    rows = await datasetVersions()
    expect(
      rows.find((r) => r.version === 2 && r.key === 'titre')?.quantity,
    ).toBeNull()
    expect(rows.some((r) => r.key === 'sample_link')).toBe(false)
  })
})

describe('dismissing', () => {
  it('keeps a finding quiet until it is restored', async () => {
    const owner = await actor(OWNER)

    await owner.query(`select api.dismiss_data_check('no_description',$1)`, [
      passage,
    ])
    await owner.query(`select api.dismiss_data_check('no_description',$1)`, [
      passage,
    ])
    const after = await report(owner)

    expect(
      after.findings.find(
        (f) => f.check === 'no_description' && f.subject_id === passage,
      )?.dismissed,
    ).toBe(true)
    expect(after.dismissed).toBe(1)
    await owner.query(`select api.restore_data_check('no_description',$1)`, [
      passage,
    ])
    expect((await report(owner)).dismissed).toBe(0)
    await expect(
      owner.query(`select api.restore_data_check('no_description',$1)`, [
        passage,
      ]),
    ).rejects.toThrow(/not dismissed/)
  })
})

describe('who may', () => {
  it('lets a viewer read the report but not fix or dismiss', async () => {
    const viewer = await actor(VIEWER)

    expect((await report(viewer)).findings.length).toBeGreaterThan(0)
    await expect(
      viewer.query(`select api.apply_data_check_fix('unit_in_name',$1)`, [
        ic50,
      ]),
    ).rejects.toThrow(/capability required/)
    await expect(
      viewer.query(`select api.dismiss_data_check('unit_in_name',$1)`, [ic50]),
    ).rejects.toThrow(/capability required/)
  })

  it('writes the change feed', async () => {
    const { rows } = await migrator.query(
      `select distinct entity_type from api.change_events where workspace_id=$1 and entity_type like 'data_check%' order by 1`,
      [WS],
    )

    expect(rows.map((r) => r.entity_type)).toEqual([
      'data_check_dismissal',
      'data_check_fix',
    ])
  })
})

describe('species, tissue and cell type', () => {
  let species: string
  let cellLine: string

  const open = async (check: string, id: string) =>
    (await report(await actor(OWNER))).findings.find(
      (f) => f.check === check && f.subject_id === id,
    )

  beforeAll(async () => {
    species = await addField('Species', 'text', {
      description: 'Where the cells come from.',
    })
    cellLine = await addField('Cell line', 'category', {
      description: 'The line.',
    })
    const options = [
      ['hek293', 'HEK293'],
      ['cho_k1', 'CHO-K1'],
    ]

    for (const [index, [key, label]] of options.entries())
      await migrator.query(
        `insert into api.model_field_options(definition_id,key,label,display_order) values ($1,$2,$3,$4)`,
        [cellLine, key, label, index + 1],
      )
    const values = [
      ['Human', 'hek293'],
      ['human', 'cho_k1'],
      ['Hamster', 'cho_k1'],
    ]

    for (const [index, [value, option]] of values.entries())
      await migrator.query(
        `insert into api.records(workspace_id,kind,identifier,title,created_by_user_id,custom_fields)
         values ($1,'sample',$2,$3,$4,$5)`,
        [
          WS,
          `SH-${index}`,
          `Sample ${index}`,
          OWNER,
          JSON.stringify({ species: value, cell_line: option }),
        ],
      )
  })

  it('offers a list for a typed species and a field whose choices live only on it', async () => {
    const found = await open('share_choices', species)

    expect(found).toMatchObject({ suggestion: 'species', field_type: 'text' })
    expect(await open('share_choices', cellLine)).toMatchObject({
      suggestion: 'cell line',
      field_type: 'category',
    })
  })

  it('makes a list from the typed values, adds a choice field beside the text and undoes it', async () => {
    const owner = await actor(OWNER)

    const fix = (
      await owner.query(
        `select * from api.apply_data_check_fix('share_choices',$1)`,
        [species],
      )
    ).rows[0]

    expect(fix.after.share).toMatchObject({
      mode: 'new_field',
      list_key: 'species',
      list_created: true,
      field_name: 'species_list',
    })
    const terms = (
      await migrator.query(
        `select t.key, t.label from api.term_list_terms t join api.term_lists l on l.id=t.term_list_id
          where l.workspace_id=$1 and l.key='species' order by t.key`,
        [WS],
      )
    ).rows

    expect(terms.map((t) => t.key)).toEqual(['hamster', 'human'])
    const values = (
      await migrator.query(
        `select custom_fields->>'species' as text, custom_fields->>'species_list' as picked
           from api.records where workspace_id=$1 and kind='sample' and identifier like 'SH-%' order by identifier`,
        [WS],
      )
    ).rows

    expect(values.map((v) => [v.text, v.picked])).toEqual([
      ['Human', 'human'],
      ['human', 'human'],
      ['Hamster', 'hamster'],
    ])
    expect(await open('share_choices', species)).toBeUndefined()

    await owner.query(`select api.undo_data_check_fix($1)`, [fix.id])
    const after = (
      await migrator.query(
        `select custom_fields->>'species' as text, custom_fields ? 'species_list' as has_list
           from api.records where workspace_id=$1 and kind='sample' and identifier like 'SH-%' order by identifier`,
        [WS],
      )
    ).rows

    expect(after.map((v) => [v.text, v.has_list])).toEqual([
      ['Human', false],
      ['human', false],
      ['Hamster', false],
    ])
    expect(await open('share_choices', species)).toBeDefined()
  })

  it('moves a field’s own choices to a list without changing a choice, and undoes it', async () => {
    const owner = await actor(OWNER)

    const fix = (
      await owner.query(
        `select * from api.apply_data_check_fix('share_choices',$1)`,
        [cellLine],
      )
    ).rows[0]

    expect(fix.after.share).toMatchObject({
      mode: 'use_list',
      list_key: 'cell_line',
    })
    const row = (
      await migrator.query(
        `select category_source, (select count(*) from api.model_field_options where definition_id=$1 and lifecycle='active') as n
           from api.record_field_definitions where id=$1`,
        [cellLine],
      )
    ).rows[0]

    expect(row.category_source).toMatchObject({
      kind: 'vocabulary',
      vocabularyId: fix.after.share.list_id,
    })
    expect(Number(row.n)).toBe(2)
    expect(await open('share_choices', cellLine)).toBeUndefined()

    await owner.query(`select api.undo_data_check_fix($1)`, [fix.id])
    expect(
      (
        await migrator.query(
          `select category_source from api.record_field_definitions where id=$1`,
          [cellLine],
        )
      ).rows[0].category_source,
    ).toMatchObject({ kind: 'embedded' })
    expect(await open('share_choices', cellLine)).toBeDefined()

    // Doing it again after the undo uses the list that is still there.
    const again = (
      await owner.query(
        `select * from api.apply_data_check_fix('share_choices',$1)`,
        [cellLine],
      )
    ).rows[0]

    expect(again.after.share).toMatchObject({
      mode: 'use_list',
      list_id: fix.after.share.list_id,
      list_created: false,
    })
    await owner.query(`select api.undo_data_check_fix($1)`, [again.id])
  })
  it('puts the list for a record type the lab made in a draft and leaves the published version alone', async () => {
    const owner = await actor(OWNER)
    const id = '15000000-0000-4000-8000-0000000000a1'

    const model = (
      await migrator.query(
        `insert into api.record_models(workspace_id,key,name,identifier_prefix,lifecycle,created_by_user_id)
         values ($1,'panel','Panel','PNL','published',$2) returning id`,
        [WS, OWNER],
      )
    ).rows[0].id as string

    const field = {
      id,
      field_name: 'tissue',
      label: 'Tissue',
      logical_type: 'text',
      nullable: true,
      display_order: 1,
      lifecycle: 'active',
      validation: {},
      cardinality: 'one',
      description: 'Where it was taken.',
    }

    await migrator.query(
      `insert into api.record_model_versions(workspace_id,model_id,version,revision,lifecycle,definition,reason,published_at,created_by_user_id)
       values ($1,$2,1,1,'published',$3,'First version',now(),$4)`,
      [WS, model, JSON.stringify({ fields: [field] }), OWNER],
    )
    await migrator.query(
      `insert into api.record_field_definitions(id,workspace_id,kind,field_name,label,description,display_order,logical_type,lifecycle,created_by_user_id)
       values ($1,$2,'panel','tissue','Tissue','Where it was taken.',1,'text','active',$3)`,
      [id, WS, OWNER],
    )

    const fix = (
      await owner.query(
        `select * from api.apply_data_check_fix('share_choices',$1)`,
        [id],
      )
    ).rows[0]

    expect(fix.model_version).toBe(2)
    const versions = (
      await migrator.query(
        `select version, lifecycle, definition from api.record_model_versions where model_id=$1 order by version`,
        [model],
      )
    ).rows

    expect(versions[0].definition.fields).toHaveLength(1)
    expect(versions[1]).toMatchObject({ lifecycle: 'draft' })
    expect(versions[1].definition.fields[1]).toMatchObject({
      field_name: 'tissue_list',
      logical_type: 'category',
      category_source: { kind: 'vocabulary' },
    })
    expect((await open('share_choices', id))?.draft_version).toBe(2)

    await owner.query(`select api.undo_data_check_fix($1)`, [fix.id])
    expect(
      (
        await migrator.query(
          `select definition from api.record_model_versions where model_id=$1 and version=2`,
          [model],
        )
      ).rows[0].definition.fields,
    ).toHaveLength(1)
  })
  it('undoes a shared list set on a choice field of a record type the lab made, from its draft', async () => {
    const owner = await actor(OWNER)
    const id = '15000000-0000-4000-8000-0000000000a2'

    const model = (
      await migrator.query(
        `insert into api.record_models(workspace_id,key,name,identifier_prefix,lifecycle,created_by_user_id)
         values ($1,'panel2','Panel two','PN2','published',$2) returning id`,
        [WS, OWNER],
      )
    ).rows[0].id as string

    const field = {
      id,
      field_name: 'cell_type_pick',
      label: 'Cell type',
      logical_type: 'category',
      nullable: true,
      display_order: 1,
      lifecycle: 'active',
      validation: {},
      cardinality: 'one',
      description: 'The kind of cell.',
      options: [],
    }

    await migrator.query(
      `insert into api.record_model_versions(workspace_id,model_id,version,revision,lifecycle,definition,reason,published_at,created_by_user_id)
       values ($1,$2,1,1,'published',$3,'First version',now(),$4)`,
      [WS, model, JSON.stringify({ fields: [field] }), OWNER],
    )
    await migrator.query(
      `insert into api.record_field_definitions(id,workspace_id,kind,field_name,label,description,display_order,logical_type,lifecycle,created_by_user_id)
       values ($1,$2,'panel2','cell_type_pick','Cell type','The kind of cell.',1,'category','active',$3)`,
      [id, WS, OWNER],
    )
    const fix = (
      await owner.query(
        `select * from api.apply_data_check_fix('share_choices',$1)`,
        [id],
      )
    ).rows[0]

    expect(fix.model_version).toBe(2)
    await owner.query(`select api.undo_data_check_fix($1)`, [fix.id])
    const draft = (
      await migrator.query(
        `select definition from api.record_model_versions where model_id=$1 and version=2`,
        [model],
      )
    ).rows[0].definition

    expect(draft.fields[0].category_source).toMatchObject({ kind: 'embedded' })
  })
})
