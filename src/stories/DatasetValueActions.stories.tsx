import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  ClearSystemFlagDialog,
  MarkOutOfRangeDialog,
  ValueActions,
} from '#/components/datasets/value-actions'
import type { DatasetValueFlag } from '#/lib/dataset-flags'
import { screenQueryClient } from './screen-stories'

const noop = () => {}

const base = {
  datasetId: '0198d970-e266-4000-8000-000000000d01',
  rowId: '0198d970-e266-4000-8000-0000000r0001',
  fieldId: 'field-viability',
  fieldLabel: 'Viability',
  value: 118.4,
  onChanged: noop,
}

const sample = {
  id: '0198d970-e266-4000-8000-00000000smp1',
  identifier: 'SMP-2231',
}

const meta = {
  title: 'Datasets/Selected value actions',
  component: ValueActions,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <QueryClientProvider client={screenQueryClient()}>
        <div className="w-[460px] max-w-full">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
  parameters: { layout: 'centered' },

  args: { ...base, canWrite: true },
} satisfies Meta<typeof ValueActions>

export default meta

type Story = StoryObj<typeof meta>

export const Unflagged: Story = {
  args: { ...base, canWrite: true, sourceSample: sample },
}

export const NoSourceSample: Story = {
  args: { ...base, canWrite: true, sourceSample: null },
}

export const ManuallyFlagged: Story = {
  args: {
    ...base,
    canWrite: true,
    sourceSample: sample,
    flags: [
      {
        id: 'flag-1',
        datasetId: base.datasetId,
        rowId: base.rowId,
        fieldId: base.fieldId,
        kind: 'out_of_range',
        source: 'manual',
        reason: 'Above the assay’s validated range',
        comment: 'Re-read at 600 nm before the next run.',
        setAt: '2026-10-14T09:12:00.000Z',
      },
    ],
  },
}

export const RuleFlagged: Story = {
  args: {
    ...base,
    canWrite: true,
    sourceSample: sample,
    flags: [
      {
        id: 'flag-2',
        datasetId: base.datasetId,
        rowId: base.rowId,
        fieldId: base.fieldId,
        kind: 'out_of_range',
        source: 'system',
        systemRule: 'out_of_range',
        reason: 'Outside the accepted range for this assay',
        comment: null,
        evaluatedValue: 118.4,
        threshold: { min: 60, max: 110 },
        evaluatedAt: '2026-10-14T08:00:00.000Z',
        setAt: '2026-10-14T08:00:00.000Z',
      },
      {
        id: 'flag-3',
        datasetId: base.datasetId,
        rowId: base.rowId,
        fieldId: base.fieldId,
        kind: 'high_cv',
        source: 'system',
        systemRule: 'high_cv',
        reason: 'Replicates disagree',
        comment: null,
        evaluatedValue: 21.4,
        threshold: { cvPercent: 21.4, replicateCount: 3, maxCvPercent: 15 },
        evaluatedAt: '2026-10-14T08:00:00.000Z',
        setAt: '2026-10-14T08:00:00.000Z',
      },
    ],
  },
}

export const ReadOnly: Story = {
  args: {
    ...base,
    canWrite: false,
    sourceSample: sample,
    flags: [
      {
        id: 'flag-4',
        datasetId: base.datasetId,
        rowId: base.rowId,
        fieldId: base.fieldId,
        kind: 'missing_unit',
        source: 'manual',
        reason: 'No unit recorded',
        comment: null,
        setAt: '2026-10-13T15:40:00.000Z',
      },
    ],
  },
}

export const MarkOutOfRange: Story = {
  render: () => (
    <MarkOutOfRangeDialog
      open
      onOpenChange={noop}
      fieldLabel={base.fieldLabel}
      value={base.value}
      onSubmit={noop}
    />
  ),
}

export const ClearSystemFlag: Story = {
  render: () => (
    <ClearSystemFlagDialog
      open
      onOpenChange={noop}
      flagLabel="Out of range"
      onSubmit={noop}
    />
  ),
}

export const DialogsBusy: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      <MarkOutOfRangeDialog
        open
        onOpenChange={noop}
        fieldLabel={base.fieldLabel}
        value={base.value}
        busy
        onSubmit={noop}
      />
    </div>
  ),
}

export const NoValue: Story = {
  args: { ...base, value: null, canWrite: true, sourceSample: null },
}

const flag = (overrides: Partial<DatasetValueFlag> = {}): DatasetValueFlag => ({
  id: 'flag-x',
  datasetId: base.datasetId,
  rowId: base.rowId,
  fieldId: base.fieldId,
  kind: 'out_of_range',
  reason: 'Out of range',
  comment: null,
  setAt: '2026-10-14T09:12:00.000Z',
  ...overrides,
})

export const EveryFlagKind: Story = {
  args: {
    ...base,
    canWrite: true,
    sourceSample: sample,
    flags: [
      flag({ id: 'k1', kind: 'out_of_range' }),
      flag({ id: 'k2', kind: 'missing_unit' }),
      flag({ id: 'k3', kind: 'above_curve' }),
      flag({ id: 'k4', kind: 'high_cv' }),
    ],
  },
}
