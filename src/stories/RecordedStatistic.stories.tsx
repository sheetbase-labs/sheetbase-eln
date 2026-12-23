import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { RecordedStatistic } from '#/components/notebook/recorded-statistic'
import { ANALYSIS_DEFINITION_VERSION } from '#/lib/analysis-definition'

const meta = {
  title: 'Notebook/Recorded statistic',
  component: RecordedStatistic,
  args: {
    statistic: {
      definitionVersion: ANALYSIS_DEFINITION_VERSION,
      kind: 'descriptive',
      datasets: [{ datasetId: 'dataset' }],
      value: { fieldId: 'y' },
      group: { fieldId: 'g' },
    },
    rows: [
      { y: 5, g: 'b' },
      { y: 7, g: 'b' },
    ],
    columns: [
      { id: 'y', label: 'Signal' },
      { id: 'g', label: 'Condition' },
    ],
    recorded: undefined,
    recordingFailed: false,
  },
} satisfies Meta<typeof RecordedStatistic>

export default meta

type Story = StoryObj<typeof meta>

export const WaitingForTheNumbers: Story = {}

export const CouldNotBeRecorded: Story = { args: { recordingFailed: true } }
