import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { AssistantTrigger } from '#/components/assist/ask-ai-button'
import { withPageAi } from './assist-fixtures'

/**
 * The one entry point to the assistant, in the top bar. It dispatches the
 * shared open event rather than owning assistant state. When AI is off for the
 * workspace it renders nothing.
 */
const meta = {
  title: 'Assistant/Ask AI button',
  component: AssistantTrigger,
  tags: ['autodocs'],
  decorators: [withPageAi('live')],
} satisfies Meta<typeof AssistantTrigger>

export default meta

type Story = StoryObj<typeof meta>

/** The shell-level trigger, next to search and help. */
export const ShellTrigger: Story = {}

/** AI is off: the trigger does not render. */
export const SilentWhenOff: Story = {
  decorators: [withPageAi('off')],
  render: () => (
    <div className="flex items-center gap-2 text-label text-fg-muted">
      <AssistantTrigger />
      (nothing renders while AI is off)
    </div>
  ),
}
