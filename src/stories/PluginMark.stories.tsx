import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { PluginMark } from '#/components/settings/plugin-mark'

const meta = {
  title: 'Settings/Plugin mark',
  component: PluginMark,
  tags: ['autodocs'],
  args: { icon: 'flask' },
} satisfies Meta<typeof PluginMark>

export default meta

type Story = StoryObj<typeof meta>

export const InList: Story = {}

export const OnItsPage: Story = { args: { size: 'lg', icon: 'dna' } }

export const NoIcon: Story = { args: { icon: undefined } }
