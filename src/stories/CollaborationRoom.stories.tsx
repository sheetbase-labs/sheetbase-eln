import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { CollaborationRoom } from '#/components/collaboration/collaboration-room'

const roomId = 'ws_0198d970-e266-4000-8000-00000000ffff__record__rec-1'

const meta = {
  title: 'Collaboration/Room',
  component: CollaborationRoom,
  tags: ['autodocs'],
  args: {
    roomId: null,
    children: (
      <div className="w-80 space-y-1 rounded-md border border-border p-3">
        <p className="text-xs font-medium text-fg">Virus stability at 4 °C</p>
        <p className="text-xs text-fg-muted">
          Collaboration is off for this surface, so the room boundary is
          transparent and the page renders unchanged.
        </p>
      </div>
    ),
  },
} satisfies Meta<typeof CollaborationRoom>

export default meta

type Story = StoryObj<typeof meta>

export const NoRoom: Story = {}

export const WithRoomId: Story = { args: { roomId } }
