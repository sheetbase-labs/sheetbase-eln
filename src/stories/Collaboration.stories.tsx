import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { PresenceSync } from '#/components/collaboration/use-set-presence'

const meta = {
  title: 'Collaboration/Presence sync',
  tags: ['autodocs'],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

export const PresenceOutsideRoom: Story = {
  render: () => (
    <div className="rounded-md border p-3 text-body">
      <PresenceSync activeBlockId="block-1" mode="editing" />
      Presence is reported only inside a room.
    </div>
  ),
}
