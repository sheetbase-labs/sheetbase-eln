import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { SheetGrid } from '#/components/ui/sheet-grid'
import type { GridColumn } from '#/components/ui/sheet-grid'

type Reading = {
  time: string
  load: number
  pressure: number
  flux: number
  yield: number
}

const READINGS: Reading[] = [
  { time: '0:00', load: 0, pressure: 0.4, flux: 142.5, yield: 96.8 },
  { time: '0:30', load: 62, pressure: 0.9, flux: 118.2, yield: 92.1 },
  { time: '1:00', load: 128, pressure: 1.6, flux: 86.4, yield: 84.5 },
  { time: '1:30', load: 141, pressure: 2.1, flux: 61.8, yield: 75.6 },
  { time: '2:00', load: 150, pressure: 2.8, flux: 40.2, yield: 68.3 },
]

const COLUMNS: GridColumn<Reading>[] = [
  {
    key: 'time',
    label: 'Time',
    source: { kind: 'dataset', label: 'DS-0310' },
    cell: (r) => r.time,
  },
  {
    key: 'load',
    label: 'Load',
    unit: 'L/m²',
    align: 'right',
    source: { kind: 'dataset', label: 'DS-0310' },
    cell: (r) => r.load,
  },
  {
    key: 'pressure',
    label: 'TMP',
    unit: 'bar',
    align: 'right',
    source: { kind: 'dataset', label: 'DS-0310' },
    cell: (r) => r.pressure.toFixed(1),
  },
  {
    key: 'flux',
    label: 'Flux',
    unit: 'L/m²·h',
    align: 'right',
    source: { kind: 'dataset', label: 'DS-0310' },
    cell: (r) => r.flux.toFixed(1),
  },
  {
    key: 'yield',
    label: 'Step yield',
    unit: '%',
    align: 'right',
    derived: true,
    source: { kind: 'calc', label: 'Calculated' },
    cell: (r) => r.yield.toFixed(1),
  },
]

type Variant = 'default' | 'override' | 'invalid' | 'unsourced'

function ReadingsGrid({
  variant = 'default',
  label = 'Filtration readings',
}: {
  variant?: Variant
  label?: string
}) {
  const columns = COLUMNS.map((column) => {
    if (variant === 'override' && column.key === 'flux') {
      return {
        ...column,
        source: { kind: 'local' as const, label: 'Local override' },
      }
    }

    if (variant === 'unsourced') {
      return { ...column, source: undefined }
    }

    return column
  })

  return (
    <SheetGrid<Reading>
      label={label}
      columns={columns}
      rows={READINGS}
      invalid={
        variant === 'invalid'
          ? (row, key) =>
              row.load > 140 && (key === 'flux' || key === 'pressure')
          : undefined
      }
    />
  )
}

const meta = {
  title: 'UI/Sheet grid',
  component: ReadingsGrid,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { variant: 'default' },
} satisfies Meta<typeof ReadingsGrid>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const WithLocalOverride: Story = { args: { variant: 'override' } }

export const WithInvalidCells: Story = { args: { variant: 'invalid' } }

export const WithoutSources: Story = { args: { variant: 'unsourced' } }

export const Named: Story = {
  args: { label: 'Filtration readings, run 148' },
}
