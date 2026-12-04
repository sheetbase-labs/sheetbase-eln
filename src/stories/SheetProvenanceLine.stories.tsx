import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { SheetProvenanceLine } from '#/components/sheet/canonical-sheet-workspace'
import type { BoundColumnProvenance } from '#/lib/sheet-bound-columns'

const datasetProvenance: BoundColumnProvenance = {
  sourceKind: 'dataset',
  sourceDatasetId: '770e8400-e29b-41d4-a716-446655440020',
  sourceRowId: null,
  sourceRevision: 3,
  sourceDatasetRevision: 9,
  bindingId: 'binding-1',
  sourceFieldId: 'field-1',
  definitionVersionId: 'def-1',
  definitionColumnId: 'col-1',
}

const recordProvenance: BoundColumnProvenance = {
  sourceKind: 'record',
  sourceRecordId: '660e8400-e29b-41d4-a716-446655440010',
  sourceMetadataVersion: 5,
  sourceFieldName: 'titer',
  bindingId: 'binding-1',
  sourceFieldId: 'field-1',
  definitionVersionId: 'def-1',
  definitionColumnId: 'col-1',
}

const meta = {
  title: 'Sheet/Provenance line',
  component: SheetProvenanceLine,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="w-[560px] text-xs text-fg-muted">
        <Story />
      </div>
    ),
  ],
  args: {
    columnLabel: 'Titer',
    columnOrigin: 'bound',
    provenance: { kind: 'present', provenance: datasetProvenance },
  },
} satisfies Meta<typeof SheetProvenanceLine>

export default meta

type Story = StoryObj<typeof meta>

export const DatasetBound: Story = {}

export const RecordBound: Story = {
  args: { provenance: { kind: 'present', provenance: recordProvenance } },
}

export const LocalColumn: Story = {
  args: {
    columnLabel: 'Observation',
    columnOrigin: 'local',
    provenance: null,
  },
}

export const CalculationColumn: Story = {
  args: {
    columnLabel: 'Normalised',
    columnOrigin: 'calculation',
    provenance: null,
  },
}

export const UnmatchedSource: Story = {
  args: { provenance: { kind: 'unmatched', provenance: { legacy: true } } },
}
