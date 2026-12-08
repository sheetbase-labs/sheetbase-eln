import { t } from '#/copy'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { Icon } from '#/components/icons'
import { Button } from '#/components/ui/button'
import {
  commentsQueryKeys,
  fetchCommentsForRevision,
  groupCommentsIntoThreads,
  threadState,
} from '#/lib/comments-data'
import { formatDate } from '#/lib/notebook-data'
import {
  fetchReviewDecisions,
  reviewWorkspaceQueryKeys,
} from '#/lib/review-workspace'
import { reviewsDataClient } from '#/lib/reviews'
import type { ReviewSubmissionWire } from '#/lib/reviews'
import { useUserNames } from '#/lib/user-names'

export function ReturnedReviewBanner({
  submission,
  currentUserId,
  currentUserName,
}: {
  submission: ReviewSubmissionWire
  currentUserId: string
  currentUserName: string
}) {
  const decisions = useQuery({
    queryKey: reviewWorkspaceQueryKeys.decisions(submission.id),
    queryFn: () => fetchReviewDecisions(reviewsDataClient, submission.id),
  })

  const comments = useQuery({
    queryKey: commentsQueryKeys.forRevision(submission.revision_id),
    queryFn: () =>
      fetchCommentsForRevision(reviewsDataClient, submission.revision_id),
  })

  const rejected = submission.state === 'rejected'

  const latestReturn =
    [...(decisions.data ?? [])]
      .reverse()
      .find(
        (decision) =>
          decision.decision === (rejected ? 'reject' : 'request_changes'),
      ) ?? null

  const returnedBy = latestReturn?.actor_user_id ?? null

  const names = useUserNames(returnedBy ? [returnedBy] : [], {
    id: currentUserId,
    name: currentUserName,
  })

  const returnedByName = returnedBy
    ? (names.names[returnedBy] ?? t('notebook.returnedReviewBanner.aColleague'))
    : null

  const open = comments.data
    ? groupCommentsIntoThreads(comments.data).filter(
        (thread) => threadState(thread) === 'open',
      ).length
    : null

  return (
    <div
      role="status"
      aria-label={bannerTitle(rejected)}
      className="my-3 flex flex-wrap items-center gap-2 rounded-lg border border-warning-border bg-warning-wash px-3 py-2 text-xs text-warning-text"
    >
      <Icon name="arrowLeft" size={14} aria-hidden />
      <BannerText
        rejected={rejected}
        byName={returnedByName}
        decision={latestReturn}
        open={open}
      />
      <span className="flex-1" />
      {rejected ? null : (
        <Button
          size="sm"
          variant="secondary"
          nativeButton={false}
          render={
            <Link
              to="/review/$revisionId"
              params={{ revisionId: submission.revision_id }}
              search={{ tab: 'comments' }}
            />
          }
        >
          {t('notebook.returnedReviewBanner.readTheComments')}
        </Button>
      )}
    </div>
  )
}

function bannerTitle(rejected: boolean): string {
  return rejected
    ? t('notebook.returnedReviewBanner.rejected')
    : t('notebook.returnedReviewBanner.ariaLabel')
}

function BannerText({
  rejected,
  byName,
  decision,
  open,
}: {
  rejected: boolean
  byName: string | null
  decision: { created_at: string; note: string | null } | null
  open: number | null
}) {
  const reason = rejected ? decision?.note?.replace(/[.\s]+$/, '') : null

  return (
    <span>
      <span className="font-semibold">{bannerTitle(rejected)}</span>
      {byName
        ? ` ${t('notebook.returnedReviewBanner.byName', { name: byName })}`
        : ''}
      {decision ? ` · ${formatDate(decision.created_at)}` : ''}
      {!rejected && open
        ? ` · ${t('notebook.returnedReviewBanner.openComments', { count: open })}`
        : ''}
      {reason
        ? `. ${t('notebook.returnedReviewBanner.reason', { note: reason })}`
        : ''}
      .{' '}
      {rejected
        ? t('notebook.returnedReviewBanner.changeAndSubmit')
        : t('notebook.returnedReviewBanner.makeChanges')}
    </span>
  )
}
