import { evaluateSubmissionReadiness } from '#/lib/assist-guide'
import type { GuideAcceptKey } from '#/lib/assist-guide'

import { GuidePanel } from './guide-panel'

export interface SubmissionReadinessGuideProps {
  recordId: string
  hasUnsavedWork: boolean
  archivedAt: string | null
  lockedAt: string | null
  activeReview: boolean
  reviewerCount: number
  digest: string | null
  digestPending: boolean
  digestError: string | null
  onCheckSnapshot?: () => void
  onSubmitRevision?: () => void
  onOpenReviews?: () => void
}

export function SubmissionReadinessGuide({
  recordId,
  hasUnsavedWork,
  archivedAt,
  lockedAt,
  activeReview,
  reviewerCount,
  digest,
  digestPending,
  digestError,
  onCheckSnapshot,
  onSubmitRevision,
  onOpenReviews,
}: SubmissionReadinessGuideProps) {
  const workflow = evaluateSubmissionReadiness({
    recordId,
    hasUnsavedWork,
    archivedAt,
    lockedAt,
    activeReview,
    reviewerCount,
    digest,
    digestPending,
    digestError,
    submissionId: null,
    decision: null,
  })

  function handleAccept(key: GuideAcceptKey) {
    if (key === 'previewSubmissionDigest') {
      onCheckSnapshot?.()

      return
    }

    if (key === 'submitRecordRevision') {
      onSubmitRevision?.()

      return
    }

    onOpenReviews?.()
  }

  return <GuidePanel workflow={workflow} onAccept={handleAccept} />
}
