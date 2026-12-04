import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ReviewNextStepPanel } from '#/components/review/review-next-step'

const meta = {
  title: 'Review/Next step panel',
  component: ReviewNextStepPanel,
  tags: ['autodocs'],
  args: {
    step: {
      headline: 'Waiting for your review',
      detail:
        'Priya Shah submitted this notebook on 20 Oct. Sign to approve it.',
    },
  },
  decorators: [
    (Story) => (
      <div className="w-[720px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ReviewNextStepPanel>

export default meta

type Story = StoryObj<typeof meta>

export const WithAction: Story = {
  args: { action: { label: 'Sign now', onClick: () => {} } },
}

export const StatementOnly: Story = {}
