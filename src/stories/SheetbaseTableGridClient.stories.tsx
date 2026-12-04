import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { SheetbaseTableGridClient } from '#/components/sheet/sheetbase-table-grid-client'
import type { SheetbaseGridProps } from '#/components/sheet/sheetbase-grid'

const columns: SheetbaseGridProps['columns'] = [
  { id: 'time', label: 'Time (h)', source: 'bound', type: 'number' },
  { id: 'od', label: 'OD₆₀₀', source: 'bound', type: 'number' },
  {
    id: 'condition',
    label: 'Condition',
    source: 'bound',
    type: 'select',
    options: ['4 °C', '25 °C', '37 °C'],
  },
  {
    id: 'sampled',
    label: 'Sampled',
    source: 'local',
    type: 'checkbox',
  },
  {
    id: 'sample',
    label: 'Sample',
    source: 'bound',
    type: 'record',
    readOnly: true,
  },
]

const rows: SheetbaseGridProps['rows'] = [
  { id: 'row-1', cells: [0, 0.05, '4 °C', true, 'SMP-2026-0142'] },
  { id: 'row-2', cells: [2, 0.12, '4 °C', true, 'SMP-2026-0142'] },
  { id: 'row-3', cells: [4, 0.34, '25 °C', false, 'SMP-2026-0143'] },
  { id: 'row-4', cells: [6, 0.68, '25 °C', false, 'SMP-2026-0143'] },
]

const meta = {
  title: 'Sheet/Table grid client',
  component: SheetbaseTableGridClient,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="w-[880px] max-w-full">
        <Story />
      </div>
    ),
  ],
  args: { columns, rows, ariaLabel: 'Plate reader kinetics', height: 320 },
} satisfies Meta<typeof SheetbaseTableGridClient>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const ReadOnly: Story = { args: { readOnly: true } }

export const SpareRows: Story = { args: { spareRows: 3 } }

export const AppendRow: Story = {
  args: { appendRow: { label: 'New run' }, spareRows: 3 },
}

export const NoRows: Story = { args: { rows: [] } }

export const ResizableAndReorderable: Story = {
  args: { resizable: true, reorderable: true, rowHeaders: false },
}

export const Narrow: Story = {
  decorators: [
    (Story) => (
      <div className="w-[420px] max-w-full">
        <Story />
      </div>
    ),
  ],
}
