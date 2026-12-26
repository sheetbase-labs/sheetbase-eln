import { sql } from 'drizzle-orm'
import type { Client } from 'pg'

import { layoutTextOfWells } from '#/lib/plate-designer-layouts'
import { setStatus } from './design-notebooks'
import {
  PEOPLE,
  PROCESS,
  dayOnly,
  daysBefore,
  inTransaction,
  recordIds,
  required,
} from './design-operations'
import type { SeedStep } from './run'

type Db = Parameters<SeedStep['run']>[0]

const AAV9 = '00000000-0000-4000-8000-000000000320'
const FULL_EMPTY = '00000000-0000-4000-8000-000000000328'
const PLATE_READER = '00000000-0000-4000-8000-0000000003e0'
const STABILITY = '00000000-0000-4000-8000-000000000321'

/** The model's own choices, with the Cellosaurus entry each one stands for. */
const CELL_LINES = [
  ['hek293', 'HEK293', 'CVCL_0045'],
  ['hek293t', 'HEK293T', 'CVCL_0063'],
  ['cho_k1', 'CHO-K1', 'CVCL_0214'],
  ['sf9', 'Sf9', 'CVCL_0549'],
] as const

async function seedCellLineTerms(db: Db): Promise<void> {
  const listId = await inTransaction(db, PEOPLE.gareth, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      'select id from api.create_term_list($1,$2,$3)',
      [
        'cell-lines',
        'Cell lines',
        'The lines this lab banks, matched to Cellosaurus.',
      ],
    )

    const list = required(rows.at(0), 'cell line list').id

    for (const [key, label, accession] of CELL_LINES) {
      await client.query(
        'select id from api.add_term($1,$2,$3,null,$4,$5,$6,$7)',
        [
          list,
          key,
          label,
          'Cellosaurus',
          accession,
          `https://www.cellosaurus.org/${accession}`,
          label,
        ],
      )
    }

    return list
  })

  await db.execute(sql`
    update api.record_field_definitions
       set category_source = ${JSON.stringify({ kind: 'vocabulary', vocabularyId: listId })}::jsonb
     where workspace_id = ${PROCESS} and kind = 'cell_bank' and field_name = 'cell_line'`)
}

const QUALIFICATION_PLAN = [
  { title: 'Protocol agreed', phase: 'Plan', offsetDays: 0 },
  {
    title: 'Linearity and precision run',
    phase: 'Run',
    offsetDays: 21,
    conditions: ['Two analysts', 'Three days'],
  },
  { title: 'Robustness run', phase: 'Run', offsetDays: 42 },
  {
    title: 'Qualification report signed',
    phase: 'Report',
    offsetDays: 70,
    clientVisible: true,
  },
] as const

async function seedMilestoneTemplates(client: Client): Promise<void> {
  await client.query(
    'select id from api.save_project_plan_as_milestone_template($1,$2,$3)',
    [
      AAV9,
      'Process transfer',
      'The AAV9 transfer plan, ready for the next product.',
    ],
  )

  await client.query(
    'select id from api.create_milestone_template($1,$2,$3::jsonb,$4::jsonb,$5)',
    [
      PROCESS,
      'Assay qualification',
      JSON.stringify(QUALIFICATION_PLAN),
      JSON.stringify(['Plan', 'Run', 'Report']),
      'From an agreed protocol to a signed report in ten weeks.',
    ],
  )
}

/** The lead starts the assay's plan from the template. */
async function planQualification(client: Client): Promise<void> {
  await client.query(
    `select api.apply_milestone_template($1,
       (select id from api.milestone_templates
         where workspace_id = $2 and name = 'Assay qualification'),$3::date)`,
    [FULL_EMPTY, PROCESS, dayOnly(63)],
  )

  // The runs are signed and the report is in review.
  await client.query(
    `select api.edit_study_task(p_task_id => t.id, p_title => t.title,
              p_status => case t.title when 'Qualification report signed'
                          then 'in_progress' else 'completed' end)
       from (select id, title from api.study_tasks
              where project_id = $1 order by position) t`,
    [FULL_EMPTY],
  )

  await client.query(
    `select api.update_study_deliverable(p_id => d.id, p_status => 'delivered')
       from api.study_deliverables d
       join api.study_tasks t on t.id = d.task_id
      where t.project_id = $1`,
    [FULL_EMPTY],
  )
}

async function seedRoles(client: Client): Promise<void> {
  await client.query('select id from api.create_custom_role($1,$2,$3)', [
    'Instrument lead',
    'scientist',
    'A scientist who also looks after bookings and calibration.',
  ])
}

const ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const
const STANDARDS = [64, 32, 16, 8, 4, 2, 1, 0.5] as const

const FILTRATES = [
  'SMP-2240',
  'SMP-2241',
  'SMP-2242',
  'SMP-2243',
  'SMP-2244',
  'SMP-2245',
  'SMP-2246',
  'SMP-2247',
] as const

async function seedPlatePlanning(
  client: Client,
  samples: ReadonlyMap<string, string>,
): Promise<void> {
  const standards = STANDARDS.flatMap((concentration, row) =>
    [1, 2].map((col) => ({
      wellCode: `${ROWS[row]}${col}`,
      role: 'standard' as const,
      sampleLabel: `Standard ${row + 1}`,
      concentration,
      concentrationUnit: 'ng/mL',
    })),
  )

  const blanks = ['A3', 'B3', 'C3', 'D3'].map((wellCode) => ({
    wellCode,
    role: 'blank' as const,
    sampleLabel: 'Diluent',
  }))

  await client.query(
    'select id from api.save_plate_layout_template($1,$2,$3,$4,8,12,$5::jsonb)',
    [
      PROCESS,
      'Capsid ELISA, curve and blanks',
      'Standards in columns 1 and 2, blanks in A3 to D3. Samples start at column 4.',
      '96_well',
      JSON.stringify({ text: layoutTextOfWells([...standards, ...blanks]) }),
    ],
  )

  const design = await client.query<{ id: string }>(
    `select id from api.create_plate_design($1,$2,$3,'96_well',8,12)`,
    [PROCESS, 'Capsid ELISA plate 5, filtrates', AAV9],
  )

  const samplesOnPlate = FILTRATES.flatMap((identifier, i) =>
    [4, 5].map((col) => ({
      wellCode: `${ROWS[i]}${col}`,
      row: i,
      col: col - 1,
      role: 'sample',
      sampleRecordId: samples.get(identifier),
      sampleIdentifier: identifier,
      replicate: col - 3,
      volumeValue: 100,
      volumeUnit: 'µL',
    })),
  )

  const controls = [...standards, ...blanks].map((well) => ({
    wellCode: well.wellCode,
    row: ROWS.findIndex((letter) => letter === well.wellCode[0]),
    col: Number(well.wellCode.slice(1)) - 1,
    role: well.role,
    volumeValue: 100,
    volumeUnit: 'µL',
    concentrationValue: 'concentration' in well ? well.concentration : null,
    concentrationUnit:
      'concentrationUnit' in well ? well.concentrationUnit : null,
  }))

  await client.query('select id from api.save_plate_design($1,$2::jsonb)', [
    required(design.rows.at(0), 'plate design').id,
    JSON.stringify([...controls, ...samplesOnPlate]),
  ])

  await client.query(
    `select id from api.create_plate_worklist($1,'csv','cherry_pick','FILTRATES-01','96_well','ELISA-05','96_well',$2::jsonb,null,$3)`,
    [
      'Filtrates onto ELISA plate 5',
      JSON.stringify(
        FILTRATES.flatMap((identifier, i) =>
          [4, 5].map((col) => ({
            sourcePlate: 'FILTRATES-01',
            sourceWell: `${ROWS[i]}1`,
            destPlate: 'ELISA-05',
            destWell: `${ROWS[i]}${col}`,
            volumeUl: 100,
            label: identifier,
            sampleId: samples.get(identifier) ?? null,
          })),
        ),
      ),
      samples.get('EXP-0142') ?? null,
    ],
  )
}

/** The pilot follows the clarification protocol, split into dated parts. */
const PILOT_PARTS = [
  { title: 'Clarification', day: 16, steps: [1, 2, 3] },
  { title: 'Titre and yield', day: 21, steps: [4, 5] },
  { title: 'Decision', day: 24, steps: [6] },
] as const

/** Steps already done, with the days since and the text where it changed. */
const PILOT_DONE = new Map<number, { daysAgo: number; text?: string }>([
  [1, { daysAgo: 5 }],
  [2, { daysAgo: 4, text: 'Filter run, train B at 100 L/m²' }],
  [3, { daysAgo: 4 }],
])

async function seedPilotParts(
  client: Client,
  recordId: string,
): Promise<Map<number, string>> {
  const partOfStep = new Map<number, string>()

  for (const part of PILOT_PARTS) {
    const made = await client.query<{ part: { id: string } }>(
      'select api.create_experiment_part($1,$2,$3) as part',
      [recordId, part.title, part.day],
    )

    for (const step of part.steps)
      partOfStep.set(step, required(made.rows.at(0), part.title).part.id)
  }

  const reference = await client.query<{
    block: { id: string; version: number }
  }>(
    `select api.insert_block($1,'protocol_reference','{}'::jsonb)->'block' as block`,
    [recordId],
  )

  const pin = required(reference.rows.at(0), 'protocol reference').block
  await client.query(
    `select api.pin_protocol_reference($1,p.id,$2,e.structure_version)
       from api.records p, api.records e
      where p.workspace_id = $3 and p.identifier = 'PRT-021' and e.id = $4`,
    [pin.id, pin.version, PROCESS, recordId],
  )

  return partOfStep
}

async function workThroughPilot(
  client: Client,
  recordId: string,
): Promise<void> {
  for (const [number, step] of PILOT_DONE) {
    await client.query(
      `select id from api.update_block_payload(
         (select id from api.blocks where record_id = $1
             and type = 'procedure_step' and (payload->>'stepNumber')::int = $2),
         (select payload || $3::jsonb from api.blocks where record_id = $1
             and type = 'procedure_step' and (payload->>'stepNumber')::int = $2),
         (select version from api.blocks where record_id = $1
             and type = 'procedure_step' and (payload->>'stepNumber')::int = $2))`,
      [recordId, number, JSON.stringify({ completed: true, text: step.text })],
    )
  }

  await client.query(
    `select api.record_protocol_deviation_reason(id,$2)
       from api.protocol_deviations where record_id = $1`,
    [
      recordId,
      'The screen chose train B at 100 L/m², so the pilot runs only that.',
    ],
  )
}

/** A question over the daily readings that a person can run as it stands. */
async function seedCodeCell(client: Client, recordId: string): Promise<void> {
  const version = await client.query<{
    id: string
    dataset_id: string
    label: string
  }>(
    `select v.id, d.id as dataset_id, d.name as label
       from api.dataset_versions v join api.datasets d on d.id = v.dataset_id
      where d.workspace_id = $1 and d.display_id = 'DS-0298'
      order by v.created_at desc, v.id limit 1`,
    [PROCESS],
  )

  const readings = version.rows.at(0)

  if (!readings) return

  await client.query(`select api.insert_block($1,'code_cell',$2::jsonb)`, [
    recordId,
    JSON.stringify({
      language: 'sql',
      source:
        'select vessel, max(vcd) as peak_vcd, min(glucose) as lowest_glucose\nfrom readings\ngroup by vessel\norder by peak_vcd desc',
      inputs: [
        {
          alias: 'readings',
          datasetVersionId: readings.id,
          datasetId: readings.dataset_id,
          label: readings.label,
        },
      ],
      output: null,
    }),
  ])
}

/** Lists, templates and plans a lab makes once and then works from. */
export async function seedDesignLabSetup(db: Db): Promise<void> {
  const done = await db.execute(sql`
    select 1 from api.term_lists where workspace_id = ${PROCESS} limit 1`)

  if (done.rows.length) return

  await seedCellLineTerms(db)

  const ids = await recordIds(db, [
    ...FILTRATES,
    'EXP-0140',
    'EXP-0142',
    'EXP-2006',
  ])

  const pilot = required(ids.get('EXP-2006'), 'EXP-2006')

  const parts = await inTransaction(db, PEOPLE.gareth, async (client) => {
    await seedMilestoneTemplates(client)
    await seedRoles(client)
    await seedPlatePlanning(client, ids)
    await seedCodeCell(client, required(ids.get('EXP-0140'), 'EXP-0140'))

    return seedPilotParts(client, pilot)
  })

  await inTransaction(db, PEOPLE.mei, planQualification)

  for (const [step, part] of parts) {
    await db.execute(sql`
      update api.blocks set part_id = ${part}
       where record_id = ${pilot} and type = 'procedure_step'
         and (payload->>'stepNumber')::int = ${step}`)
  }

  await inTransaction(db, PEOPLE.gareth, async (client) => {
    await workThroughPilot(client, pilot)
    await client.query(`select api.set_part_gate($1,$2::jsonb,'block',true)`, [
      parts.get(6),
      JSON.stringify([{ kind: 'part_done', partId: parts.get(4) }]),
    ])
  })

  // Finishing a step stamps it with the time of the load.
  await db.execute(sql`alter table api.blocks disable trigger user`)

  try {
    for (const [step, { daysAgo }] of PILOT_DONE) {
      const at = daysBefore(daysAgo)
      await db.execute(sql`
        update api.blocks
           set payload = payload || jsonb_build_object('completedAt', ${at}::text)
         where record_id = ${pilot} and type = 'procedure_step'
           and (payload->>'stepNumber')::int = ${step}`)
    }
  } finally {
    await db.execute(sql`alter table api.blocks enable trigger user`)
  }

  await db.execute(sql`
    update api.experiment_parts
       set opened_at = case when completed_at is null
                            then ${daysBefore(4)} else ${daysBefore(5)} end::timestamptz,
           completed_at = case when completed_at is null then null
                               else ${daysBefore(4)}::timestamptz end
     where record_id = ${pilot} and opened_at is not null`)
}

const READING_RULES = [
  { kind: 'required', field: 'plate', mode: 'block' },
  { kind: 'required', field: 'well', mode: 'block' },
  { kind: 'range', field: 'capsid_titre', min: 0, max: 20, mode: 'warn' },
] as const

/**
 * Work that has to sit in the real present, so it runs once every other date is
 * in its final place: repeats cannot start in the past.
 */
export async function seedDesignRecentWork(db: Db): Promise<void> {
  const done = await db.execute(sql`
    select 1 from api.recurring_schedules where workspace_id = ${PROCESS} limit 1`)

  if (done.rows.length) return

  await inTransaction(db, PEOPLE.gareth, async (client) => {
    await client.query(
      `select api.create_recurring_schedule('booking','Plate reader QC','weekly',
         (now() at time zone 'Europe/London')::date + 1,'Europe/London',1,
         array[1]::smallint[],null,null,52,$1,'08:00','08:30')`,
      [PLATE_READER],
    )
    await client.query(
      `select api.create_recurring_schedule('experiment','LVV stability pull','offsets',
         (now() at time zone 'Europe/London')::date + 3,'Europe/London',1,
         null,array[0,14,28],null,null,null,null,null,
         (select id from api.notebook_templates where workspace_id = $1 and name = 'Stability pull'),
         0,$2)`,
      [PROCESS, STABILITY],
    )

    const contract = await client.query<{ id: string }>(
      `select id from api.save_data_contract(
         (select v.schema_id from api.datasets d
            join api.dataset_schema_versions v on v.id = d.schema_version_id
           where d.workspace_id = $1 and d.display_id = 'DS-0311'),
         null,$2::jsonb,$3,$4,null,'active',1440)`,
      [
        PROCESS,
        JSON.stringify(READING_RULES),
        'Bench readings',
        'What a plate or turbidity reading needs before anyone uses it.',
      ],
    )

    await client.query(
      `select api.run_contract_check($1,(select id from api.datasets
          where workspace_id = $2 and display_id = 'DS-0311'))`,
      [required(contract.rows.at(0), 'data contract').id, PROCESS],
    )
    await client.query(
      `select api.withdraw_sample(s.id, 2, s.metadata_version, e.id, 'mL',
                $2, $3::jsonb)
         from api.records s, api.records e
        where s.workspace_id = $1 and s.identifier = 'SMP-2245'
          and e.workspace_id = $1 and e.identifier = 'EXP-0142'`,
      [
        PROCESS,
        'Aliquot for the repeat ELISA.',
        JSON.stringify({
          title: 'B-150 filtrate aliquot, repeat ELISA',
          storageLocation: 'Cambridge lab / Lab 2 / Fridge F-2 / Shelf 3',
        }),
      ],
    )

    // Just logged at the bench, so it has nowhere to live yet.
    await client.query(
      `select api.create_record($1,'sample','Train B filtrate pool','available','{}',$2::jsonb)`,
      [
        AAV9,
        JSON.stringify({
          sampleType: 'Filtrate',
          quantity: 40,
          quantityUnit: 'mL',
        }),
      ],
    )
  })
}

/**
 * A chart in a notebook that is about to be reviewed, frozen the way the app
 * does it, so the signed version and any report made from it carry the figure.
 */
export async function seedDesignNotebookChart(db: Db): Promise<void> {
  const ids = await recordIds(db, ['EXP-0133'])
  const record = required(ids.get('EXP-0133'), 'EXP-0133')

  const done = await db.execute(sql`
    select 1 from api.blocks where record_id = ${record} and type = 'chart'`)

  if (done.rows.length) return

  // The notebook opens again only until its review, which follows this step.
  await setStatus(db, record, 'in_progress')

  await inTransaction(db, PEOPLE.gareth, async (client) => {
    const found = await client.query<{
      dataset: string
      density: string
      viability: string
      results: string
    }>(
      `select d.id as dataset,
              max(f.field_id::text) filter (where f.key = 'vcd') as density,
              max(f.field_id::text) filter (where f.key = 'viability') as viability,
              (select b.id from api.blocks b
                where b.record_id = $2 and b.type = 'sheet' limit 1) as results
         from api.datasets d
         join api.dataset_schema_version_fields f
           on f.schema_version_id = d.schema_version_id
        where d.workspace_id = $1 and d.display_id = 'DS-0297'
        group by d.id`,
      [PROCESS, record],
    )

    const source = required(found.rows.at(0), 'DS-0297')

    const spec = {
      specVersion: 1,
      type: 'scatter',
      datasets: [{ datasetId: source.dataset }],
      fields: {
        x: { fieldId: source.density },
        y: { fieldId: source.viability },
        color: null,
        size: null,
        facet: null,
        series: null,
      },
      filters: [],
      transformations: [],
      typeParams: {},
      display: {
        axes: {
          x: { label: 'Viable cell density (10⁶ cells/mL)', scale: 'linear' },
          y: { label: 'Viability (%)', scale: 'linear' },
        },
        series: [],
      },
      overlays: { errorBars: null },
    }

    const inserted = await client.query<{
      block: { id: string; version: number }
    }>(
      `select api.insert_block(p_record_id => $1, p_type => 'chart',
         p_payload => $2::jsonb, p_after_block_id => $3)->'block' as block`,
      [
        record,
        JSON.stringify({ title: 'Viability against cell density', spec }),
        source.results,
      ],
    )

    const block = required(inserted.rows.at(0), 'chart').block
    await client.query('select id from api.freeze_chart($1,$2)', [
      block.id,
      block.version,
    ])
  })

  await setStatus(db, record, 'approved')
}
