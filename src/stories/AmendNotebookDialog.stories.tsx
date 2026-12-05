import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { AmendNotebookDialog } from '#/components/notebook/amend-notebook-dialog'

const meta = {
  title: 'Notebook/Amend notebook dialog',
  component: AmendNotebookDialog,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { mutations: { retry: false } } })
        }
      >
        <div className="p-6">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
  args: {
    open: true,
    onOpenChange: () => {},
    recordId: '0198d970-e266-4000-8000-0000000000a1',
    onAmended: () => {},
  },
} satisfies Meta<typeof AmendNotebookDialog>

export default meta

type Story = StoryObj<typeof meta>

export const Open: Story = {
  render: () => {
    const [open, setOpen] = useState(true)

    return (
      <AmendNotebookDialog
        open={open}
        onOpenChange={setOpen}
        recordId="0198d970-e266-4000-8000-0000000000a1"
        onAmended={() => setOpen(false)}
      />
    )
  },
}

export const Closed: Story = {
  render: () => {
    const [open, setOpen] = useState(false)

    return (
      <AmendNotebookDialog
        open={open}
        onOpenChange={setOpen}
        recordId="0198d970-e266-4000-8000-0000000000a1"
        onAmended={() => {}}
      />
    )
  },
}
