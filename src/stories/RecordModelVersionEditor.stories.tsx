import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { RecordModelVersionEditor } from '#/components/models/record-model-version-editor'
import type { ModelFieldImpact } from '#/components/models/model-field-impact'
import type { RecordModelVersion } from '#/lib/record-model-versions'

const MODEL_ID = '10000000-0000-4000-8000-000000000001'
const WORKSPACE_ID = '90000000-0000-4000-8000-000000000001'
const PUBLISHED_ID = '00000000-0000-4000-8000-0000000000b3'

const draft: RecordModelVersion = {
  id: '00000000-0000-4000-8000-0000000000b4',
  model_id: MODEL_ID,
  workspace_id: WORKSPACE_ID,
  version: 4,
  revision: 1,
  lifecycle: 'draft',
  definition: {
    identifier_prefix: 'CB',
    fields: [
      {
        id: '00000000-0000-4000-8000-0000000000e1',
        field_name: 'cell_line',
        label: 'Cell line',
        logical_type: 'category',
        nullable: false,
        display_order: 0,
        lifecycle: 'active',
        default_value: null,
        validation: {},
        cardinality: 'one',
      },
      {
        id: '00000000-0000-4000-8000-0000000000e2',
        field_name: 'passage',
        label: 'Passage',
        logical_type: 'integer',
        nullable: false,
        display_order: 1,
        lifecycle: 'active',
        default_value: null,
        validation: { min: 0, max: 80 },
        cardinality: 'one',
      },
      {
        id: '00000000-0000-4000-8000-0000000000f3',
        field_name: 'viability',
        label: 'Viability',
        logical_type: 'decimal',
        nullable: true,
        display_order: 2,
        lifecycle: 'active',
        default_value: 90,
        validation: { min: 0, max: 100 },
        cardinality: 'one',
        quantity: {
          kind: 'viability',
          dimension: 'fraction',
          storageUnit: '%',
        },
      },
    ],
  },
  reason: 'Add a viability range before the release testing round',
  created_at: '2026-09-24T08:00:00.000Z',
  created_by_user_id: 'usr_01h3c9k2m4n5p6q7',
  published_at: null,
}

const emptyDraft: RecordModelVersion = {
  ...draft,
  id: '00000000-0000-4000-8000-0000000000b1',
  version: 1,
  definition: { identifier_prefix: 'CB', fields: [] },
  reason: 'Define the model',
}

const impact: ModelFieldImpact = {
  recordsOnEachVersion: [
    { versionId: draft.id, version: 4, recordCount: 2 },
    { versionId: PUBLISHED_ID, version: 3, recordCount: 41 },
  ],

  migratableRecords: 41,
  templates: 1,
  sheets: 2,
}

const emptyImpact: ModelFieldImpact = {
  recordsOnEachVersion: [
    { versionId: emptyDraft.id, version: 1, recordCount: 0 },
  ],
  migratableRecords: 0,
  templates: 0,
  sheets: 0,
}

const meta = {
  title: 'Models/Version editor',
  decorators: [
    (Story) => (
      <div className="w-[640px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

export const Draft: Story = {
  render: () => (
    <RecordModelVersionEditor
      version={draft}
      impact={impact}
      publishedFieldNames={['cell_line', 'passage']}
      publishedVersion={3}
      busy={false}
      onSave={() => {}}
    />
  ),
}

export const DraftNoFields: Story = {
  render: () => (
    <RecordModelVersionEditor
      version={emptyDraft}
      impact={emptyImpact}
      publishedFieldNames={[]}
      publishedVersion={null}
      busy={false}
      onSave={() => {}}
    />
  ),
}

export const Saving: Story = {
  render: () => (
    <RecordModelVersionEditor
      version={draft}
      impact={impact}
      publishedFieldNames={['cell_line', 'passage']}
      publishedVersion={3}
      busy
      onSave={() => {}}
    />
  ),
}
