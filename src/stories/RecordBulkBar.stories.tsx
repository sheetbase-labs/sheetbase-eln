import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { RecordBulkBar } from '#/components/inventory/record-bulk-bar'
import { ArchiveDialog } from '#/components/inventory/record-bulk-dialogs'
import type { BulkSelection } from '#/components/inventory/bulk-selection'
import { screenQueryClient } from './screen-stories'

function selection(ids: string[]): BulkSelection {
  return {
    ids,
    count: ids.length,
    has: (id) => ids.includes(id),
    toggle: () => {},
    setMany: () => {},
    retain: () => {},
    replace: () => {},
    clear: () => {},
  }
}

const meta = {
  title: 'Inventory/Record bulk bar',
  decorators: [
    (Story) => (
      <QueryClientProvider client={screenQueryClient()}>
        <Story />
      </QueryClientProvider>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

export const Editor: Story = {
  render: () => (
    <RecordBulkBar
      selection={selection(['a', 'b', 'c'])}
      kind="sample"
      move="location"
      canWrite
      onChanged={() => {}}
    />
  ),
}

export const ViewerOnly: Story = {
  render: () => (
    <RecordBulkBar
      selection={selection(['a'])}
      canWrite={false}
      onChanged={() => {}}
    />
  ),
}

export const ArchiveConfirmation: Story = {
  render: () => (
    <ArchiveDialog
      open
      onOpenChange={() => {}}
      count={3}
      run={() => Promise.resolve({ doneIds: [], done: [], failed: [] })}
      onDone={() => {}}
    />
  ),
}
