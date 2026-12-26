import { sql } from 'drizzle-orm'
import type { Client, QueryResultRow } from 'pg'

import { withDesignClaims } from './claims'
import type { AgentJsonDocument, AgentOperation } from '#/lib/agent-operations'
import { asShown } from './design-dates'
import type { SeedStep } from './run'

type Db = Parameters<SeedStep['run']>[0]

const PROCESS = '00000000-0000-4000-8000-000000000300'
const GARETH = '00000000-0000-4000-8000-000000000310'
const PRIYA = '00000000-0000-4000-8000-000000000311'
const MEI = '00000000-0000-4000-8000-000000000312'
const TOM = '00000000-0000-4000-8000-000000000313'
const ANNA = '00000000-0000-4000-8000-000000000315'
const AAV9 = '00000000-0000-4000-8000-000000000320'
const LVV = '00000000-0000-4000-8000-000000000321'
const AMBR = '00000000-0000-4000-8000-000000000322'

const ASSISTANT = 'Sheetbase assistant, pinned 2026-08'

type Mode = 'never' | 'allowed' | 'needs_approval' | 'needs_signature'

interface Policy {
  read: Mode
  notebook_blocks: Mode
  dataset_flags: Mode
  create_records: Mode
  messages: Mode
}

const policy = (overrides: Partial<Policy>): Policy => ({
  read: 'allowed',
  notebook_blocks: 'never',
  dataset_flags: 'never',
  create_records: 'never',
  messages: 'never',
  ...overrides,
})

const DEFINITIONS = [
  {
    id: 'AG-0001',
    name: 'Range checker',
    kind: 'rule',
    owner: MEI,
    trigger: 'Any new snapshot with range rules',
    projects: [],
    description:
      'Checks every new snapshot against the range rules in its schema and proposes a flag for each value outside them.',
    reads: ['Datasets with range rules'],
    proposes: 'Dataset flags · needs e-signature',
    model: null,
    enabled: true,
    policy: policy({ dataset_flags: 'needs_signature', messages: 'allowed' }),
  },
  {
    id: 'AG-0002',
    name: 'Stability summary message',
    kind: 'rule',
    owner: TOM,
    trigger: 'Mondays 07:00',
    projects: [LVV],
    description:
      'Posts the week’s 2–8 °C hold pulls to the team channel every Monday.',
    reads: ['LVV stability datasets'],
    proposes: 'Messages to Teams #lvv-stability · allowed',
    model: null,
    enabled: true,
    policy: policy({ messages: 'allowed' }),
  },
  {
    id: 'AG-0003',
    name: 'Step yield figure',
    kind: 'ai',
    owner: GARETH,
    trigger: 'New DS-0311 snapshot',
    projects: [AAV9],
    description:
      'When DS-0311 gets a new snapshot, recalculates step yield per filter load and proposes an updated chart block in the EXP-0142 notebook.',
    reads: [
      'DS-0311 ELISA capsid titre and turbidity',
      'EXP-0142 notebook (read-only)',
      'AN-0057 step yield analysis',
    ],
    proposes: 'Notebook blocks in EXP-0142 · needs approval',
    model: ASSISTANT,
    enabled: true,
    policy: policy({
      notebook_blocks: 'needs_approval',
      messages: 'needs_approval',
    }),
  },
  {
    id: 'AG-0005',
    name: 'Plate sample registrar',
    kind: 'rule',
    owner: PRIYA,
    trigger: 'Plate map uploaded',
    projects: [AAV9],
    description:
      'Registers a sample record for each well of an uploaded plate map.',
    reads: ['Uploaded plate maps'],
    proposes: 'Sample records · needs e-signature',
    model: null,
    enabled: true,
    policy: policy({ create_records: 'needs_signature' }),
  },
  {
    id: 'AG-0006',
    name: 'Methods drafter',
    kind: 'ai',
    owner: GARETH,
    trigger: 'Asked from a notebook',
    projects: [AAV9, LVV],
    description:
      'Drafts a notebook’s Methods section from the protocol version it follows, when someone asks.',
    reads: [
      'The protocol version the experiment follows',
      'The notebook (read-only)',
    ],
    proposes: 'Notebook blocks · needs approval',
    model: ASSISTANT,
    enabled: true,
    policy: policy({ notebook_blocks: 'needs_approval' }),
  },
  {
    id: 'AG-0008',
    name: 'Ambr unit tidy-up',
    kind: 'ai',
    owner: TOM,
    trigger: 'New DS-0298 snapshot',
    projects: [AMBR],
    description:
      'Proposes a unit for every column that was imported without one.',
    reads: ['DS-0298 Ambr 250 daily readings'],
    proposes: 'Dataset flags · needs approval',
    model: ASSISTANT,
    enabled: false,
    policy: policy({ dataset_flags: 'needs_approval' }),
  },
]

const RUNS = {
  'AG-0003': [
    [
      26,
      'no_change',
      'No change',
      'Nothing new to propose',
      '2026-09-19T11:05:00+01:00',
    ],
    [
      27,
      'no_change',
      'No change',
      'Nothing new to propose',
      '2026-09-21T09:40:00+01:00',
    ],
    [
      28,
      'no_change',
      'No change',
      'Nothing new to propose',
      '2026-09-22T11:05:00+01:00',
    ],
    [
      29,
      'proposed',
      'Rejected',
      'plate 3 missing',
      '2026-09-23T15:40:00+01:00',
    ],
    [
      30,
      'proposed',
      'Approved',
      'EXP-0142 rev 23',
      '2026-09-24T17:02:00+01:00',
    ],
    [31, 'proposed', '1 proposal', '', '2026-09-25T10:12:00+01:00'],
  ],
  'AG-0002': [
    [
      6,
      'sent',
      'Sent',
      'Weekly summary posted to #lvv-stability',
      '2026-09-22T07:00:00+01:00',
    ],
  ],
  'AG-0005': [
    [
      7,
      'no_change',
      'No change',
      'No new plate map',
      '2026-09-23T09:20:00+01:00',
    ],
    [
      8,
      'no_change',
      'No change',
      'No new plate map',
      '2026-09-24T09:20:00+01:00',
    ],
    [9, 'proposed', 'Waiting for approval', '', '2026-09-25T09:20:00+01:00'],
  ],
  'AG-0006': [
    [11, 'no_change', 'No change', 'Not asked', '2026-09-21T14:00:00+01:00'],
    [
      12,
      'proposed',
      'Approved',
      'EXP-0139 Methods',
      '2026-09-22T10:30:00+01:00',
    ],
    [13, 'no_change', 'No change', 'Not asked', '2026-09-23T13:10:00+01:00'],
    [14, 'proposed', 'Waiting for approval', '', '2026-09-24T15:30:00+01:00'],
  ],
  'AG-0008': [
    [
      4,
      'proposed',
      'Approved',
      'Unit for Alanine',
      '2026-09-23T16:10:00+01:00',
    ],
    [
      5,
      'failed',
      'Execution failed',
      'Glucose already has a unit',
      '2026-09-24T09:31:00+01:00',
    ],
  ],
} satisfies Record<string, Array<[number, string, string, string, string]>>

const REVISIONS = [
  {
    revision: 12,
    by: MEI,
    at: '2026-09-02T16:45:00+01:00',
    ref: 'CC-0219',
    summary: 'Plate registrar records → e-signature',
    reason: 'plate registrar records now need e-signature',
  },
  {
    revision: 13,
    by: GARETH,
    at: '2026-09-09T11:02:00+01:00',
    ref: 'CC-0226',
    summary: 'Added Ambr unit tidy-up',
    reason: 'added Ambr unit tidy-up',
  },
  {
    revision: 14,
    by: ANNA,
    at: '2026-09-18T14:20:00+01:00',
    ref: 'CC-0231',
    summary: 'Range checker flags → e-signature',
    reason: 'range checker flags now need e-signature',
  },
]

interface Rendered {
  sections: Array<{
    kind: 'unchanged' | 'added' | 'changed' | 'removed'
    title: string
    subtitle?: string
    table?: { columns: string[]; rows: string[][] }
    caption?: string
  }>
  footer?: string
}

interface SeedProposal {
  display: string
  agent: string
  subject: string
  title: string
  context: string
  risk: 'high' | 'medium' | 'low'
  kind: string
  state: 'mine' | 'waiting' | 'approved' | 'rejected' | 'failed'
  signature: boolean
  approver: string
  approverRole: string
  at: string
  target: string
  summary: string
  evidence: Array<{ label: string; value: string; href?: string }>
  confidence?: { level: string; note: string }
  rendered: Rendered
  run?: number
  reason?: string
}

const METHOD_TEXT =
  'Harvest will be held at 2–8 °C, then loaded at constant flux through filter train B, primed with equilibration buffer. Filtrate is collected at each load point and read for turbidity and capsid titre. Acceptance: at least 80 % capsid step yield and 20 NTU or less.'

const DAY_SIX_COMMENT =
  'Day 6 pull: best infectious titre 4.63 × 10⁷ TU/mL, from the vial held at 2–8 °C.'

const PROPOSALS: SeedProposal[] = [
  {
    display: 'PR-0412',
    agent: 'AG-0003',
    subject: 'EXP-0142',
    title: 'Add a “Step yield by filter load” chart after the results sheet',
    context: 'run #31 · EXP-0142 notebook · Results',
    risk: 'high',
    kind: 'notebook_block.insert',
    state: 'mine',
    signature: false,
    approver: GARETH,
    approverRole: 'notebook owner',
    at: '2026-09-25T10:12:00+01:00',
    target: 'EXP-0142 notebook · Results',
    summary:
      'Adds the step yield chart from AN-0057 under the results sheet, so the notebook shows why train B was picked.',
    evidence: [
      {
        label: 'Source',
        value: 'DS-0312 · 9 rows, trains A to C at three loads',
        href: '/datasets/DS-0312',
      },
      {
        label: 'Chart',
        value: 'AN-0057, step yield by filter load',
        href: '/analysis',
      },
    ],
    confidence: {
      level: 'High',
      note: 'All nine rows are used and none is flagged.',
    },
    rendered: {
      sections: [
        {
          kind: 'unchanged',
          title: 'Clarification working sheet',
        },
        {
          kind: 'added',
          title: 'Step yield by filter load',
          table: {
            columns: ['Load', 'Train A', 'Train B', 'Train C'],
            rows: [
              ['50 L/m²', '86.0 %', '90.7 %', '80.2 %'],
              ['100 L/m²', '83.4 %', '88.2 %', '72.3 %'],
              ['150 L/m²', '75.6 %', '84.9 %', '62.8 %'],
            ],
          },
          caption: 'Step yield per filter train, loads 50 to 150 L/m².',
        },
      ],
      footer:
        'Added after the working sheet in EXP-0142. Everything else stays as it is.',
    },
    run: 31,
  },
  {
    display: 'PR-0411',
    agent: 'AG-0001',
    subject: 'DS-0311',
    title: 'Ask for a repeat of the 61.5 NTU turbidity reading',
    context: 'run #412 · DS-0311 · SMP-2248 · C-150',
    risk: 'high',
    kind: 'dataset_rows.commit',
    state: 'mine',
    signature: true,
    approver: GARETH,
    approverRole: 'dataset owner',
    run: 412,
    at: '2026-09-25T10:11:00+01:00',
    target: 'DS-0311 · SMP-2248 · Note',
    summary:
      'Adds a request to repeat the reading to the row’s note. The value stays as measured.',
    evidence: [
      { label: 'Source', value: 'DS-0311 · plate P8, well A4 · SMP-2248' },
      { label: 'Rule', value: 'Turbidity 0–50 NTU (range on the column)' },
      { label: 'Value', value: '61.5 NTU' },
    ],
    confidence: {
      level: 'High',
      note: 'The value is outside the range set on the column.',
    },
    rendered: {
      sections: [
        {
          kind: 'changed',
          title: 'Note · SMP-2248',
          subtitle: 'Turbidity outside 0–50 NTU → …. Repeat before use.',
          caption: 'The reading itself is kept as measured.',
        },
      ],
    },
  },
  {
    display: 'PR-0409',
    agent: 'AG-0005',
    subject: 'EXP-0142',
    title: 'Register the plate 5 retain as a sample',
    context: 'run #9 · Samples · ELISA plate 5',
    risk: 'medium',
    kind: 'record.create',
    state: 'mine',
    signature: true,
    approver: GARETH,
    approverRole: 'experiment owner',
    run: 9,
    at: '2026-09-25T09:20:00+01:00',
    target: 'EXP-0142 · Samples · ELISA plate 5',
    summary:
      'The plate map names a retain that has no sample record yet. Registers it so its readings can link to it.',
    evidence: [
      { label: 'Source', value: 'Plate map, ELISA plate 5' },
      { label: 'Wells', value: 'C7 and C8, labelled “Plate 5 retain”' },
    ],
    confidence: {
      level: 'Medium',
      note: 'Two wells share the name, so they read as one sample in duplicate.',
    },
    rendered: {
      sections: [
        {
          kind: 'added',
          title: 'Plate 5 retain',
          subtitle: 'Retain · 2 mL · Fridge F-2',
        },
      ],
    },
  },
  {
    display: 'PR-0407',
    agent: 'AG-0006',
    subject: 'EXP-0145',
    title: 'Draft the Method section from PRT-021 v3',
    context: 'run #14 · EXP-0145 notebook · Method',
    risk: 'medium',
    kind: 'notebook_block.insert',
    state: 'waiting',
    signature: false,
    approver: MEI,
    approverRole: 'project reviewer',
    run: 14,
    at: '2026-09-24T15:30:00+01:00',
    target: 'EXP-0145 notebook · Method',
    summary:
      'Drafts the Method section from the protocol version the experiment follows.',
    evidence: [
      { label: 'Source', value: asShown('PRT-021 v3, effective 2026-08-28') },
      { label: 'Asked by', value: 'Gareth P., from the EXP-0145 notebook' },
    ],
    rendered: {
      sections: [
        {
          kind: 'added',
          title: 'Method',
          caption: METHOD_TEXT,
        },
      ],
    },
  },
  {
    display: 'PR-0406',
    agent: 'AG-0002',
    subject: 'EXP-2105',
    title: 'Comment on EXP-2105 with the day 6 result',
    context: 'run #7 · EXP-2105',
    risk: 'high',
    kind: 'record.comment.create',
    state: 'waiting',
    signature: false,
    approver: TOM,
    approverRole: 'project lead',
    at: '2026-09-24T12:00:00+01:00',
    target: 'EXP-2105 · Comments',
    summary: 'Adds the day 6 titre as a comment, so followers see it.',
    evidence: [{ label: 'Source', value: 'EXP-2105, results table' }],
    rendered: {
      sections: [
        {
          kind: 'added',
          title: 'Comment',
          caption: DAY_SIX_COMMENT,
        },
      ],
    },
  },
  {
    display: 'PR-0405',
    agent: 'AG-0003',
    subject: 'EXP-0142',
    title: 'Update the result summary from DS-0311 S-14',
    context: 'run #30 · EXP-0142 notebook · Results',
    risk: 'high',
    kind: 'notebook_block.update',
    state: 'approved',
    signature: false,
    approver: GARETH,
    approverRole: 'notebook owner',
    at: '2026-09-24T17:05:00+01:00',
    target: 'EXP-0142 notebook · Results',
    summary: 'Rewrites the result summary with the S-14 readings.',
    evidence: [{ label: 'Source', value: 'DS-0311 snapshot S-14 · 94 rows' }],
    rendered: {
      sections: [
        {
          kind: 'changed',
          title: 'Result summary',
          subtitle: 'From snapshot S-13 to S-14',
        },
      ],
    },
    run: 30,
  },
  {
    display: 'PR-0403',
    agent: 'AG-0003',
    subject: 'EXP-0142',
    title: 'Update the result summary from DS-0311 S-13',
    context: 'run #29 · EXP-0142 notebook · Results',
    risk: 'medium',
    kind: 'notebook_block.update',
    state: 'rejected',
    signature: false,
    approver: GARETH,
    approverRole: 'notebook owner',
    at: '2026-09-23T16:02:00+01:00',
    target: 'EXP-0142 notebook · Results',
    summary: 'Rewrites the result summary with the S-13 readings.',
    evidence: [{ label: 'Source', value: 'DS-0311 snapshot S-13 · 92 rows' }],
    rendered: {
      sections: [
        {
          kind: 'changed',
          title: 'Result summary',
          subtitle: 'From snapshot S-12 to S-13',
        },
      ],
    },
    run: 29,
    reason: 'The last plate 8 readings are missing from S-13.',
  },
  {
    display: 'PR-0402',
    agent: 'AG-0008',
    subject: 'DS-0298',
    title: 'Set unit g/L on the Glucose column',
    context: 'run #5 · DS-0298 · Glucose column',
    risk: 'high',
    kind: 'dataset_rows.commit',
    state: 'failed',
    signature: false,
    approver: TOM,
    approverRole: 'dataset owner',
    run: 5,
    at: '2026-09-24T09:31:00+01:00',
    target: 'DS-0298 · Glucose column',
    summary: 'Sets the unit on a column that was imported without one.',
    evidence: [
      { label: 'Source', value: 'DS-0298 import, 84 rows missing a unit' },
    ],
    rendered: {
      sections: [
        { kind: 'changed', title: 'Glucose', subtitle: 'unit: none → g/L' },
      ],
    },
  },
]

async function one<Row extends QueryResultRow>(
  client: Client,
  query: string,
  values: unknown[],
): Promise<Row> {
  const row = (await client.query<Row>(query, values)).rows.at(0)

  if (!row) throw new Error(`seed: nothing for ${JSON.stringify(values)}`)

  return row
}

const notebook = (client: Client, identifier: string) =>
  one<{ id: string; structure_version: number }>(
    client,
    'select id, structure_version from api.records where workspace_id = $1 and identifier = $2',
    [PROCESS, identifier],
  )

const RESULTS_SHEET_BLOCK = '00000000-0000-4000-8000-000000000704'
const RESULT_SUMMARY_BLOCK = '00000000-0000-4000-8000-000000000703'

async function noteOnRow(
  client: Client,
  dataset: string,
  field: string,
  value: string | number | null,
  match: { field: string; value: number } | null,
): Promise<AgentOperation> {
  const found = await one<{
    dataset_id: string
    dataset_revision: string
    row_id: string
    row_revision: string
    field_id: string
  }>(
    client,
    `select d.id as dataset_id, d.revision as dataset_revision,
            r.id as row_id, r.revision as row_revision, f.field_id
       from api.datasets d
       join api.dataset_rows r on r.dataset_id = d.id
       join api.dataset_schema_version_fields f
         on f.schema_version_id = d.schema_version_id and f.key = $3
      where d.workspace_id = $1 and d.display_id = $2
        and ($4::text is null or exists (
          select 1 from api.dataset_row_values v
            join api.dataset_schema_version_fields m
              on m.schema_version_id = d.schema_version_id and m.field_id = v.field_id
           where v.row_id = r.id and m.key = $4 and v.numeric_value = $5))
      order by r.id limit 1`,
    [PROCESS, dataset, field, match?.field ?? null, match?.value ?? null],
  )

  return {
    kind: 'dataset_rows.commit',
    datasetId: found.dataset_id,
    expectedRevision: Number(found.dataset_revision),
    rows: [
      {
        operation: 'update',
        rowId: found.row_id,
        expectedRevision: Number(found.row_revision),
        values: { [found.field_id]: value },
      },
    ],
  }
}

/** What each proposal does once a person approves it. */
async function proposedOperation(
  client: Client,
  p: SeedProposal,
): Promise<AgentOperation> {
  switch (p.display) {
    case 'PR-0412': {
      const record = await notebook(client, 'EXP-0142')

      const view = await one<{ chart: AgentJsonDocument }>(
        client,
        `select charts->0 as chart from api.analysis_views
          where workspace_id = $1 and display_id = 'AN-0057'`,
        [PROCESS],
      )

      return {
        kind: 'notebook_block.insert',
        recordId: record.id,
        afterBlockId: RESULTS_SHEET_BLOCK,
        block: {
          type: 'chart',
          payload: { title: 'Step yield by filter load', spec: view.chart },
        },
        expectedRevision: record.structure_version,
      }
    }

    case 'PR-0411':
      return noteOnRow(
        client,
        'DS-0311',
        'note',
        'Turbidity outside 0–50 NTU. Repeat before use.',
        { field: 'turbidity', value: 61.5 },
      )

    case 'PR-0409':
      return {
        kind: 'record.create',
        workspaceId: PROCESS,
        projectId: AAV9,
        recordKind: 'sample',
        title: 'Plate 5 retain',
        status: 'available',
        properties: {
          sampleType: 'Retain',
          quantity: 2,
          quantityUnit: 'mL',
          storageLocation: 'Fridge F-2',
        },
      }

    case 'PR-0407': {
      const record = await notebook(client, 'EXP-0145')

      return {
        kind: 'notebook_block.insert',
        recordId: record.id,
        afterBlockId: null,
        block: {
          type: 'rich_text',
          payload: {
            doc: {
              type: 'doc',
              content: [
                {
                  type: 'heading',
                  attrs: { level: 2 },
                  content: [{ type: 'text', text: 'Method' }],
                },
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: METHOD_TEXT }],
                },
              ],
            },
          },
        },
        expectedRevision: record.structure_version,
      }
    }

    case 'PR-0406':
      return {
        kind: 'record.comment.create',
        recordId: (await notebook(client, 'EXP-2105')).id,
        targetKind: 'record',
        body: DAY_SIX_COMMENT,
      }

    case 'PR-0405':
    case 'PR-0403': {
      const block = await one<{ payload: AgentJsonDocument; version: number }>(
        client,
        'select payload, version from api.blocks where id = $1',
        [RESULT_SUMMARY_BLOCK],
      )

      return {
        kind: 'notebook_block.update',
        blockId: RESULT_SUMMARY_BLOCK,
        expectedVersion: block.version,
        payload: block.payload,
      }
    }

    case 'PR-0402':
      return noteOnRow(client, 'DS-0298', 'glucose', null, null)

    default:
      throw new Error(`seed: ${p.display} proposes nothing`)
  }
}

export async function seedDesignAgentRegistry(db: Db): Promise<void> {
  const { rows: existing } = await db.execute(
    sql`select 1 from api.agent_definitions where workspace_id = ${PROCESS} and display_id = 'AG-0003' limit 1`,
  )

  if (existing.length > 0) return

  const definitionIds = new Map<string, string>()

  for (const d of DEFINITIONS) {
    const { rows } = await db.execute<{ id: string }>(sql`
      insert into api.agent_definitions
        (workspace_id, display_id, name, kind, description, trigger_label, project_ids,
         owner_user_id, model_label, reads, proposes, enabled, policy)
      values (${PROCESS}, ${d.id}, ${d.name}, ${d.kind}, ${d.description}, ${d.trigger},
              ${sql.raw(`ARRAY[${d.projects.map((p) => `'${p}'`).join(',')}]::uuid[]`)},
              ${d.owner}, ${d.model}, ${sql.raw(`ARRAY[${d.reads.map((r) => `'${r.replace(/'/g, "''")}'`).join(',')}]::text[]`)},
              ${d.proposes}, ${d.enabled}, ${JSON.stringify(d.policy)}::jsonb)
      returning id`)

    definitionIds.set(d.id, rows[0].id)
  }

  const rangeChecker = definitionIds.get('AG-0001')!
  await db.execute(sql`
    insert into api.agent_runs (workspace_id, definition_id, run_number, outcome, summary, detail, started_at)
    select ${PROCESS}, ${rangeChecker}, n,
           case when n = 412 then 'proposed' else 'no_change' end,
           case when n = 412 then '1 flag proposed' else 'No change' end,
           case when n = 412 then '' else 'Nothing out of range' end,
           timestamptz '2026-09-25 10:11:00+01' - ((412 - n) * interval '3 hours')
      from generate_series(371, 412) n`)

  const runIds = new Map<string, string>()

  const { rows: flagged } = await db.execute<{ id: string }>(
    sql`select id from api.agent_runs where definition_id = ${rangeChecker} and run_number = 412`,
  )

  runIds.set('AG-0001#412', flagged[0].id)

  for (const [agent, runs] of Object.entries(RUNS)) {
    for (const [number, outcome, summary, detail, at] of runs) {
      const { rows } = await db.execute<{ id: string }>(sql`
        insert into api.agent_runs (workspace_id, definition_id, run_number, outcome, summary, detail, started_at)
        values (${PROCESS}, ${definitionIds.get(agent)!}, ${number}, ${outcome}, ${summary}, ${detail}, ${at}::timestamptz)
        returning id`)

      runIds.set(`${agent}#${number}`, rows[0].id)
    }
  }

  for (const r of REVISIONS) {
    await db.execute(sql`
      insert into api.agent_policy_revisions
        (workspace_id, revision, summary, change_ref, reason, changed_by_user_id, signed_meaning, changed_at)
      values (${PROCESS}, ${r.revision}, ${r.summary}, ${r.ref}, ${r.reason}, ${r.by},
              'I approve this change', ${r.at}::timestamptz)`)
  }

  const { rows: credentials } = await db.execute<{ id: string }>(
    sql`select id from internal.api_credentials where workspace_id = ${PROCESS} and name = 'Seed agent credential' limit 1`,
  )

  const credentialId = credentials[0]?.id ?? null

  const provenance = (agent: string, name: string, model: boolean) => ({
    agentId: agent.toLowerCase(),
    agentName: name,
    tool: { name: 'sheetbase.notebook.propose', version: '1' },
    model: model
      ? { provider: 'anthropic', name: 'claude' }
      : { provider: 'rule', name: 'rule' },
    invocationId: `seed-${agent.toLowerCase()}`,
  })

  for (const p of PROPOSALS) {
    const definition = DEFINITIONS.find((d) => d.id === p.agent)!
    const prov = provenance(p.agent, definition.name, definition.kind === 'ai')

    const operation = await withDesignClaims(db, GARETH, PROCESS, (client) =>
      proposedOperation(client, p),
    )

    // Something still waiting goes through the same door as a real proposal, so
    // the database refuses one that could not run when a person approves it.
    const proposalId =
      p.state === 'mine' || p.state === 'waiting'
        ? await withDesignClaims(db, GARETH, PROCESS, async (client) => {
            const { rows } = await client.query<{ id: string }>(
              'select id from api.propose_agent_operation($1,$2,$3,$4::jsonb,$5::jsonb,$6)',
              [
                PROCESS,
                p.title,
                p.summary,
                JSON.stringify(operation),
                JSON.stringify(prov),
                `seed-agent-${p.display}`,
              ],
            )

            return rows[0].id
          })
        : null

    const approved = p.state === 'approved'

    const status =
      p.state === 'mine' || p.state === 'waiting'
        ? 'pending'
        : p.state === 'approved'
          ? 'succeeded'
          : p.state === 'rejected'
            ? 'rejected'
            : 'failed'

    const evidence = {
      evidence: p.evidence,
      confidence: p.confidence ?? null,
      risk: p.risk,
      approverRole: p.approverRole,
    }

    const target = {
      identifier: p.subject,
      label: p.target,
      context: p.context,
    }

    const summaryChange = { rendered: p.rendered }

    if (proposalId) {
      await db.execute(sql`
        update api.agent_operation_proposals
           set display_id = ${p.display}, agent_definition_id = ${definitionIds.get(p.agent)!},
               agent_run_id = ${p.run ? (runIds.get(`${p.agent}#${p.run}`) ?? null) : null},
               approver_user_id = ${p.approver}, signature_required = ${p.signature},
               policy_evidence = ${JSON.stringify(evidence)}::jsonb,
               policy_target = ${JSON.stringify(target)}::jsonb,
               preview = preview || ${JSON.stringify(summaryChange)}::jsonb,
               risk_class = 'consequential_write', approval_policy = 'human_required',
               created_at = ${p.at}::timestamptz, updated_at = ${p.at}::timestamptz
         where id = ${proposalId}`)
      continue
    }

    const preview = {
      formatVersion: 1,
      kind: p.kind,
      target: { type: 'record', id: null, label: p.target },
      changes: [],
      ...summaryChange,
    }

    const impact = {
      formatVersion: 1,
      mutationClass: 'content',
      target: { type: 'record', id: null, label: p.target },
      createsDraft: false,
      affectedRows: 1,
      destructive: false,
    }

    await db.execute(sql`
      insert into api.agent_operation_proposals
        (workspace_id, title, summary, operation_kind, operation, preview, impact,
         risk_class, approval_policy, policy_reason, status, idempotency_key, request_digest,
         provenance, proposed_by_credential_id, display_id, agent_definition_id, agent_run_id,
         approver_user_id, signature_required, policy_evidence, policy_target,
         approved_by_user_id, approved_at, rejected_by_user_id, rejected_at, rejection_reason,
         executed_by_user_id, executed_at, error_code, error_message, created_at, updated_at)
      values (${PROCESS}, ${p.title}, ${p.summary}, ${p.kind}, ${JSON.stringify(operation)}::jsonb,
              ${JSON.stringify(preview)}::jsonb, ${JSON.stringify(impact)}::jsonb,
              'consequential_write', 'human_required',
              'A person approves each proposal.', ${status}, ${`seed-agent-${p.display}`},
              ${'a'.repeat(63) + (PROPOSALS.indexOf(p) % 10)}, ${JSON.stringify(prov)}::jsonb, ${credentialId},
              ${p.display}, ${definitionIds.get(p.agent)!},
              ${p.run ? (runIds.get(`${p.agent}#${p.run}`) ?? null) : null},
              ${p.approver}, ${p.signature}, ${JSON.stringify(evidence)}::jsonb, ${JSON.stringify(target)}::jsonb,
              ${approved || p.state === 'failed' ? p.approver : null},
              ${approved || p.state === 'failed' ? p.at : null}::timestamptz,
              ${p.state === 'rejected' ? p.approver : null},
              ${p.state === 'rejected' ? p.at : null}::timestamptz,
              ${p.state === 'rejected' ? p.reason : null},
              ${approved || p.state === 'failed' ? p.approver : null},
              ${approved || p.state === 'failed' ? p.at : null}::timestamptz,
              ${p.state === 'failed' ? 'unit_conflict' : null},
              ${p.state === 'failed' ? 'Glucose already has a unit, so the change was not written.' : null},
              ${p.at}::timestamptz, ${p.at}::timestamptz)`)
  }

  await db.execute(sql`
    update api.agent_runs r set proposal_id = p.id
      from api.agent_operation_proposals p
     where p.agent_run_id = r.id and r.workspace_id = ${PROCESS}`)
}
