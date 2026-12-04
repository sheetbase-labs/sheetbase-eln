import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { AddBlockMenu } from '#/components/notebook/add-block-menu'
import { Button } from '#/components/ui/button'

const meta = {
  title: 'Notebook/Add block menu',
  component: AddBlockMenu,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="p-6">
        <Story />
      </div>
    ),
  ],
  args: { onAdd: () => {}, open: true, onOpenChange: () => {} },
} satisfies Meta<typeof AddBlockMenu>

export default meta

type Story = StoryObj<typeof meta>

export const Open: Story = {}

export const AfterBlock: Story = {
  args: { after: '0198d970-e266-4000-8000-0000000000b1' },
}

export const Closed: Story = {
  args: { open: false },
  render: () => (
    <Button size="sm" variant="secondary">
      Add block
    </Button>
  ),
}

export const WithTrigger: Story = {
  render: () => {
    const [open, setOpen] = useState(false)

    return (
      <AddBlockMenu
        open={open}
        onOpenChange={setOpen}
        onAdd={() => setOpen(false)}
      />
    )
  },
}
