import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { TagPills } from '#/components/record/inspector-sections'

const meta = {
  title: 'Record/Inspector sections/Tag pills',
  component: TagPills,
  tags: ['autodocs'],
  args: { tags: ['stability', 'lentivector', '4 °C'] },
} satisfies Meta<typeof TagPills>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const WithAdd: Story = { args: { onAdd: () => {} } }

export const Empty: Story = { args: { tags: [] } }

export const EmptyWithAdd: Story = { args: { tags: [], onAdd: () => {} } }

export const Wrapping: Story = {
  args: {
    tags: [
      'stability',
      'lentivector',
      '4 °C',
      'long-term',
      'panel-a',
      'panel-b',
      'reviewed',
      '2026-Q3',
    ],
  },
}
