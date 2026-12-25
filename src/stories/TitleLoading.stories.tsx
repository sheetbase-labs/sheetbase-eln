import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { PageHeader } from '#/components/ui/layout'
import { TitleLoading } from '#/components/ui/title-loading'

const meta = {
  title: 'UI/TitleLoading',
  component: TitleLoading,
  tags: ['autodocs'],
  args: { label: 'Loading sample…' },
} satisfies Meta<typeof TitleLoading>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const InAPageHeader: Story = {
  render: (args) => <PageHeader title={<TitleLoading {...args} />} />,
}
