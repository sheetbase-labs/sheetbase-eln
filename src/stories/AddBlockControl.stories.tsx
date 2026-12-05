import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { AddBlockControl } from '#/components/notebook/add-block-menu'

const meta = {
  title: 'Notebook/Add block control',
  component: AddBlockControl,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="p-6">
        <Story />
      </div>
    ),
  ],
  args: { onInsert: () => {}, label: 'Add block' },
} satisfies Meta<typeof AddBlockControl>

export default meta

type Story = StoryObj<typeof meta>

export const Button: Story = {}

export const Icon: Story = {
  args: { variant: 'icon', label: 'Add block here' },
}

export const Disabled: Story = { args: { disabled: true } }

export const AfterBlock: Story = {
  args: { after: '0198d970-e266-4000-8000-0000000000b1' },
}

export const CustomLabel: Story = {
  render: () => {
    const [inserted, setInserted] = useState<string | null>(null)

    return (
      <div className="space-y-2">
        <AddBlockControl
          label="Add a material block"
          onInsert={(type) => setInserted(type)}
        />
        {inserted ? (
          <p className="text-xs text-fg-muted" role="status">
            Inserted {inserted}
          </p>
        ) : null}
      </div>
    )
  },
}
