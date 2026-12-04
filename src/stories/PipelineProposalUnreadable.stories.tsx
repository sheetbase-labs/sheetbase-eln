import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { PipelineProposalUnreadable } from '#/components/notebook/pipeline-output-block-proposal'

const meta = {
  title: 'Notebook/Pipeline proposal unreadable',
  component: PipelineProposalUnreadable,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="w-[720px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PipelineProposalUnreadable>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}
