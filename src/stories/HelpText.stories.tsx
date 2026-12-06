import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { HelpText } from '#/components/ui/help-text'

const meta = {
  title: 'UI/Help text',
  component: HelpText,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <p className="w-96 text-label text-fg-muted">
        <Story />
      </p>
    ),
  ],
} satisfies Meta<typeof HelpText>

export default meta

type Story = StoryObj<typeof meta>

export const Short: Story = {
  args: { children: 'Pick a dataset to read from.' },
}

export const WithDetailOnHover: Story = {
  args: {
    children:
      'Say what it should do in plain English. The assistant drafts the inputs, steps and output for you to check before anything is saved.',
  },
}
