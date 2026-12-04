import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { RecordModelNew } from '#/components/models/record-model-new'
import { RecordModelRecord } from '#/components/models/record-model-record'
import { RecordModelRecords } from '#/components/models/record-model-records'
import {
  recordModelDetailQueryKeys,
  recordModelQueryKeys,
} from '#/components/models/models-data'
import type {
  RecordModelProject,
  RecordModelRecord as ModelRecord,
  RecordModelUsedBy,
  WorkspaceRecordModel,
} from '#/components/models/models-data'
import type { ModelFieldDefinition } from '#/lib/model-fields'
import type { ModelRule } from '#/lib/model-rules'
import type { TimelineEventWire } from '#/lib/sign-002'
import { holdRead, screenQueryClient, screenRoutes } from './screen-stories'
import type { ReadSeed, UnseededRead } from './screen-stories'

const MODEL_KEY = 'cell_bank'
const MODEL_ID = '10000000-0000-4000-8000-000000000001'
const WORKSPACE_ID = '90000000-0000-4000-8000-000000000001'
const RECORD_ID = '20000000-0000-4000-8000-000000000003'
const PROJECT_ID = '30000000-0000-4000-8000-000000000001'
const SECOND_PROJECT_ID = '30000000-0000-4000-8000-000000000002'

const model: WorkspaceRecordModel = {
  id: MODEL_ID,
  workspace_id: WORKSPACE_ID,
  key: MODEL_KEY,
  name: 'Cell bank',
  description: 'Frozen cell bank lots and their release readings.',
  identifier_prefix: 'CB',
  lifecycle: 'active',
  current_version: 4,
  created_at: '2026-05-02T09:00:00.000Z',
  updated_at: '2026-09-25T08:30:00.000Z',
}

const fields: ModelFieldDefinition[] = [
  {
    id: '40000000-0000-4000-8000-000000000001',
    modelKey: MODEL_KEY,
    fieldName: 'cell_line',
    label: 'Cell line',
    description: null,
    displayOrder: 0,
    logicalType: 'category',
    nullable: false,
    defaultValue: null,
    unit: null,
    quantity: null,
    validation: {},
    cardinality: 'one',
    categorySource: { kind: 'embedded' },
    relationship: null,
    lifecycle: 'active',
    options: [
      {
        id: '41000000-0000-4000-8000-000000000001',
        key: 'cho_k1',
        label: 'CHO-K1',
        displayOrder: 0,
        lifecycle: 'active',
      },
      {
        id: '41000000-0000-4000-8000-000000000002',
        key: 'hek293',
        label: 'HEK293',
        displayOrder: 1,
        lifecycle: 'active',
      },
    ],
    createdAt: '2026-05-02T09:00:00.000Z',
  },
  {
    id: '40000000-0000-4000-8000-000000000002',
    modelKey: MODEL_KEY,
    fieldName: 'passage',
    label: 'Passage',
    description: null,
    displayOrder: 1,
    logicalType: 'integer',
    nullable: false,
    defaultValue: null,
    unit: null,
    quantity: null,
    validation: { min: 0, max: 80 },
    cardinality: 'one',
    categorySource: null,
    relationship: null,
    lifecycle: 'active',
    options: [],
    createdAt: '2026-05-02T09:00:00.000Z',
  },
  {
    id: '40000000-0000-4000-8000-000000000003',
    modelKey: MODEL_KEY,
    fieldName: 'sterility',
    label: 'Sterility test passed',
    description: null,
    displayOrder: 2,
    logicalType: 'boolean',
    nullable: false,
    defaultValue: false,
    unit: null,
    quantity: null,
    validation: {},
    cardinality: 'one',
    categorySource: null,
    relationship: null,
    lifecycle: 'active',
    options: [],
    createdAt: '2026-05-02T09:00:00.000Z',
  },
  {
    id: '40000000-0000-4000-8000-000000000004',
    modelKey: MODEL_KEY,
    fieldName: 'viability',
    label: 'Viability',
    description: null,
    displayOrder: 3,
    logicalType: 'decimal',
    nullable: true,
    defaultValue: null,
    unit: null,
    quantity: { kind: 'viability', dimension: 'fraction', storageUnit: '%' },
    validation: { min: 0, max: 100 },
    cardinality: 'one',
    categorySource: null,
    relationship: null,
    lifecycle: 'active',
    options: [],
    createdAt: '2026-09-01T09:00:00.000Z',
  },
  {
    id: '40000000-0000-4000-8000-000000000005',
    modelKey: MODEL_KEY,
    fieldName: 'freeze_date',
    label: 'Frozen on',
    description: null,
    displayOrder: 4,
    logicalType: 'date',
    nullable: true,
    defaultValue: null,
    unit: null,
    quantity: null,
    validation: {},
    cardinality: 'one',
    categorySource: null,
    relationship: null,
    lifecycle: 'active',
    options: [],
    createdAt: '2026-05-02T09:00:00.000Z',
  },
]

const records: ModelRecord[] = [
  {
    id: RECORD_ID,
    identifier: 'CB-0013',
    title: 'CHO-K1 MCB lot 3',
    kind: MODEL_KEY,
    status: 'draft',

    custom_fields: { cell_line: 'cho_k1', passage: 12, sterility: true },
    properties: null,
    tags: [],
    created_at: '2026-07-14T09:12:00.000Z',
    updated_at: '2026-08-04T15:02:00.000Z',
    archived_at: null,
  },
  {
    id: '20000000-0000-4000-8000-000000000002',
    identifier: 'CB-0012',
    title: 'HEK293 WCB lot 7',
    kind: MODEL_KEY,
    status: 'approved',
    custom_fields: {
      cell_line: 'hek293',
      passage: 4,
      sterility: true,
      viability: 92,
      freeze_date: '2026-09-21',
    },
    properties: null,
    tags: [],
    created_at: '2026-09-21T10:40:00.000Z',
    updated_at: '2026-09-25T08:30:00.000Z',
    archived_at: null,
  },
  {
    id: '20000000-0000-4000-8000-000000000001',
    identifier: 'CB-0011',
    title: 'CHO-K1 WCB lot 1',
    kind: MODEL_KEY,
    status: 'quarantined',
    custom_fields: {
      cell_line: 'cho_k1',
      passage: 31,
      sterility: false,
      viability: null,
    },
    properties: null,
    tags: [],
    created_at: '2026-05-06T13:20:00.000Z',
    updated_at: '2026-05-30T09:00:00.000Z',
    archived_at: null,
  },
]

const projects: RecordModelProject[] = [
  { id: PROJECT_ID, key: 'stable_cell_lines', title: 'Stable cell lines' },
]

const secondProject: RecordModelProject = {
  id: SECOND_PROJECT_ID,
  key: 'process_development',
  title: 'Process development',
}

const usedBy: RecordModelUsedBy[] = [
  {
    linkType: 'material_of',
    createdAt: '2026-09-27T11:05:00.000Z',
    source: {
      id: '60000000-0000-4000-8000-000000000001',
      identifier: 'MAT-0008',
      title: 'Working cell bank CB-0012',
      kind: 'material',
    },
  },
  {
    linkType: 'input_of',
    createdAt: '2026-09-26T09:30:00.000Z',
    source: {
      id: '60000000-0000-4000-8000-000000000002',
      identifier: 'EXP-0042',
      title: 'Release testing — lot 3',
      kind: 'experiment',
    },
  },
  {
    linkType: 'referenced_by',
    createdAt: '2026-09-28T14:20:00.000Z',
    source: null,
  },
]

const timeline: TimelineEventWire[] = [
  {
    type: 'change_event',
    id: 'ev-41',
    seq: 41,
    ts: '2026-07-14T09:12:00.000Z',
    title: 'create',
    actorUserId: '50000000-0000-4000-8000-000000000001',
    operation: 'create',
    payload: { title: 'CHO-K1 MCB lot 3' },
  },
  {
    type: 'change_event',
    id: 'ev-48',
    seq: 48,
    ts: '2026-07-22T16:04:00.000Z',
    title: 'update',
    actorUserId: '50000000-0000-4000-8000-000000000002',
    operation: 'update',
    payload: { custom_fields: { passage: 12 } },
  },
  {
    type: 'revision',
    id: 'rev-9',
    seq: null,
    ts: '2026-08-02T10:00:00.000Z',
    title: 'revision created',
    actorUserId: '50000000-0000-4000-8000-000000000002',
    reason: 'Corrected the passage number after the second count',
  },
  {
    type: 'check',
    id: 'chk-3',
    seq: null,
    ts: '2026-08-03T08:40:00.000Z',
    title: 'sterility check',
    actorUserId: '50000000-0000-4000-8000-000000000003',
    overallStatus: 'passed',
  },
  {
    type: 'comment',
    id: 'cmt-2',
    seq: null,
    ts: '2026-08-04T15:02:00.000Z',
    title: 'comment',
    actorUserId: '50000000-0000-4000-8000-000000000001',
    state: 'resolved',
    reason: 'Second count agrees; carried forward.',
  },
]

const rules: ModelRule[] = [
  {
    id: '70000000-0000-4000-8000-000000000001',
    workspaceId: WORKSPACE_ID,
    modelKey: MODEL_KEY,
    name: 'A release reading is required',
    fieldKeys: ['viability'],
    condition: { field: 'viability', op: 'is_null' },
    effect: 'block',
    message:
      'Record a viability reading before this cell bank can be released.',
    createdAt: '2026-09-01T09:00:00.000Z',
    updatedAt: '2026-09-01T09:00:00.000Z',
  },
  {
    id: '70000000-0000-4000-8000-000000000002',
    workspaceId: WORKSPACE_ID,
    modelKey: MODEL_KEY,
    name: 'High passage is flagged',
    fieldKeys: ['passage'],
    condition: { field: 'passage', op: 'gte', value: 30 },
    effect: 'warn',
    message: 'Passage numbers of 30 or more are flagged for review.',
    createdAt: '2026-09-01T09:00:00.000Z',
    updatedAt: '2026-09-01T09:00:00.000Z',
  },
]

const listReads = [
  recordModelQueryKeys.model(MODEL_KEY),
  recordModelQueryKeys.fields(MODEL_KEY),
  recordModelQueryKeys.records(MODEL_KEY),
]

const newRecordReads = [
  ...listReads,
  recordModelDetailQueryKeys.rules(MODEL_KEY),
  recordModelDetailQueryKeys.projects,
]

const recordReads = [
  recordModelQueryKeys.model(MODEL_KEY),
  recordModelQueryKeys.fields(MODEL_KEY),
  recordModelDetailQueryKeys.record(RECORD_ID),
  recordModelDetailQueryKeys.usedBy(RECORD_ID),
  recordModelDetailQueryKeys.timeline(RECORD_ID),
]

function provider(
  seeds: ReadSeed[] = [],
  held: { keys: readonly (readonly unknown[])[]; read: UnseededRead }[] = [],
) {
  const client = screenQueryClient({ data: seeds })

  for (const group of held) {
    for (const key of group.keys) holdRead(client, key, group.read)
  }

  return (Story: () => React.ReactNode) => (
    <QueryClientProvider client={client}>
      <Story />
    </QueryClientProvider>
  )
}

const modelSeeds: ReadSeed[] = [
  { key: recordModelQueryKeys.model(MODEL_KEY), value: model },
]

const fieldSeeds: ReadSeed[] = [
  { key: recordModelQueryKeys.fields(MODEL_KEY), value: fields },
]

function rulesSeed(modelRules: ModelRule[]): ReadSeed[] {
  return [
    { key: recordModelDetailQueryKeys.rules(MODEL_KEY), value: modelRules },
  ]
}

function projectSeeds(modelProjects: RecordModelProject[]): ReadSeed[] {
  return [{ key: recordModelDetailQueryKeys.projects, value: modelProjects }]
}

const invisibleModelSeeds: ReadSeed[] = [
  { key: recordModelQueryKeys.fields(MODEL_KEY), value: [] },
  { key: recordModelQueryKeys.records(MODEL_KEY), value: [] },
]

const listSeeds: ReadSeed[] = [
  ...modelSeeds,
  ...fieldSeeds,
  { key: recordModelQueryKeys.records(MODEL_KEY), value: records },
]

const recordSeeds: ReadSeed[] = [
  ...modelSeeds,
  ...fieldSeeds,
  { key: recordModelDetailQueryKeys.record(RECORD_ID), value: records[0] },
  { key: recordModelDetailQueryKeys.usedBy(RECORD_ID), value: usedBy },
  { key: recordModelDetailQueryKeys.timeline(RECORD_ID), value: timeline },
]

const ROUTES = screenRoutes('/models/$modelId/records', [
  '/models/$modelId/records/new',
  '/models/$modelId/records/$recordId',
  '/models',
  '/projects',
])

const meta = {
  title: 'Models/Record screens',
  parameters: {
    tanstack: {
      router: {
        route: ROUTES,

        path: '/models/$modelId/records',
        params: { modelId: MODEL_KEY },
      },
    },
  },
  decorators: [
    (Story) => (
      <div className="h-[720px] w-[1040px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

export const Records: Story = {
  decorators: [provider(listSeeds)],
  render: () => <RecordModelRecords modelKey={MODEL_KEY} />,
}

export const RecordsEmpty: Story = {
  decorators: [
    provider([
      ...modelSeeds,
      ...fieldSeeds,
      { key: recordModelQueryKeys.records(MODEL_KEY), value: [] },
    ]),
  ],
  render: () => <RecordModelRecords modelKey={MODEL_KEY} />,
}

export const RecordsLoading: Story = {
  decorators: [provider([], [{ keys: listReads, read: 'pending' }])],
  render: () => <RecordModelRecords modelKey={MODEL_KEY} />,
}

export const RecordsModelNotVisible: Story = {
  decorators: [
    provider([
      { key: recordModelQueryKeys.model(MODEL_KEY), value: null },

      ...invisibleModelSeeds,
    ]),
  ],
  render: () => <RecordModelRecords modelKey={MODEL_KEY} />,
}

export const RecordsReadRefused: Story = {
  decorators: [
    provider(
      [...modelSeeds, ...fieldSeeds],
      [{ keys: [recordModelQueryKeys.records(MODEL_KEY)], read: 'denied' }],
    ),
  ],
  render: () => <RecordModelRecords modelKey={MODEL_KEY} />,
}

export const NewRecord: Story = {
  decorators: [
    provider([...listSeeds, ...projectSeeds(projects), ...rulesSeed([])]),
  ],
  render: () => <RecordModelNew modelKey={MODEL_KEY} />,
}

export const NewRecordProjectPicker: Story = {
  decorators: [
    provider([
      ...listSeeds,
      ...projectSeeds([...projects, secondProject]),
      ...rulesSeed([]),
    ]),
  ],
  render: () => <RecordModelNew modelKey={MODEL_KEY} />,
}

export const NewRecordNoProject: Story = {
  decorators: [provider([...listSeeds, ...projectSeeds([]), ...rulesSeed([])])],
  render: () => <RecordModelNew modelKey={MODEL_KEY} />,
}

export const NewRecordNoFields: Story = {
  decorators: [
    provider([
      ...modelSeeds,
      { key: recordModelQueryKeys.fields(MODEL_KEY), value: [] },
      { key: recordModelQueryKeys.records(MODEL_KEY), value: records },
      ...projectSeeds(projects),
      ...rulesSeed([]),
    ]),
  ],
  render: () => <RecordModelNew modelKey={MODEL_KEY} />,
}

export const NewRecordLoading: Story = {
  decorators: [provider([], [{ keys: newRecordReads, read: 'pending' }])],
  render: () => <RecordModelNew modelKey={MODEL_KEY} />,
}

export const NewRecordModelNotVisible: Story = {
  decorators: [
    provider([
      { key: recordModelQueryKeys.model(MODEL_KEY), value: null },
      ...invisibleModelSeeds,
      ...projectSeeds(projects),
      ...rulesSeed([]),
    ]),
  ],
  render: () => <RecordModelNew modelKey={MODEL_KEY} />,
}

export const NewRecordBlockedByRules: Story = {
  decorators: [
    provider([...listSeeds, ...projectSeeds(projects), ...rulesSeed(rules)]),
  ],
  render: () => <RecordModelNew modelKey={MODEL_KEY} />,
}

export const Record: Story = {
  decorators: [provider(recordSeeds)],
  render: () => <RecordModelRecord modelKey={MODEL_KEY} recordId={RECORD_ID} />,
}

export const RecordNoHistory: Story = {
  decorators: [
    provider([
      ...modelSeeds,
      ...fieldSeeds,
      { key: recordModelDetailQueryKeys.record(RECORD_ID), value: records[1] },
      { key: recordModelDetailQueryKeys.usedBy(RECORD_ID), value: [] },
      { key: recordModelDetailQueryKeys.timeline(RECORD_ID), value: [] },
    ]),
  ],
  render: () => <RecordModelRecord modelKey={MODEL_KEY} recordId={RECORD_ID} />,
}

export const RecordLoading: Story = {
  decorators: [provider([], [{ keys: recordReads, read: 'pending' }])],
  render: () => <RecordModelRecord modelKey={MODEL_KEY} recordId={RECORD_ID} />,
}

export const RecordNotFound: Story = {
  decorators: [
    provider([
      ...modelSeeds,
      ...fieldSeeds,
      { key: recordModelDetailQueryKeys.record(RECORD_ID), value: null },

      { key: recordModelDetailQueryKeys.usedBy(RECORD_ID), value: [] },
      { key: recordModelDetailQueryKeys.timeline(RECORD_ID), value: [] },
    ]),
  ],
  render: () => <RecordModelRecord modelKey={MODEL_KEY} recordId={RECORD_ID} />,
}

export const RecordHistoryFailed: Story = {
  decorators: [
    provider(
      [
        ...modelSeeds,
        ...fieldSeeds,
        {
          key: recordModelDetailQueryKeys.record(RECORD_ID),
          value: records[0],
        },
        { key: recordModelDetailQueryKeys.usedBy(RECORD_ID), value: usedBy },
      ],
      [
        {
          keys: [recordModelDetailQueryKeys.timeline(RECORD_ID)],
          read: 'error',
        },
      ],
    ),
  ],
  render: () => <RecordModelRecord modelKey={MODEL_KEY} recordId={RECORD_ID} />,
}
