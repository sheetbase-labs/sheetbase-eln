import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Pager } from '#/components/ui/pager'

const linkFor = (page: number) => ({
  to: '/projects/$projectId/experiments' as const,
  params: { projectId: 'LVV-stability' },
  search: { page },
})

const meta = {
  title: 'UI/Pager',
  component: Pager,
  parameters: { layout: 'padded' },
  args: {
    page: 1,
    pageCount: 4,
    start: 1,
    end: 25,
    total: 88,
    noun: 'experiments',
    linkFor,
  },
} satisfies Meta<typeof Pager>

export default meta

type Story = StoryObj<typeof meta>

export const FirstPage: Story = {}

export const MiddlePage: Story = {
  args: { page: 2, start: 26, end: 50 },
}

export const LastPage: Story = {
  args: { page: 4, start: 76, end: 88 },
}

export const SinglePage: Story = {
  args: { page: 1, pageCount: 1, start: 1, end: 12, total: 12 },
}
