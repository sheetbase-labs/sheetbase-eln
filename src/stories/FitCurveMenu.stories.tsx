import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { FitCurveMenu } from '#/components/notebook/fit-curve-menu'
import { chartSpecForColumns } from '#/lib/chart-sheet-source'
import type { ChartColumn } from '#/lib/chart-spec'

import { screenQueryClient } from './screen-stories'

const columns: ChartColumn[] = [
  {
    id: '0198d970-e266-4000-8000-000000000201',
    label: 'Concentration',
    logicalType: 'decimal',
  },
  {
    id: '0198d970-e266-4000-8000-000000000202',
    label: 'Rate',
    logicalType: 'decimal',
  },
]

const spec = {
  ...chartSpecForColumns(
    '0198d970-e266-4000-8000-000000000200',
    'scatter',
    columns,
  ),
  datasets: [
    {
      datasetId: '0198d970-e266-4000-8000-000000000200',
      sourceKind: 'sheet' as const,
    },
  ],
}

const client = screenQueryClient()

const meta = {
  title: 'Notebook/Fit a curve',
  component: FitCurveMenu,
  tags: ['autodocs'],
  args: {
    spec,
    title: 'Rate by concentration',
    sources: [],
    onInsertBelow: () => {},
  },
  decorators: [
    (Story) => (
      <QueryClientProvider client={client}>
        <Story />
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof FitCurveMenu>

export default meta

type Story = StoryObj<typeof meta>

export const OnASheetChart: Story = {}

export const NothingChartedYet: Story = { args: { spec: null } }
