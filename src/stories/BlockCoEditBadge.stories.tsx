import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { CollaborationRoom } from '#/components/collaboration/collaboration-room'
import { BlockCoEditBadge } from '#/components/collaboration/presence-co-editing'

const BLOCK_ID = '0198d970-e266-4000-8000-000000000042'

const meta = {
  title: 'Collaboration/Block co-edit badge',
  component: BlockCoEditBadge,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <CollaborationRoom roomId={null}>
        <div className="flex w-96 items-center justify-between gap-3 rounded-md border border-dashed border-border px-3 py-2">
          <span className="text-xs font-medium text-fg">Results</span>
          <Story />
        </div>
      </CollaborationRoom>
    ),
  ],
  args: { blockId: BLOCK_ID, active: true },
} satisfies Meta<typeof BlockCoEditBadge>

export default meta

type Story = StoryObj<typeof meta>

export const AwaitingRoom: Story = {}

export const NotEditing: Story = { args: { active: false } }
