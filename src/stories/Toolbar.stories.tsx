import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Button } from '#/components/ui/button'
import { Toolbar, ToolbarDivider, ToolbarSpacer } from '#/components/ui/toolbar'

const meta = {
  title: 'UI/Toolbar',
  component: Toolbar,
  args: {
    children: (
      <>
        <Button size="sm">All operations</Button>
        <Button size="sm">Anyone</Button>
        <ToolbarSpacer />
        <ToolbarDivider />
        <Button size="sm" variant="primary">
          Export CSV
        </Button>
      </>
    ),
  },
} satisfies Meta<typeof Toolbar>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}
