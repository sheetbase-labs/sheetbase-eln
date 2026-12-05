import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { AssistantTrigger } from '#/components/assist/ask-ai-button'
import { withPageAi } from './assist-fixtures'

const meta = {
  title: 'Assistant/Ask AI button',
  component: AssistantTrigger,
  tags: ['autodocs'],
  decorators: [withPageAi('live')],
} satisfies Meta<typeof AssistantTrigger>

export default meta

type Story = StoryObj<typeof meta>

export const ShellTrigger: Story = {}

export const SilentWhenOff: Story = {
  decorators: [withPageAi('off')],
  render: () => (
    <div className="flex items-center gap-2 text-label text-fg-muted">
      <AssistantTrigger />
      (nothing renders while AI is off)
    </div>
  ),
}
