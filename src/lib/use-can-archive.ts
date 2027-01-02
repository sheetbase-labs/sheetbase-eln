import { useQuery } from '@tanstack/react-query'

import { notebookDataClient, notebookQueryKeys } from '#/lib/notebook-data'
import {
  fetchNotebookReviewContext,
  notebookReviewActivity,
} from '#/lib/notebook-experience'
import { statusIsIn } from '#/lib/workflow-words'

/**
 * Whether a record can be archived: not once it is signed, and not while it
 * waits for a reviewer. Its status alone can't tell the second: in a lab with
 * its own workflow, submitting can leave the status as it was. So this asks
 * for the open review too.
 */
export function useCanArchive({
  recordId,
  kind,
  status,
  closed,
}: {
  recordId: string
  kind: string
  status: string
  /** Signed or already archived, so there is no review to ask about. */
  closed: boolean
}): boolean {
  const review = useQuery({
    queryKey: notebookQueryKeys.review(recordId),
    queryFn: () => fetchNotebookReviewContext(notebookDataClient, recordId),
    enabled: !closed,
  })

  const inReview =
    statusIsIn(kind, status, 'in_review', ['in_review']) ||
    notebookReviewActivity(review.data) === 'submitted'

  return !closed && !inReview
}
