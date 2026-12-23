import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Stat, StatList } from '#/components/ui/stat-list'

const meta = {
  title: 'UI/StatList',
  component: StatList,
  args: {
    children: (
      <>
        <Stat label="Z′" value="0.72" tone="ok" mono />
        <Stat label="Signal to background" value="8.41" mono />
        <Stat label="Standards" value="8" />
        <Stat label="Read wells" value="96" detail="of 96" />
      </>
    ),
  },
} satisfies Meta<typeof StatList>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const TwoColumns: Story = { args: { columns: 2 } }
