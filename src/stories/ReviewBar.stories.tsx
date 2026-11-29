import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ReviewBar } from '#/components/review/review-bar'
import { Button } from '#/components/ui/button'

/**
 * The reading room's one bar: where the review is, whether the checks passed,
 * whole record or changes, and the decision.
 */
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

/** Everything passed and the whole record is shown. */
export const ChecksPassed: Story = {}

/** One check needs the author; the line is a button that jumps to it. */
export const NeedsTheAuthor: Story = {
  args: {
    checks: { state: 'failed', count: 1, authorName: 'Mei' },
    onShowFinding: () => {},
  },
}

/** Showing only what changed, with drafts waiting to go with the decision. */
export const ChangesWithDrafts: Story = {
  args: { marks: true, draftCount: 2 },
}

/** A first submission has nothing earlier to compare with. */
export const FirstSubmission: Story = {
  args: { roundLabel: 'First submission', canCompare: false },
}
