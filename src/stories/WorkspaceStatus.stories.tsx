import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  WorkspaceStatus,
  statusHints,
} from '#/components/workspace/workspace-status'

const meta = {
  title: 'Workspace/Status bar',
  component: WorkspaceStatus,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
  args: {
    layoutName: 'Stability review',
    saved: true,
    hints: statusHints({
      hasTrail: false,
      linked: false,
      primary: true,
      paneCount: 1,
    }),
  },
} satisfies Meta<typeof WorkspaceStatus>

export default meta

type Story = StoryObj<typeof meta>

export const Saved: Story = {}

export const Unsaved: Story = { args: { saved: false } }

export const LinkedPanes: Story = {
  args: {
    link: { letter: 'a', driverLabel: 'EXP-2026-0042', followers: 1 },
    hints: statusHints({
      hasTrail: true,
      linked: true,
      primary: false,
      paneCount: 2,
    }),
  },
}
