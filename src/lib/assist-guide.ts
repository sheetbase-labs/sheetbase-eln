import { t } from '#/copy'
import type { AssistExplanation, SheetWriteBackFailure } from './assist-explain'
import {
  ASSISTANCE_NOTE,
  explainBlockValidation,
  explainSheetWriteBack,
} from './assist-explain'
import { acceptTextDraft } from './assist-drafts'
import type { BlockValidationError } from './blocks'
import { promoteToChartSpec } from './comparative-view'
import { previewSubmissionDigest, submitRecordRevision } from './notebook-data'
import { submissionReadinessChecks } from './notebook-submission'
import type { SubmissionReadinessInput } from './notebook-submission'
import { approveReview, requestChangesOnReview } from './review-workspace'

export const GUIDE_ASSISTANCE_BADGE = t(
  'notebook.assistGuide.guidedWorkflowAssistanceGuidance',
)

export type GuideStepState = 'done' | 'current' | 'blocked'

export const GUIDED_ACCEPTS = {
  promoteToChartSpec,
  acceptTextDraft,
  previewSubmissionDigest,
  submitRecordRevision,
  approveReview,
  requestChangesOnReview,
} as const

export type GuideAcceptKey = keyof typeof GUIDED_ACCEPTS

export type GuideActionTarget =
  | { kind: 'navigate'; href: string; hint: string }
  | { kind: 'accept'; acceptKey: GuideAcceptKey; hint: string }

export interface GuideAction {
  label: string
  target: GuideActionTarget
}

export interface GuideObjectContext {
  kind: 'dataset' | 'record' | 'notebook' | 'review'
  id: string
  deepLink: string
}

export interface GuideStep {
  id: string
  title: string
  detail: string
  objects: GuideObjectContext[]
  state: GuideStepState

  blockedReason: string | null

  explanation: AssistExplanation | null

  nextActions: GuideAction[]
}

export interface GuidedWorkflow {
  workflowId: 'analysis-to-figure' | 'submission-readiness'
  title: string
  description: string
  steps: GuideStep[]
  currentStepId: string | null
  complete: boolean
  marking: {
    badge: typeof GUIDE_ASSISTANCE_BADGE
    note: typeof ASSISTANCE_NOTE
  }
}

interface GuideStepDef<TState> {
  id: string
  title: string
  detail: string
  objects: (state: TState) => GuideObjectContext[]
  isDone: (state: TState) => boolean

  waitingDetail: (state: TState) => string | null
  explanation: (state: TState) => AssistExplanation | null
  nextActions: (state: TState) => GuideAction[]
}

const MARKING = { badge: GUIDE_ASSISTANCE_BADGE, note: ASSISTANCE_NOTE }

function evaluate<TState>(
  workflowId: GuidedWorkflow['workflowId'],
  title: string,
  description: string,
  defs: Array<GuideStepDef<TState>>,
  state: TState,
): GuidedWorkflow {
  const done = defs.map((def) => def.isDone(state))

  const steps: GuideStep[] = defs.map((def, index) => {
    if (done[index]) {
      return {
        id: def.id,
        title: def.title,
        detail: def.detail,
        objects: def.objects(state),
        state: 'done' as const,
        blockedReason: null,
        explanation: null,
        nextActions: [],
      }
    }

    const missing = defs.slice(0, index).filter((_, prior) => !done[prior])

    if (missing.length > 0) {
      const first = missing[0]
      const firstObjects = defs[defs.indexOf(first)].objects(state)

      return {
        id: def.id,
        title: def.title,
        detail: def.detail,
        objects: def.objects(state),
        state: 'blocked' as const,
        blockedReason: t(
          missing.length === 1
            ? 'notebook.assistGuide.waitingOnOne'
            : 'notebook.assistGuide.waitingOnSeveral',
          { missing: missing.map((m) => `'${m.title}'`).join(', ') },
        ),
        explanation: null,
        nextActions: firstObjects[0]
          ? [
              {
                label: t('notebook.assistGuide.goToStep', {
                  step: first.title,
                }),
                target: {
                  kind: 'navigate',
                  href: firstObjects[0].deepLink,
                  hint: t('notebook.assistGuide.stepUnlocks', {
                    step: def.title,
                    prerequisite: first.title,
                  }),
                },
              },
            ]
          : [],
      }
    }

    return {
      id: def.id,
      title: def.title,
      detail: def.detail,
      objects: def.objects(state),
      state: 'current' as const,
      blockedReason: def.waitingDetail(state),
      explanation: def.explanation(state),
      nextActions: def.nextActions(state),
    }
  })

  const current = steps.find((step) => step.state === 'current') ?? null

  return {
    workflowId,
    title,
    description,
    steps,
    currentStepId: current?.id ?? null,
    complete: steps.every((step) => step.state === 'done'),
    marking: MARKING,
  }
}

export interface AnalysisToFigureState {
  datasetId: string
  columnCount: number
  rowCount: number
  compareConfigValid: boolean
  chartSpecReady: boolean
  embeddedBlockId: string | null

  recordId?: string

  blockErrors?: Array<{
    code: BlockValidationError
    field?: string
    message: string
  }>
  blockType?: string
}

function datasetLink(state: AnalysisToFigureState): string {
  return `/datasets/${state.datasetId}`
}

const ANALYSIS_DEFS: Array<GuideStepDef<AnalysisToFigureState>> = [
  {
    id: 'dataset-ready',
    title: t('notebook.assistGuide.title'),
    detail: t('notebook.assistGuide.detail'),
    objects: (s) => [
      { kind: 'dataset', id: s.datasetId, deepLink: datasetLink(s) },
    ],
    isDone: (s) => s.columnCount > 0 && s.rowCount > 0,
    waitingDetail: (s) =>
      s.columnCount <= 0
        ? t('notebook.assistGuide.theDatasetExposesNo')
        : t('notebook.assistGuide.theDatasetExposesNo2'),
    explanation: () => null,
    nextActions: (s) => [
      {
        label: t('notebook.assistGuide.openDatasetLabel'),
        target: {
          kind: 'navigate',
          href: datasetLink(s),
          hint: t('notebook.assistGuide.opensTheCanonicalDatasetHint'),
        },
      },
    ],
  },
  {
    id: 'compare-configured',
    title: t('notebook.assistGuide.compareConfiguredTitle'),
    detail: t('notebook.assistGuide.detail2'),
    objects: (s) => [
      { kind: 'dataset', id: s.datasetId, deepLink: datasetLink(s) },
    ],
    isDone: (s) => s.compareConfigValid,
    waitingDetail: () => t('notebook.assistGuide.noValidComparativeView'),
    explanation: () => null,
    nextActions: (s) => [
      {
        label: t('notebook.assistGuide.openCompareViewLabel'),
        target: {
          kind: 'navigate',
          href: datasetLink(s),
          hint: t('notebook.assistGuide.opensTheCanonicalCompareHint'),
        },
      },
    ],
  },
  {
    id: 'chart-proposed',
    title: t('notebook.assistGuide.chartProposedTitle'),
    detail: t('notebook.assistGuide.detail3'),
    objects: (s) => [
      { kind: 'dataset', id: s.datasetId, deepLink: datasetLink(s) },
    ],
    isDone: (s) => s.chartSpecReady,
    waitingDetail: () => t('notebook.assistGuide.noChartSpecYet'),
    explanation: () => null,
    nextActions: (s) => [
      {
        label: t('notebook.assistGuide.proposeChartFromCompareLabel'),
        target: {
          kind: 'accept',
          acceptKey: 'promoteToChartSpec',
          hint: t('notebook.assistGuide.runsTheOrdinaryPromotetochartspecHint'),
        },
      },
      {
        label: t('notebook.assistGuide.openChartConfiguratorLabel'),
        target: {
          kind: 'navigate',
          href: datasetLink(s),
          hint: t('notebook.assistGuide.opensTheCanonicalChartHint'),
        },
      },
    ],
  },
  {
    id: 'figure-embedded',
    title: t('notebook.assistGuide.figureEmbeddedTitle'),
    detail: t('notebook.assistGuide.detail4'),
    objects: (s) =>
      s.recordId
        ? [
            {
              kind: 'notebook',
              id: s.recordId,
              deepLink: `/records/${s.recordId}`,
            },
          ]
        : [{ kind: 'dataset', id: s.datasetId, deepLink: datasetLink(s) }],
    isDone: (s) => s.embeddedBlockId !== null,
    waitingDetail: () => t('notebook.assistGuide.theFigureIsProposed'),
    explanation: (s) =>
      s.blockErrors && s.blockErrors.length > 0
        ? explainBlockValidation({
            blockType: s.blockType ?? 'chart',
            errors: s.blockErrors,
          })
        : null,
    nextActions: (s) => [
      {
        label: t('notebook.assistGuide.embedFigureInNotebookLabel'),
        target: {
          kind: 'accept',
          acceptKey: 'acceptTextDraft',
          hint: t('notebook.assistGuide.runsTheOrdinaryAccepttextdraftHint'),
        },
      },
      ...(s.recordId
        ? [
            {
              label: t('notebook.assistGuide.openNotebookLabel'),
              target: {
                kind: 'navigate',
                href: `/records/${s.recordId}`,
                hint: t('notebook.assistGuide.opensTheCanonicalNotebookHint'),
              } satisfies GuideActionTarget,
            },
          ]
        : []),
    ],
  },
]

export function evaluateAnalysisToFigure(
  state: AnalysisToFigureState,
): GuidedWorkflow {
  return evaluate(
    'analysis-to-figure',
    t('notebook.assistGuide.analysisToFigure'),
    t('notebook.assistGuide.datasetCompareChartPropose'),
    ANALYSIS_DEFS,
    state,
  )
}

export interface SubmissionReadinessState extends SubmissionReadinessInput {
  recordId: string
  submissionId: string | null
  revisionId?: string
  decision: string | null

  sheetFailures?: SheetWriteBackFailure[]
}

function readinessDetails(
  state: SubmissionReadinessState,
): Map<string, { state: string; detail: string }> {
  const checks = submissionReadinessChecks({
    hasUnsavedWork: state.hasUnsavedWork,
    archivedAt: state.archivedAt,
    lockedAt: state.lockedAt,
    activeReview: state.activeReview,
    reviewerCount: state.reviewerCount,
    digest: state.digest,
    digestPending: state.digestPending,
    digestError: state.digestError,
  })

  return new Map(
    checks.map((check) => [
      check.id,
      { state: check.state, detail: check.detail },
    ]),
  )
}

function tracked(detail: string | null | undefined): string | null {
  if (!detail) return null

  return t('notebook.assistGuide.detailGuidanceReChecks', { detail })
}

function recordLink(state: SubmissionReadinessState): string {
  return `/records/${state.recordId}`
}

function reviewLink(state: SubmissionReadinessState): string {
  return state.revisionId ? `/review/${state.revisionId}` : recordLink(state)
}

const SUBMISSION_DEFS: Array<GuideStepDef<SubmissionReadinessState>> = [
  {
    id: 'drafts-saved',
    title: t('notebook.assistGuide.draftsSavedTitle'),
    detail: t('notebook.assistGuide.detail5'),
    objects: (s) => [
      { kind: 'notebook', id: s.recordId, deepLink: recordLink(s) },
    ],
    isDone: (s) => !s.hasUnsavedWork,
    waitingDetail: (s) =>
      tracked(readinessDetails(s).get('unsaved-drafts')?.detail),
    explanation: () => null,
    nextActions: (s) => [
      {
        label: t('notebook.assistGuide.openNotebookLabel'),
        target: {
          kind: 'navigate',
          href: recordLink(s),
          hint: t('notebook.assistGuide.opensTheCanonicalNotebookHint2'),
        },
      },
    ],
  },
  {
    id: 'snapshot-verified',
    title: t('notebook.assistGuide.snapshotVerifiedTitle'),
    detail: t('notebook.assistGuide.detail6'),
    objects: (s) => [
      { kind: 'notebook', id: s.recordId, deepLink: recordLink(s) },
    ],
    isDone: (s) => s.digest !== null,
    waitingDetail: (s) =>
      tracked(readinessDetails(s).get('snapshot-digest')?.detail),
    explanation: (s) =>
      s.sheetFailures && s.sheetFailures.length > 0
        ? explainSheetWriteBack({ errors: s.sheetFailures })
        : null,
    nextActions: (s) => [
      {
        label: t('notebook.assistGuide.runSnapshotCheckLabel'),
        target: {
          kind: 'accept',
          acceptKey: 'previewSubmissionDigest',
          hint: t(
            'notebook.assistGuide.runsTheOrdinaryPreviewsubmissiondigestHint',
          ),
        },
      },
      {
        label: t('notebook.assistGuide.openNotebookLabel'),
        target: {
          kind: 'navigate',
          href: recordLink(s),
          hint: t('notebook.assistGuide.opensTheCanonicalNotebookHint3'),
        },
      },
    ],
  },
  {
    id: 'reviewers-assigned',
    title: t('notebook.assistGuide.reviewersAssignedTitle'),
    detail: t('notebook.assistGuide.detail7'),
    objects: (s) => [
      { kind: 'notebook', id: s.recordId, deepLink: recordLink(s) },
    ],
    isDone: (s) => s.reviewerCount > 0,
    waitingDetail: (s) => tracked(readinessDetails(s).get('reviewers')?.detail),
    explanation: () => null,
    nextActions: (s) => [
      {
        label: t('notebook.assistGuide.openSubmitDialogLabel'),
        target: {
          kind: 'navigate',
          href: recordLink(s),
          hint: t('notebook.assistGuide.opensTheCanonicalSubmitHint'),
        },
      },
    ],
  },
  {
    id: 'submitted',
    title: t('notebook.assistGuide.submittedTitle'),
    detail: t('notebook.assistGuide.detail8'),
    objects: (s) => [
      { kind: 'notebook', id: s.recordId, deepLink: recordLink(s) },
    ],
    isDone: (s) => s.submissionId !== null,
    waitingDetail: (s) => {
      const notebookState = readinessDetails(s).get('notebook-state')

      if (notebookState?.state === 'fail') return tracked(notebookState.detail)

      return t('notebook.assistGuide.snapshotVerifiedAndReviewers')
    },
    explanation: () => null,
    nextActions: () => [
      {
        label: t('notebook.assistGuide.submitRevisionLabel'),
        target: {
          kind: 'accept',
          acceptKey: 'submitRecordRevision',
          hint: t(
            'notebook.assistGuide.runsTheOrdinarySubmitrecordrevisionHint',
          ),
        },
      },
    ],
  },
  {
    id: 'review-decided',
    title: t('notebook.assistGuide.reviewDecidedTitle'),
    detail: t('notebook.assistGuide.detail9'),
    objects: (s) =>
      s.submissionId
        ? [
            {
              kind: 'review',
              id: s.submissionId,
              deepLink: reviewLink(s),
            },
          ]
        : [{ kind: 'notebook', id: s.recordId, deepLink: recordLink(s) }],
    isDone: (s) => s.decision !== null,
    waitingDetail: () => t('notebook.assistGuide.submittedAndAwaitingReviewer'),
    explanation: () => null,
    nextActions: (s) => [
      {
        label: t('notebook.assistGuide.approveReviewLabel'),
        target: {
          kind: 'accept',
          acceptKey: 'approveReview',
          hint: t('notebook.assistGuide.runsTheOrdinaryApprovereviewHint'),
        },
      },
      {
        label: t('notebook.assistGuide.requestChangesLabel'),
        target: {
          kind: 'accept',
          acceptKey: 'requestChangesOnReview',
          hint: t(
            'notebook.assistGuide.runsTheOrdinaryRequestchangesonreviewHint',
          ),
        },
      },

      ...(s.revisionId
        ? [
            {
              label: t('notebook.assistGuide.openReviewWorkspaceLabel'),
              target: {
                kind: 'navigate',
                href: reviewLink(s),
                hint: t('notebook.assistGuide.opensTheCanonicalReviewHint'),
              } satisfies GuideActionTarget,
            },
          ]
        : []),
    ],
  },
]

export function evaluateSubmissionReadiness(
  state: SubmissionReadinessState,
): GuidedWorkflow {
  return evaluate(
    'submission-readiness',
    t('notebook.assistGuide.submissionReadiness'),
    t('notebook.assistGuide.note04ChecksEvidence'),
    SUBMISSION_DEFS,
    state,
  )
}
