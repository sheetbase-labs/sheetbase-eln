import { t } from '#/copy'
import type { RevisionOptionWire } from './review-workspace'

export type ReviewLifecycleStatus =
  | 'draft'
  | 'under-review'
  | 'changes-requested'
  | 'rejected'
  | 'approved'
  | 'signed-locked'
  | 'superseded'
  | 'withdrawn'

export interface ReviewLifecycle {
  status: ReviewLifecycleStatus

  explanation: string
}

export function deriveReviewLifecycle(input: {
  submissionState: string | null
  lockedAt: string | null

  lockedByRevisionId?: string | null

  viewedRevisionId?: string | null
  supersededByRevisionId: string | null
}): ReviewLifecycle {
  if (input.supersededByRevisionId) {
    return {
      status: 'superseded',
      explanation: t('projects.reviewLifecycle.aLaterAmendmentReplacedThis'),
    }
  }

  if (input.lockedAt) {
    const lockOwnedByViewedRevision =
      input.lockedByRevisionId == null ||
      input.viewedRevisionId == null ||
      input.lockedByRevisionId === input.viewedRevisionId

    if (lockOwnedByViewedRevision) {
      return {
        status: 'signed-locked',
        explanation: t('projects.reviewLifecycle.anApproveForRecordSignature'),
      }
    }

    return {
      status: 'signed-locked',
      explanation: t('projects.reviewLifecycle.thisRecordIsCurrentlyLocked'),
    }
  }

  switch (input.submissionState) {
    case 'submitted':
      return {
        status: 'under-review',
        explanation: t('projects.reviewLifecycle.submittedAndAwaitingAReview'),
      }
    case 'returned':
      return {
        status: 'changes-requested',
        explanation: t(
          'projects.reviewLifecycle.theReviewerRequestedChangesResubmit',
        ),
      }
    case 'rejected':
      return {
        status: 'rejected',
        explanation: t(
          'projects.reviewLifecycle.theReviewerRejectedThisSubmission',
        ),
      }
    case 'approved':
      return {
        status: 'approved',
        explanation: t(
          'projects.reviewLifecycle.approvedRequiredSignaturesCompleteBefore',
        ),
      }
    case 'withdrawn':
      return {
        status: 'withdrawn',
        explanation: t(
          'projects.reviewLifecycle.theSubmitterWithdrewThisReview',
        ),
      }
    default:
      return {
        status: 'draft',
        explanation: input.submissionState
          ? t('projects.reviewLifecycle.unrecognisedState', {
              state: input.submissionState,
            })
          : t('projects.reviewLifecycle.notYetSubmittedTheLive'),
      }
  }
}

export type SignatureApplicability = 'current' | 'superseded' | 'stale-view'

export interface SignatureValidity {
  applicability: SignatureApplicability

  explanation: string
}

export function deriveSignatureApplicability(input: {
  signatureDigest: string
  viewedRevisionDigest: string | null
  viewedRevisionSupersededBy: string | null
}): SignatureValidity {
  if (
    input.viewedRevisionDigest !== null &&
    input.signatureDigest !== input.viewedRevisionDigest
  ) {
    return {
      applicability: 'stale-view',
      explanation: t('projects.reviewLifecycle.thisSignaturePinsADifferent'),
    }
  }

  if (input.viewedRevisionSupersededBy) {
    return {
      applicability: 'superseded',
      explanation: t('projects.reviewLifecycle.thisSignatureRemainsAttachedTo'),
    }
  }

  return {
    applicability: 'current',
    explanation: t('projects.reviewLifecycle.thisSignatureAppliesToThe'),
  }
}

export interface RevisionChainEntry {
  id: string
  reason: string
  createdAt: string
  supersededByRevisionId: string | null
}

export function buildAmendmentChain(
  options: RevisionOptionWire[],
): RevisionChainEntry[] {
  if (options.length === 0) return []
  const byId = new Map(options.map((option) => [option.id, option]))

  const supersededIds = new Set<string>()

  for (const option of options) {
    if (option.superseded_by_revision_id !== null) {
      supersededIds.add(option.superseded_by_revision_id)
    }
  }

  const roots = options.filter((option) => !supersededIds.has(option.id))

  if (roots.length === 0) return []

  const chains: RevisionChainEntry[][] = []

  for (const root of roots.sort((a, b) =>
    a.created_at.localeCompare(b.created_at),
  )) {
    const chain: RevisionChainEntry[] = [
      {
        id: root.id,
        reason: root.reason,
        createdAt: root.created_at,
        supersededByRevisionId: root.superseded_by_revision_id,
      },
    ]

    let cursor: RevisionOptionWire | undefined = root

    for (;;) {
      if (cursor.superseded_by_revision_id === null) break
      const next = byId.get(cursor.superseded_by_revision_id)

      if (!next) break
      chain.push({
        id: next.id,
        reason: next.reason,
        createdAt: next.created_at,
        supersededByRevisionId: next.superseded_by_revision_id,
      })
      cursor = next
    }

    chains.push(chain)
  }

  const longest = chains.reduce((best, chain) =>
    chain.length > best.length ? chain : best,
  )

  return longest
}
