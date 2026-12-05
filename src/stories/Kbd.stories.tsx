import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Kbd } from '#/components/ui/kbd'

const meta = {
  title: 'UI/Kbd',
  component: Kbd,
  tags: ['autodocs'],
} satisfies Meta<typeof Kbd>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = { args: { children: '⌘K' } }

export const Combinations: Story = {
  render: () => (
    <div className="flex flex-col gap-2 text-body">
      <p>
        Open search <Kbd>⌘K</Kbd>
      </p>
      <p>
        Insert a block <Kbd>/</Kbd>
      </p>
      <p>
        Save the block <Kbd>⌘</Kbd> <Kbd>↵</Kbd>
      </p>
      <p>
        Show shortcuts <Kbd>?</Kbd>
      </p>
    </div>
  ),
}

export const InAMenuRow: Story = {
  render: () => (
    <div className="w-64 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-overlay">
      <div className="flex h-[30px] items-center gap-2 rounded-sm px-2 text-body">
        <span className="flex-1">Duplicate block</span>
        <Kbd>⌘D</Kbd>
      </div>
      <div className="flex h-[30px] items-center gap-2 rounded-sm px-2 text-body">
        <span className="flex-1">Delete block</span>
        <Kbd>⌫</Kbd>
      </div>
    </div>
  ),
}
