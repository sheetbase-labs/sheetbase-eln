import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'

interface Row {
  id: string
  name: string
  status: string
  owner: string
  location: string
}

const ROWS: Row[] = [
  {
    id: 'S-0003',
    name: 'Harvest lot HL-0934',
    status: 'Active',
    owner: 'Priya',
    location: 'Freezer 2',
  },
  {
    id: 'S-0001',
    name: 'Clarified lysate',
    status: 'Active',
    owner: 'Tom',
    location: 'Cold room',
  },
]

const COLUMNS: RegistryColumn<Row>[] = [
  { id: 'id', header: 'ID', accessorKey: 'id' },
  { id: 'name', header: 'Name', accessorKey: 'name', meta: { grow: true } },
  { id: 'status', header: 'Status', accessorKey: 'status' },
  { id: 'owner', header: 'Owner', accessorKey: 'owner' },
  { id: 'location', header: 'Location', accessorKey: 'location' },
]

const meta = {
  title: 'Lists/Phone rows',
  parameters: { viewport: { defaultViewport: 'mobile1' } },
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

/** On a phone every list shows two lines per row, built from its columns. */
export const Rows: Story = {
  render: () => (
    <div className="flex h-80 flex-col">
      <RegistryGrid
        label="Samples"
        rows={ROWS}
        columns={COLUMNS}
        getRowId={(row) => row.id}
        selectable={false}
        phoneRows
      />
    </div>
  ),
}

/** A table inside a page keeps every column that has something to say. */
export const InsideAPage: Story = {
  render: () => (
    <RegistryGrid
      label="Samples"
      rows={ROWS}
      columns={COLUMNS}
      getRowId={(row) => row.id}
      selectable={false}
    />
  ),
}
