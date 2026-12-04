import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { CollaborationRoom } from '#/components/collaboration/collaboration-room'
import { PresenceStack } from '#/components/collaboration/presence-avatars'

const meta = {
  title: 'Collaboration/Presence stack',
  component: PresenceStack,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <CollaborationRoom roomId={null}>
        <div className="w-80 rounded-md border border-dashed border-border p-3">
          <p className="mb-2 text-xs text-fg-muted">
            Record header row · avatars appear here once a room is connected
          </p>
          <Story />
        </div>
      </CollaborationRoom>
    ),
  ],
  args: { max: 4 },
} satisfies Meta<typeof PresenceStack>

export default meta

type Story = StoryObj<typeof meta>

export const AwaitingRoom: Story = {}
