import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { RevisionDocumentReview } from '#/components/review/revision-document-review'
import {
  DOCUMENT_REVISION_ID,
  EARLIER_REVISION_ID,
  commentFixture,
  documentFixtures,
} from '#/lib/revision-document.test-fixtures'

const { before, after } = documentFixtures()

const comments = [
  commentFixture({
    id: 'comment-1',
    body: 'Please state the harvest time explicitly.',
    author_user_id: 'reviewer-1',
  }),
  commentFixture({
    id: 'comment-2',
    root_id: 'comment-1',
    parent_id: 'comment-1',
    body: 'Added to the harvest block.',
    author_user_id: 'user-1',
  }),
]

const meta = {
  title: 'Review/Revision document',
  component: RevisionDocumentReview,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="w-[860px] max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    after,
    before,
    revisionId: DOCUMENT_REVISION_ID,
    comparisonRevisionId: EARLIER_REVISION_ID,
  },
} satisfies Meta<typeof RevisionDocumentReview>

export default meta

type Story = StoryObj<typeof meta>

export const AgainstPreviousRevision: Story = {}

export const FirstSubmission: Story = {
  args: { before: null, comparisonRevisionId: null },
}

export const WithComments: Story = {
  args: { comments },
}

export const CommentingEnabled: Story = {
  args: {
    comments,
    onCommentTarget: () => {},
    onOpenComment: () => {},
    revisionLabels: new Map([
      [EARLIER_REVISION_ID, 'Revision 3'],
      [DOCUMENT_REVISION_ID, 'Revision 4'],
    ]),
  },
}

export const FocusedComment: Story = {
  args: { comments, focusCommentId: 'comment-1' },
}
