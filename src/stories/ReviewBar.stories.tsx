import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ReviewBar } from '#/components/review/review-bar'
import { Button } from '#/components/ui/button'

const meta = {
  title: 'Review/Review bar',
  component: ReviewBar,
  tags: ['autodocs'],
  args: {
    title: 'HEK293 WCB viability panel',
    identifier: 'EXP-0130',
    authorName: 'Mei Lin',
    roundLabel: 'Round 2',
    checks: { state: 'passed', count: 0, authorName: 'Mei' },
    marks: false,
    onMarksChange: () => {},
    canCompare: true,
    draftCount: 0,
    actions: (
      <>
        <Button variant="secondary">Request changes</Button>
        <Button>Approve and sign</Button>
      </>
    ),
  },
} satisfies Meta<typeof ReviewBar>

export default meta

type Story = StoryObj<typeof meta>

export const ChecksPassed: Story = {}

export const NeedsTheAuthor: Story = {
  args: {
    checks: { state: 'failed', count: 1, authorName: 'Mei' },
    onShowFinding: () => {},
  },
}

export const ChangesWithDrafts: Story = {
  args: { marks: true, draftCount: 2 },
}

export const FirstSubmission: Story = {
  args: { roundLabel: 'First submission', canCompare: false },
}
