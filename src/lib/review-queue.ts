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

export interface ReviewQueueFact {
  submittedBy: string
  submittedAt: string

  round: number

  failedChecks: number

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

export function failedChecksOf(run: CheckRunWire | undefined): number {
  if (!run || run.overall_status === 'pass') return 0

  return run.blocking_failure_count + run.warning_failure_count
}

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

      identifier?: string | null
    }): Promise<WorkItem | null> => {
      const items = await queryClient
        .fetchQuery({
          queryKey: workItemsQueryKeys.list(),
          queryFn: () => fetchWorkItems(reviewsDataClient),
          staleTime: 0,
        })
        .catch((): WorkItem[] => [])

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

      // Home lists the same reviews, and may be the page this was decided on.
      for (const key of ['work-items', 'home-reviews', 'home-counts']) {
        void queryClient.invalidateQueries({ queryKey: [key] })
      }

      return next
    },
    [navigate, queryClient],
  )
}
