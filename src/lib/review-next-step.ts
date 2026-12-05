import { t } from '#/copy'
import type { WorkItem } from './work-items/data'

export interface ReviewNextStepInput {
  state: string | null

  superseded: boolean

  locked: boolean
  isSubmitter: boolean
  isAssignedReviewer: boolean

  hasSigned: boolean

  reviewerNames: readonly string[]
  submitterName: string | null
}

export interface ReviewNextStep {
  headline: string

  detail: string
}

function names(list: readonly string[], fallback: string): string {
  if (list.length === 0) return fallback

  if (list.length === 1) return list[0]

  return t('projects.reviewNextStep.listAnd', {
    list: list.slice(0, -1).join(', '),
    last: list.at(-1) ?? '',
  })
}

export function reviewNextStep(input: ReviewNextStepInput): ReviewNextStep {
  const reviewers = names(
    input.reviewerNames,
    t('projects.reviewNextStep.theAssignedReviewers'),
  )

  const submitter =
    input.submitterName ?? t('projects.reviewNextStep.theAuthor')

  if (input.superseded) {
    return {
      headline: t('projects.reviewNextStep.replacedByANewerRevision'),
      detail: t('projects.reviewNextStep.thisRevisionStaysReadableAs'),
    }
  }

  if (input.locked && input.state === 'approved') {
    return {
      headline: t('projects.reviewNextStep.signedAndLocked'),
      detail: t('projects.reviewNextStep.theEvidenceIsFrozenTo'),
    }
  }

  switch (input.state) {
    case 'submitted':
      if (input.isAssignedReviewer) {
        return {
          headline: t('projects.reviewNextStep.waitingForYourDecision'),
          detail: t('projects.reviewNextStep.approveToGoOnTo'),
        }
      }

      if (input.isSubmitter) {
        return {
          headline: t('projects.reviewNextStep.waitingFor', { reviewers }),
          detail: t('projects.reviewNextStep.youWillGetAnInbox'),
        }
      }

      return {
        headline: t('projects.reviewNextStep.waitingFor', { reviewers }),
        detail: t('projects.reviewNextStep.theReviewersHaveBeenAsked'),
      }
    case 'returned':
      return input.isSubmitter
        ? {
            headline: t('projects.reviewNextStep.returnedForChanges'),
            detail: t('projects.reviewNextStep.openTheNotebookMakeThe'),
          }
        : {
            headline: t('projects.reviewNextStep.returnedForChanges'),
            detail: t('projects.reviewNextStep.submitterEditsAgain', {
              submitter,
              reviewers,
            }),
          }
    case 'rejected':
      return {
        headline: t('projects.reviewNextStep.rejected'),
        detail: t('projects.reviewNextStep.thisReviewIsClosedAnd'),
      }
    case 'withdrawn':
      return {
        headline: t('projects.reviewNextStep.withdrawn'),
        detail: t('projects.reviewNextStep.theAuthorTookThisBack'),
      }
    case 'approved':
      if (input.isAssignedReviewer && !input.hasSigned) {
        return {
          headline: t(
            'projects.reviewNextStep.approvedWaitingForYourSignature',
          ),
          detail: t('projects.reviewNextStep.signToLockTheRecord'),
        }
      }

      return {
        headline: t('projects.reviewNextStep.approvedWaitingForSignatures'),
        detail: t('projects.reviewNextStep.recordLocksWhenSigned', {
          reviewers,
        }),
      }
    default:
      return {
        headline: t('projects.reviewNextStep.notSubmittedForReview'),
        detail: t('projects.reviewNextStep.thisRevisionHasNoReview'),
      }
  }
}

const WAITING_REVIEW_KINDS: ReadonlySet<string> = new Set([
  'review_requested',
  'approval_unsigned',
  'witness_requested',
])

export function isWaitingOnReview(item: Pick<WorkItem, 'kind'>): boolean {
  return WAITING_REVIEW_KINDS.has(item.kind)
}

export function nextReviewItem(
  items: readonly WorkItem[],
  currentRevisionId: string,

  decisionsOnly = false,
): WorkItem | null {
  return (
    items.find(
      (item) =>
        isWaitingOnReview(item) &&
        (!decisionsOnly || item.kind === 'review_requested') &&
        item.state !== 'following' &&
        item.revisionId != null &&
        item.revisionId !== currentRevisionId,
    ) ?? null
  )
}
