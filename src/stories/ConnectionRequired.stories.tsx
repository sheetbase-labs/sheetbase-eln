import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ConnectionRequired } from '#/components/offline/connection-required'
import { CONNECTION_REQUIRED_REASONS } from '#/components/offline/connection-reasons'
import { Button } from '#/components/ui/button'

const meta = {
  title: 'Offline/Connection required',
  component: ConnectionRequired,
  tags: ['autodocs'],
  args: {
    online: false,
    reason: CONNECTION_REQUIRED_REASONS.submit,
    children: ({ disabled, describedBy }) => (
      <Button
        variant="primary"
        disabled={disabled}
        aria-describedby={describedBy}
      >
        Submit for review
      </Button>
    ),
  },
} satisfies Meta<typeof ConnectionRequired>

export default meta

type Story = StoryObj<typeof meta>

export const Offline: Story = {}

export const Online: Story = { args: { online: true } }

export const EveryReason: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      {Object.entries(CONNECTION_REQUIRED_REASONS).map(([action, reason]) => (
        <ConnectionRequired key={action} online={false} reason={reason}>
          {({ disabled, describedBy }) => (
            <Button disabled={disabled} aria-describedby={describedBy}>
              {action}
            </Button>
          )}
        </ConnectionRequired>
      ))}
    </div>
  ),
}
