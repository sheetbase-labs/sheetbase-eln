import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { LoadMore } from '#/components/ui/load-more'

const meta = {
  title: 'UI/Load more',
  component: LoadMore,
  parameters: { layout: 'padded' },
  args: {
    label: 'Comparison changes',
    hasMore: true,
    onLoadMore: () => {},
  },
} satisfies Meta<typeof LoadMore>

export default meta

type Story = StoryObj<typeof meta>

export const Ready: Story = {}

export const Loading: Story = { args: { loading: true } }

export const Failed: Story = {
  args: { error: 'Could not read the rest of the comparison.' },
}
