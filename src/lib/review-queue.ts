/**
 * The review queue: what the Inbox's "Waiting on your review" group says about
 * each review, and the step that opens the next one after a decision.
 *
 * Both read what the database already holds. The round is the position of a
 * submission among the record's submissions, the author is who submitted it,
 * and the checks line comes from the latest `review_check_results` row for the
 * revision. Nothing here writes.
 */
import { useCallback, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { toast } from '#/components/ui/sonner'
import type { DataClient } from '#/lib/data-client'
import { useUserNames } from '#/lib/user-names'
import { t } from '#/copy'

import { nextReviewItem } from './review-next-step'
import { reviewsDataClient } from './reviews'
import { itemLink } from './work-items/destination'
import { fetchWorkItems, workItemsQueryKeys } from './work-items/data'
import type { WorkItem } from './work-items/data'

/** What the queue row says about one review. */
export interface ReviewQueueFact {
  /** Who submitted it. */
  submittedBy: string
  submittedAt: string
  /** 1 for the first submission of the record, 2 for the one after changes. */
  round: number
  /** The failed checks the author still has to put right; 0 when they passed. */
  failedChecks: number
  /** Whether a check run exists for this revision at all. */
  checked: boolean
}

interface SubmissionWire {
  record_id: string
  revision_id: string
  submitted_by_user_id: string
  submitted_at: string
}

interface CheckRunWire {
  revision_id: string
  overall_status: 'pass' | 'warning' | 'fail'
  blocking_failure_count: number
  warning_failure_count: number
  run_at: string
}

/** The round a submission is, counting the record's submissions oldest first. */
export function roundOf(
  submissions: readonly Pick<SubmissionWire, 'revision_id' | 'submitted_at'>[],
  revisionId: string,
): number {
  const ordered = [...submissions].sort((a, b) =>
    a.submitted_at.localeCompare(b.submitted_at),
  )

  const index = ordered.findIndex((s) => s.revision_id === revisionId)

  return index < 0 ? 1 : index + 1
}

/** The failed checks a run leaves, blocking and warning alike. */
export function failedChecksOf(run: CheckRunWire | undefined): number {
  if (!run || run.overall_status === 'pass') return 0

  return run.blocking_failure_count + run.warning_failure_count
}

/** The facts for the listed reviews, keyed by revision. */
export async function fetchReviewQueueFacts(
  client: Pick<DataClient, 'list'>,
  reviews: readonly { recordId: string; revisionId: string }[],
): Promise<Map<string, ReviewQueueFact>> {
  const recordIds = [...new Set(reviews.map((r) => r.recordId))]
  const revisionIds = [...new Set(reviews.map((r) => r.revisionId))]

  if (revisionIds.length === 0) return new Map()

  const [submissions, runs] = await Promise.all([
    client.list<SubmissionWire>(
      'review_submissions',
      `?record_id=in.(${recordIds.join(',')})&select=record_id,revision_id,submitted_by_user_id,submitted_at&order=submitted_at.asc`,
    ),
    client.list<CheckRunWire>(
      'review_check_results',
      `?revision_id=in.(${revisionIds.join(',')})&select=revision_id,overall_status,blocking_failure_count,warning_failure_count,run_at&order=run_at.desc`,
    ),
  ])

  // Newest run first, so the first run seen for a revision is the latest.
  const latestRun = new Map<string, CheckRunWire>()

  for (const run of runs) {
    if (!latestRun.has(run.revision_id)) latestRun.set(run.revision_id, run)
  }

  const byRevision = new Map<string, SubmissionWire>()
  const byRecord = new Map<string, SubmissionWire[]>()

  for (const submission of submissions) {
    byRevision.set(submission.revision_id, submission)

    const ofRecord = byRecord.get(submission.record_id) ?? []

    ofRecord.push(submission)
    byRecord.set(submission.record_id, ofRecord)
  }

  const facts = new Map<string, ReviewQueueFact>()

  for (const review of reviews) {
    const own = byRevision.get(review.revisionId)

    if (!own) continue

    const ofRecord = byRecord.get(review.recordId) ?? []
    const run = latestRun.get(review.revisionId)

    facts.set(review.revisionId, {
      submittedBy: own.submitted_by_user_id,
      submittedAt: own.submitted_at,
      round: roundOf(ofRecord, review.revisionId),
      failedChecks: failedChecksOf(run),
      checked: run !== undefined,
    })
  }

  return facts
}

/** The queue facts for a set of review rows, and the names the row writes. */
export function useReviewQueueFacts(items: readonly WorkItem[]) {
  const reviews = useMemo(
    () =>
      items.flatMap((item) =>
        item.recordId && item.revisionId
          ? [{ recordId: item.recordId, revisionId: item.revisionId }]
          : [],
      ),
    [items],
  )

  const revisionKey = reviews.map((r) => r.revisionId).join(',')

  const query = useQuery({
    queryKey: ['review-queue', 'facts', revisionKey],
    queryFn: () => fetchReviewQueueFacts(reviewsDataClient, reviews),
    enabled: reviews.length > 0,
    staleTime: 30_000,
    retry: false,
  })

  const authorIds = useMemo(
    () => [...(query.data?.values() ?? [])].map((fact) => fact.submittedBy),
    [query.data],
  )

  const { userLabel } = useUserNames(authorIds)

  return { facts: query.data, userLabel }
}

export type ReviewDecision = 'approved' | 'returned' | 'rejected'

/**
 * Open the next review waiting on the reader once a decision is saved.
 *
 * Call the returned function after the decision has gone through (approve and
 * sign, request changes, reject). It reads the Inbox fresh, says what was
 * decided, and opens the next review still to decide; with none left it says
 * so and stays on the decided review, where the reader's comments are. A
 * record waiting for a signature never opens by itself. No decision can be
 * taken back, so the toast offers no Undo.
 */
export function useOpenNextReview() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  return useCallback(
    async ({
      revisionId,
      decision,
      identifier,
    }: {
      revisionId: string
      decision: ReviewDecision
      /** The decided record's ID, so the toast names it. */
      identifier?: string | null
    }): Promise<WorkItem | null> => {
      const items = await queryClient
        .fetchQuery({
          queryKey: workItemsQueryKeys.list(),
          queryFn: () => fetchWorkItems(reviewsDataClient),
          staleTime: 0,
        })
        .catch((): WorkItem[] => [])

      // Only another review to decide opens by itself. A record waiting for a
      // signature is not what was just done, so landing on it reads as if the
      // decision had been an approval: stay where the decision was taken.
      const next = nextReviewItem(items, revisionId, true)
      const decided = t(`projects.reviewQueue.decided.${decision}`)

      const said = identifier
        ? t('projects.reviewQueue.decidedNamed', { decided, name: identifier })
        : decided

      if (next) {
        toast(
          t('projects.reviewQueue.next', {
            said,
            name: next.identifier ?? next.title,
          }),
        )
        void navigate(itemLink(next))
      } else {
        toast(t('projects.reviewQueue.none', { said }))
      }

      void queryClient.invalidateQueries({ queryKey: ['work-items'] })

      return next
    },
    [navigate, queryClient],
  )
}
