import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { CollaborationRoom } from '#/components/collaboration/collaboration-room'
import { RemoteSelectionChips } from '#/components/collaboration/presence-selection-chips'

const meta = {
  title: 'Collaboration/Remote selection chips',
  component: RemoteSelectionChips,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <CollaborationRoom roomId={null}>
        <div className="w-96 rounded-md border border-dashed border-border p-3">
          <p className="mb-2 text-xs text-fg-muted">
            Sheet toolbar · one chip per remote selection once a room is
            connected
          </p>
          <Story />
        </div>
      </CollaborationRoom>
    ),
  ],
} satisfies Meta<typeof RemoteSelectionChips>

export default meta

type Story = StoryObj<typeof meta>

export const AwaitingRoom: Story = {}

export const AwaitingRoomWithAffordance: Story = {
  args: { onSelect: () => {} },
}
