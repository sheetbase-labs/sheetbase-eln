import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { CommentButton } from '#/components/collaboration/comment-button'

const meta = {
  title: 'Collaboration/Comment button',
  component: CommentButton,
  tags: ['autodocs'],
  args: { count: 3, label: 'Comments on this block', onClick: () => {} },
} satisfies Meta<typeof CommentButton>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const ManyComments: Story = { args: { count: 14 } }

export const NoComments: Story = { args: { count: 0 } }

export const Boundary: Story = { args: { count: 9 } }

export const InHeaderRow: Story = {
  render: (args) => (
    <div className="flex w-80 items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
      <span className="text-xs font-medium text-fg">Results</span>
      <CommentButton {...args} />
    </div>
  ),
}
