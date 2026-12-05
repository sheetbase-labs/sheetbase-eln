import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { PaneFailure } from '#/components/workspace/pane-error-boundary'

const meta = {
  title: 'Workspace/Pane failure',
  component: PaneFailure,
  args: { onRetry: () => {} },
} satisfies Meta<typeof PaneFailure>

export default meta

type Story = StoryObj<typeof meta>

export const Failed: Story = {}
