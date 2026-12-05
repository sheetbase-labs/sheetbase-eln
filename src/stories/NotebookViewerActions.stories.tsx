import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { NotebookViewerActions } from '#/components/notebook/notebook-viewer-actions'

const meta = {
  title: 'Notebook/Viewer actions',
  component: NotebookViewerActions,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="w-[640px] max-w-full rounded-md border border-border p-3">
        <Story />
      </div>
    ),
  ],
  args: {
    projectId: '0198d970-e266-4000-8000-0000000000b1',
    commentEnabled: true,
    selectedBlockId: null,
  },
} satisfies Meta<typeof NotebookViewerActions>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const BlockSelected: Story = {
  args: {
    selectedBlockId: '0198d970-e266-4000-8000-0000000020b1'.replace(
      '0b1',
      'b1',
    ),
  },
}

export const CommentsDisabled: Story = { args: { commentEnabled: false } }

export const NoProject: Story = { args: { projectId: null } }
