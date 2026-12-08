import { useMemo } from 'react'
import { useParams, useSearch } from '@tanstack/react-router'
import { z } from 'zod'

import { t } from '#/copy'
import {
  embeddedWorkspaceSearchSchema,
  workspaceSearchSchema,
} from './-workspace-search'
import type { ApprovalStepDef, ApprovalStepStatus } from '#/components/audit'
import type { CommentTarget, CommentTargetKind } from '#/lib/comments-data'
import type { ReviewCheckResultWire } from '#/lib/review-checks'
import type {
  ReviewDecisionInput,
  ReviewDecisionKind,
  ReviewDecisionWire,
} from '#/lib/review-workspace'
import {
  approveReview,
  rejectReview,
  requestChangesOnReview,
  withdrawReview,
} from '#/lib/review-workspace'
import type { ReviewSubmissionWire } from '#/lib/reviews'
import { reviewsDataClient, workflowStepsFor } from '#/lib/reviews'
import { DataClientError } from '#/lib/data-client'
import type { SuggestedEdit } from '#/lib/sheet-comment-anchor'
import type { StatusVocabulary } from '#/components/scientific/status-badge'

export function useWorkspaceLocation() {
  const { revisionId, expId } = useParams({ strict: false })
  const rawSearch = useSearch({ strict: false })

  const search = useMemo(() => {
    if (!expId) return workspaceSearchSchema.parse(rawSearch)

    const { view, ...rest } = embeddedWorkspaceSearchSchema.parse(rawSearch)

    return { ...rest, tab: view }
  }, [expId, rawSearch])

  return { revisionId: revisionId ?? '', search, expId }
}

export type ReviewCommentTarget = {
  targetKind: CommentTargetKind
  target: CommentTarget

  suggest?: SuggestedEdit
}

export function commentTargetLabel(target: ReviewCommentTarget): string {
  return t(`projects.revisionPage.commentTargets.${target.targetKind}`)
}

const workspaceStatusVocabulary: StatusVocabulary = {
  submitted: {
    label: t('projects.revisionPage.status.underReview'),
    tone: 'info',
    icon: 'check',
  },
  withdrawn: {
    label: t('projects.revisionPage.status.withdrawn'),
    tone: 'neutral',
    icon: 'arrowLeft',
  },
  approved: {
    label: t('projects.revisionPage.status.approved'),
    tone: 'success',
    icon: 'check',
  },
  rejected: {
    label: t('projects.revisionPage.status.rejected'),
    tone: 'danger',
    icon: 'x',
  },
  returned: {
    label: t('projects.revisionPage.status.changesRequested'),
    tone: 'warning',
    icon: 'arrowLeft',
  },
}

export function statusLabel(state: string): string {
  return Object.hasOwn(workspaceStatusVocabulary, state)
    ? workspaceStatusVocabulary[state].label
    : state
}

export function canCommentOnRevision({
  canReview,
  canWithdraw,
  state,
}: {
  canReview: boolean
  canWithdraw: boolean
  state: string | null
}): boolean {
  return canReview || canWithdraw || state === 'returned'
}

export async function runDecision(
  kind: ReviewDecisionKind,
  input: ReviewDecisionInput,
) {
  switch (kind) {
    case 'request_changes':
      return requestChangesOnReview(reviewsDataClient, input)
    case 'reject':
      return rejectReview(reviewsDataClient, input)
    case 'approve':
      return approveReview(reviewsDataClient, input)
    case 'withdraw':
      return withdrawReview(reviewsDataClient, input)
  }
}

export type ReviewChecksGate = 'passed' | 'running' | 'failed' | 'unknown'

export function reviewChecksGate(
  results: ReviewCheckResultWire[] | null,
  integrityDigest: string | null,
): ReviewChecksGate {
  if (results === null || integrityDigest === null) return 'unknown'

  const latest = [...results]
    .filter((result) => result.revision_integrity_digest === integrityDigest)
    .sort((a, b) => Date.parse(b.run_at) - Date.parse(a.run_at))
    .at(0)

  if (!latest) return 'running'

  return latest.blocking_failure_count > 0 || latest.overall_status === 'fail'
    ? 'failed'
    : 'passed'
}

export function checksGateReason(gate: ReviewChecksGate): string | null {
  if (gate === 'running') return t('projects.revisionPage.checks.gateRunning')

  if (gate === 'failed') return t('projects.revisionPage.checks.gateFailed')

  return null
}

/**
 * Approving is signing, and a reviewer can only sign once their signature is
 * certified. Until it is, say so on the button instead of leaving it dead.
 */
export function certificationGateReason(input: {
  loaded: boolean
  certified: boolean
}): string | null {
  return input.loaded && !input.certified
    ? t('projects.revisionPage.checks.gateCertify')
    : null
}

export interface StepperState {
  [step: string]: ApprovalStepStatus
}

export function buildApprovalSteps(
  submission: ReviewSubmissionWire | null,
  { includeSigning = true }: { includeSigning?: boolean } = {},
): ApprovalStepDef[] {
  if (!submission) return []
  const workflowSteps = workflowStepsFor(submission.workflow_definition_key)

  const steps: ApprovalStepDef[] = [
    {
      id: 'submission',
      title: t('projects.revisionPage.steps.submitted'),
      role: t('projects.revisionPage.steps.author'),
    },
    ...workflowSteps.map((step) => ({
      id: step.key,
      title: step.label,
      role: step.required
        ? t('projects.revisionPage.steps.reviewer')
        : undefined,
    })),
    { id: 'approved', title: t('projects.revisionPage.steps.approved') },

    ...(includeSigning
      ? [
          {
            id: 'signed',
            title: t('projects.revisionPage.steps.signedLocked'),
          },
        ]
      : []),
  ]

  return steps
}

export function buildStepperState(
  submission: ReviewSubmissionWire | null,
  decisions: ReviewDecisionWire[],
  userLabel: (userId: string) => string,
  { signers = [] }: { signers?: string[] } = {},
): StepperState {
  if (!submission) return {}

  const state: StepperState = {
    submission: {
      state: 'completed',
      actor: { name: userLabel(submission.submitted_by_user_id) },
    },
  }

  const workflowSteps = workflowStepsFor(submission.workflow_definition_key)
  const activeStepKey = workflowSteps[0]?.key

  if (submission.state === 'submitted' && activeStepKey) {
    state[activeStepKey] = { state: 'active' }
  }

  const reviewDecision = decisions.find(
    (d) =>
      d.decision === 'approve' ||
      d.decision === 'reject' ||
      d.decision === 'request_changes',
  )

  if (reviewDecision && activeStepKey) {
    state[activeStepKey] = {
      state:
        reviewDecision.decision === 'approve'
          ? 'completed'
          : reviewDecision.decision === 'reject'
            ? 'rejected'
            : 'returned',
      actor: { name: userLabel(reviewDecision.actor_user_id) },
    }
  }

  if (submission.state === 'approved') {
    const approval = decisions.find((d) => d.decision === 'approve')
    state.approved = {
      state: 'completed',
      actor: approval ? { name: userLabel(approval.actor_user_id) } : undefined,
    }

    state.signed =
      signers.length > 0
        ? { state: 'completed', actor: { name: userLabel(signers[0]) } }
        : { state: 'active' }
  } else if (submission.state === 'rejected') {
    state.approved = { state: 'unavailable' }
    state.signed = { state: 'unavailable' }
  } else if (submission.state === 'withdrawn') {
    state[activeStepKey || 'approved'] = {
      state: 'unavailable',
    }
  }

  return state
}

const ERROR_MESSAGE = z.object({ message: z.string() })

export function renderError<Thrown>(err: Thrown): string {
  if (err instanceof DataClientError) {
    if (err.code === 'SB004') return t('projects.revisionPage.errors.SB004')

    if (err.code === 'SB005') return t('projects.revisionPage.errors.SB005')

    if (err.code === 'SB006') return t('projects.revisionPage.errors.SB006')

    if (err.code === 'SB001') return t('projects.revisionPage.errors.SB001')

    if (err.code === 'SB002') return t('projects.revisionPage.errors.SB002')

    if (err.code === 'SB007') return t('projects.revisionPage.errors.SB007')

    if (err.code === 'SB008') return t('projects.revisionPage.errors.SB008')

    if (err.code === 'SB009') return t('projects.revisionPage.errors.SB009')

    if (err.code === 'SB010') return t('projects.revisionPage.errors.SB010')

    if (err.code === '42501' || err.code === 'permission_denied')
      return t('projects.revisionPage.errors.permission')

    return err.message
  }

  const carried = ERROR_MESSAGE.safeParse(err)

  if (carried.success) return carried.data.message

  return t('projects.revisionPage.errors.failed')
}
