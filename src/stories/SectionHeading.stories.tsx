import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Button } from '#/components/ui/button'
import { SectionHeading } from '#/components/ui/section-heading'

const meta = {
  title: 'UI/Section heading',
  component: SectionHeading,
  args: { children: 'Milestones' },
} satisfies Meta<typeof SectionHeading>

export default meta

type Story = StoryObj<typeof meta>

export const Section: Story = {}

export const Group: Story = {
  args: { level: 'group', children: 'Key results' },
}

export const Small: Story = { args: { level: 'small', children: 'Details' } }

export const WithCountAndAction: Story = {
  args: {
    count: 9,
    description: 'Dates and gates for the transfer.',
    action: <Button size="sm">Add milestone</Button>,
  },
}
