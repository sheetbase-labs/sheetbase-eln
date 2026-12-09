import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Textarea } from '#/components/ui/textarea'

const meta = {
  title: 'UI/Textarea',
  component: Textarea,
  parameters: { layout: 'padded' },
  args: { rows: 3, placeholder: 'What is this for?' },
} satisfies Meta<typeof Textarea>

export default meta

type Story = StoryObj<typeof meta>

export const Empty: Story = {}

export const Filled: Story = {
  args: { defaultValue: 'Compare three buffers for stability at 4 weeks.' },
}

export const Invalid: Story = { args: { 'aria-invalid': true } }

export const Disabled: Story = { args: { disabled: true } }
