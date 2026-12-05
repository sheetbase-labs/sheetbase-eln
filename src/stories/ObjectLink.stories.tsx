import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { ObjectLink } from '#/components/ui/object-link'

const meta = {
  title: 'UI/ObjectLink',
  component: ObjectLink,
  tags: ['autodocs'],
  args: { kind: 'experiment', identifier: 'EXP-0142' },
} satisfies Meta<typeof ObjectLink>

export default meta

type Story = StoryObj<typeof meta>

export const Experiment: Story = {}

export const Dataset: Story = {
  args: { kind: 'dataset', identifier: 'DS-0311' },
}

export const WithTitle: Story = {
  args: { kind: 'project', identifier: 'PRJ-0007', mono: false },
  render: (args) => (
    <ObjectLink {...args}>Lentivector stability study</ObjectLink>
  ),
}

export const NoTarget: Story = {
  args: { kind: 'experiment', identifier: '', id: null },
  render: (args) => <ObjectLink {...args}>Not recorded</ObjectLink>,
}
