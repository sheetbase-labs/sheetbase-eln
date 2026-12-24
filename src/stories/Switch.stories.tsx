import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Switch } from '#/components/ui/switch'

const meta = {
  title: 'UI/Switch',
  component: Switch,
  tags: ['autodocs'],
  args: { 'aria-label': 'Chemistry' },
} satisfies Meta<typeof Switch>

export default meta

type Story = StoryObj<typeof meta>

export const Off: Story = {}

export const On: Story = { args: { defaultChecked: true } }

export const Disabled: Story = {
  args: { defaultChecked: true, disabled: true },
}
