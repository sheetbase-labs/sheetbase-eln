import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import { useNavigate, useRouteContext } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { t } from '#/copy'
import { safeBuildRoomId } from '#/components/collaboration/collaboration-room-id'
import { useCollaborationEnabled } from '#/lib/collaboration/collaboration-enabled'
import {
  commentsQueryKeys,
  fetchCommentsForRevision,
  groupCommentsIntoThreads,
  threadState,
} from '#/lib/comments-data'
import {
  returnWithDraftComments,
  useReviewCommentDrafts,
} from '#/lib/review-comment-drafts'
import { diffRevisionEnvelopes } from '#/lib/revision-diff'
import type { CanonicalRevisionEnvelope } from '#/lib/revision-diff'
import { buildPreSignReview } from '#/lib/pre-sign-review'
import type { PreSignInput } from '#/components/review/pre-sign-summary'
import {
  calculationLabelResolver,
  checkFindings,
  latestCheckResult,
} from '#/lib/review-check-findings'
import {
  fetchReviewCheckResults,
  reviewCheckQueryKeys,
  runDefaultRevisionChecks,
} from '#/lib/review-checks'
import {
  fetchProjectsForReviews,
  fetchRecordsForReviews,
  reviewQueryKeys,
  reviewsDataClient,
} from '#/lib/reviews'
import {
  deriveReviewActionPermission,
  fetchReviewDecisions,
  fetchReviewSubmissionByRevision,
  fetchRevisionOptionsForRecord,
  fetchRevisionRow,
  reviewWorkspaceQueryKeys,
  toCanonicalEnvelope,
} from '#/lib/review-workspace'
import type {
  ReviewDecisionInput,
  ReviewDecisionKind,
  ReviewDecisionWire,
  RevisionOptionWire,
} from '#/lib/review-workspace'
import type { ReviewSubmissionWire } from '#/lib/reviews'
import type { RevisionWire } from '#/lib/notebook-data'
import {
  fetchRecordTimeline,
  sign002QueryKeys,
  sign002DataClient,
} from '#/lib/sign-002'
import {
  availableSignatureMeanings,
  fetchSignatureEligibility,
  fetchSignaturesForSubmission,
  signatureChecksPassed,
  signatureQueryKeys,
} from '#/lib/signatures'
import type { SignatureWire } from '#/lib/signatures'
import {
  fetchWorkspaceCertifications,
  isCurrentStatement,
  signatureCertificationDataClient,
  signatureCertificationQueryKeys,
} from '#/lib/signature-certification'
import { deriveReviewLifecycle } from '#/lib/review-lifecycle'
import { useUserNames } from '#/lib/user-names'
import { useSignaturePolicy } from '#/lib/use-signature-policy'
import { useRegulatedLab } from '#/lib/regulated-lab'
import { reviewNextStep } from '#/lib/review-next-step'
import { useOpenNextReview } from '#/lib/review-queue'
import { useReportFrozen } from '#/components/workspace/workspace-navigation'
import { useApproveAndSign } from './-use-approve-and-sign'
import { DataClientError } from '#/lib/data-client'
import {
  canCommentOnRevision,
  reviewChecksGate,
  runDecision,
  useWorkspaceLocation,
} from './-revision-page-helpers'
import type {
  ReviewChecksGate,
  ReviewCommentTarget,
} from './-revision-page-helpers'
import type { ReviewChecksState } from '#/components/review/review-bar'
import type { WorkspaceSearch } from './-workspace-search'

const NO_REVISION_OPTIONS: RevisionOptionWire[] = []
const NO_DECISIONS: ReviewDecisionWire[] = []

export function useReviewWorkspaceData(
  revisionId: string,
  comparisonRevisionId: string | null,
) {
  const revisionQuery = useQuery({
    queryKey: reviewWorkspaceQueryKeys.revision(revisionId),
    queryFn: () => fetchRevisionRow(reviewsDataClient, revisionId),
  })

  const submissionQuery = useQuery({
    queryKey: reviewWorkspaceQueryKeys.submissionForRevision(revisionId),
    queryFn: () =>
      fetchReviewSubmissionByRevision(reviewsDataClient, revisionId),
  })

  const recordId = revisionQuery.data?.record_id ?? null

  const revisionOptionsQuery = useQuery({
    queryKey: reviewWorkspaceQueryKeys.revisionOptions(recordId ?? ''),
    queryFn: () => fetchRevisionOptionsForRecord(reviewsDataClient, recordId!),
    enabled: recordId !== null,
  })

  const submissionId = submissionQuery.data?.id ?? null

  const decisionsQuery = useQuery({
    queryKey: reviewWorkspaceQueryKeys.decisions(submissionId ?? ''),
    queryFn: () => fetchReviewDecisions(reviewsDataClient, submissionId!),
    enabled: submissionId !== null,
  })

  const signaturesQuery = useQuery({
    queryKey: signatureQueryKeys.forSubmission(submissionId ?? ''),
    queryFn: () =>
      fetchSignaturesForSubmission(reviewsDataClient, submissionId!),
    enabled: submissionId !== null,
  })

  const checksQuery = useQuery({
    queryKey: reviewCheckQueryKeys.resultsForRevision(revisionId),
    queryFn: () => fetchReviewCheckResults(reviewsDataClient, revisionId),
  })

  const commentsQuery = useQuery({
    queryKey: commentsQueryKeys.forRevision(revisionId),
    queryFn: () => fetchCommentsForRevision(reviewsDataClient, revisionId),
  })

  const recordIds = useMemo(() => (recordId ? [recordId] : []), [recordId])

  const recordsQuery = useQuery({
    queryKey: reviewQueryKeys.recordsForReviews(recordIds),
    queryFn: () => fetchRecordsForReviews(reviewsDataClient, recordIds),
    enabled: recordIds.length > 0,
  })

  const projectsQuery = useQuery({
    queryKey: reviewQueryKeys.projectsForReviews(),
    queryFn: () => fetchProjectsForReviews(reviewsDataClient),
  })

  const timelineQuery = useQuery({
    queryKey: sign002QueryKeys.timeline(recordId ?? ''),
    queryFn: () => fetchRecordTimeline(sign002DataClient, recordId!),
    enabled: recordId !== null,
  })

  const revision = revisionQuery.data ?? null
  const submission = submissionQuery.data ?? null

  const record = useMemo(
    () => (recordsQuery.data ?? []).find((r) => r.id === recordId) ?? null,
    [recordsQuery.data, recordId],
  )

  const project = useMemo(() => {
    const map = projectsQuery.data ?? new Map()

    return record?.project_id ? map.get(record.project_id) : undefined
  }, [projectsQuery.data, record])

  const revisionOptions = revisionOptionsQuery.data ?? NO_REVISION_OPTIONS

  const defaultComparisonId = useMemo(() => {
    if (!revision) return null

    const prior = revisionOptions
      .filter(
        (option) =>
          option.id !== revision.id &&
          Date.parse(option.created_at) < Date.parse(revision.created_at),
      )
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))

    return prior[0]?.id ?? null
  }, [revisionOptions, revision])

  const effectiveComparisonId = comparisonRevisionId ?? defaultComparisonId

  const comparisonRevisionQuery = useQuery({
    queryKey: reviewWorkspaceQueryKeys.revision(effectiveComparisonId ?? ''),
    queryFn: () => fetchRevisionRow(reviewsDataClient, effectiveComparisonId!),
    enabled: effectiveComparisonId !== null,
  })

  const decisions = decisionsQuery.data ?? NO_DECISIONS
  const signatures = signaturesQuery.data ?? []

  return {
    revisionQuery,
    submissionQuery,
    recordId,
    revisionOptionsQuery,
    decisionsQuery,
    signaturesQuery,
    checksQuery,
    commentsQuery,
    recordsQuery,
    projectsQuery,
    timelineQuery,
    revision,
    submission,
    record,
    project,
    revisionOptions,
    effectiveComparisonId,
    comparisonRevisionQuery,
    decisions,
    signatures,
  }
}

export function useReviewComments({
  commentsQuery,
  decisions,
  currentUserId,
  currentUserName,
}: {
  commentsQuery: ReturnType<typeof useReviewWorkspaceData>['commentsQuery']
  decisions: ReviewDecisionWire[]
  currentUserId: string
  currentUserName: string
}) {
  const openCommentCount = useMemo(
    () =>
      groupCommentsIntoThreads(commentsQuery.data ?? []).filter(
        (thread) => threadState(thread) === 'open',
      ).length,
    [commentsQuery.data],
  )

  const latestReturn = useMemo(
    () =>
      [...decisions]
        .reverse()
        .find((decision) => decision.decision === 'request_changes') ?? null,
    [decisions],
  )

  const returnedByUserId = latestReturn?.actor_user_id ?? null

  const returnedByNames = useUserNames(
    returnedByUserId ? [returnedByUserId] : [],
    { id: currentUserId, name: currentUserName },
  )

  const returnedByName = returnedByUserId
    ? (returnedByNames.names[returnedByUserId] ??
      t('projects.revisionPage.aColleague'))
    : null

  return { openCommentCount, latestReturn, returnedByName }
}

function checksStateOf(gate: ReviewChecksGate): ReviewChecksState {
  if (gate === 'passed') return 'passed'

  if (gate === 'running') return 'running'

  if (gate === 'failed') return 'failed'

  return 'unknown'
}

export function useReviewChecks({
  checksQuery,
  submission,
  revision,
  integrityDigest,
  revisionId,
  sheetEvidence,
}: {
  checksQuery: ReturnType<typeof useReviewWorkspaceData>['checksQuery']
  submission: ReviewSubmissionWire | null
  revision: RevisionWire | null
  integrityDigest: string | null
  revisionId: string
  sheetEvidence: CanonicalRevisionEnvelope['sheetEvidence'] | undefined
}) {
  const queryClient = useQueryClient()
  const autoRanChecks = useRef<string | null>(null)

  const needsChecks =
    Boolean(submission) &&
    ['submitted', 'approved'].includes(submission?.state ?? '') &&
    revision?.superseded_by_revision_id === null &&
    integrityDigest !== null &&
    checksQuery.isSuccess &&
    !checksQuery.data.some(
      (result) => result.revision_integrity_digest === integrityDigest,
    )

  useEffect(() => {
    if (!needsChecks || autoRanChecks.current === revisionId) return
    autoRanChecks.current = revisionId
    void runDefaultRevisionChecks(reviewsDataClient, revisionId)
      .catch(() => undefined)
      .then(() =>
        queryClient.invalidateQueries({
          queryKey: reviewCheckQueryKeys.resultsForRevision(revisionId),
        }),
      )
  }, [needsChecks, revisionId, queryClient])

  const checksGate = reviewChecksGate(
    checksQuery.isSuccess ? checksQuery.data : null,
    integrityDigest,
  )

  const calculationLabel = useMemo(
    () => calculationLabelResolver(sheetEvidence),
    [sheetEvidence],
  )

  const latestResult = latestCheckResult(
    checksQuery.isSuccess ? checksQuery.data : null,
    integrityDigest,
  )

  const findings = useMemo(
    () => checkFindings(latestResult, calculationLabel),
    [latestResult, calculationLabel],
  )

  const checksState = checksStateOf(checksGate)

  return {
    checksGate,
    calculationLabel,
    findings,
    checksState,
    shownFindings: checksState === 'failed' ? findings : [],
  }
}

export function useReviewEnvelopes({
  comparisonRevisionQuery,
  revision,
}: {
  comparisonRevisionQuery: ReturnType<
    typeof useReviewWorkspaceData
  >['comparisonRevisionQuery']
  revision: RevisionWire | null
}) {
  const beforeEnvelope = useMemo(() => {
    if (!comparisonRevisionQuery.data) return null

    return toCanonicalEnvelope(comparisonRevisionQuery.data)
  }, [comparisonRevisionQuery.data])

  const afterEnvelope = useMemo(() => {
    if (!revision) return null

    return toCanonicalEnvelope(revision)
  }, [revision])

  const preSign = useMemo<PreSignInput | null>(() => {
    if (!afterEnvelope) return null

    const diff = beforeEnvelope
      ? diffRevisionEnvelopes(beforeEnvelope, afterEnvelope)
      : null

    return { review: buildPreSignReview(afterEnvelope, diff), diff }
  }, [afterEnvelope, beforeEnvelope])

  return { beforeEnvelope, afterEnvelope, preSign }
}

export function useSigningMeanings({
  submission,
  revision,
  signatures,
  integrityDigest,
  currentUserId,
}: {
  submission: ReviewSubmissionWire | null
  revision: RevisionWire | null
  signatures: SignatureWire[]
  integrityDigest: string | null
  currentUserId: string
}) {
  const eligibility = useQuery({
    queryKey: signatureQueryKeys.eligibility(
      submission?.id ?? '',
      currentUserId,
    ),
    queryFn: () =>
      fetchSignatureEligibility(reviewsDataClient, submission!, currentUserId),
    enabled: submission !== null,
  })

  const certifications = useQuery({
    queryKey: signatureCertificationQueryKeys.workspace(
      submission?.workspace_id ?? '',
    ),
    queryFn: () =>
      fetchWorkspaceCertifications(
        signatureCertificationDataClient,
        submission!.workspace_id,
      ),
    enabled: submission !== null,
  })

  const certificationCurrent = isCurrentStatement(
    (certifications.data ?? []).find((row) => row.userId === currentUserId),
  )

  const checksQuery = useQuery({
    queryKey: reviewCheckQueryKeys.resultsForRevision(
      submission?.revision_id ?? '',
    ),
    queryFn: () =>
      fetchReviewCheckResults(reviewsDataClient, submission!.revision_id),
    enabled: submission !== null,
  })

  const checksPassed = checksQuery.isSuccess
    ? signatureChecksPassed(checksQuery.data, integrityDigest)
    : true

  const { policy } = useSignaturePolicy(submission?.workspace_id)

  const regulatedLab = useRegulatedLab(submission?.workspace_id)

  const meanings = availableSignatureMeanings({
    policy,
    authorMaySign: regulatedLab.loaded && !regulatedLab.regulated,
    submission,
    currentUserId,
    integrityDigest,
    supersededByRevisionId: revision?.superseded_by_revision_id ?? null,
    eligibility: eligibility.data,
    certificationCurrent,
    checksPassed,
    signatures,
  })

  return {
    authorMaySign: regulatedLab.loaded && !regulatedLab.regulated,
    eligibility,
    certifications,
    certificationCurrent,
    checksQuery,
    checksPassed,
    policy,
    meanings,
  }
}

export function useReviewSigning({
  submission,
  revision,
  signatures,
  integrityDigest,
  currentUserId,
  permission,
  isLocked,
  search,
}: {
  submission: ReviewSubmissionWire | null
  revision: RevisionWire | null
  signatures: SignatureWire[]
  integrityDigest: string | null
  currentUserId: string
  permission: ReturnType<typeof deriveReviewActionPermission> | null
  isLocked: boolean
  search: WorkspaceSearch
}) {
  const [signingOpen, setSigningOpen] = useState(false)

  const signing = useSigningMeanings({
    submission,
    revision,
    signatures,
    integrityDigest,
    currentUserId,
  })

  const openSigning = useCallback(() => setSigningOpen(true), [])

  const approveAndSign = useApproveAndSign({
    canReview: permission?.canReview === true,
    state: submission?.state,
    meanings: signing.meanings,
    policy: signing.policy,
    submissionId: submission?.id,
    revisionId: revision?.id,
    digest: integrityDigest,
    onSigningOpenChange: setSigningOpen,
    approve: async (input) => {
      await runDecision('approve', input)
    },
  })

  const approvedAwaitingSignature =
    submission?.state === 'approved' && !isLocked && signing.meanings.length > 0

  const signRequested =
    Boolean(search.signatureMeaning) &&
    submission?.state === 'submitted' &&
    !isLocked &&
    signing.meanings.length > 0

  return {
    signing,
    signingOpen,
    setSigningOpen,
    openSigning,
    approveAndSign,
    approvedAwaitingSignature,
    signRequested,
  }
}

function useReviewNextStep({
  submission,
  revision,
  isLocked,
  currentUserId,
  currentUserName,
  signatures,
}: {
  submission: ReviewSubmissionWire | null
  revision: RevisionWire | null
  isLocked: boolean
  currentUserId: string
  currentUserName: string
  signatures: SignatureWire[]
}) {
  const nextStepNames = useUserNames(
    [
      ...(submission?.assigned_reviewer_user_ids ?? []).filter(
        (id) => id !== currentUserId,
      ),
      ...(submission ? [submission.submitted_by_user_id] : []),
    ],
    { id: currentUserId, name: currentUserName },
  )

  const nextStep = reviewNextStep({
    state: submission?.state ?? null,
    superseded: Boolean(revision?.superseded_by_revision_id),
    locked: isLocked,
    isSubmitter: submission?.submitted_by_user_id === currentUserId,
    isAssignedReviewer:
      submission?.assigned_reviewer_user_ids.includes(currentUserId) ?? false,
    hasSigned: signatures.some((sig) => sig.signer_user_id === currentUserId),
    reviewerNames: (submission?.assigned_reviewer_user_ids ?? [])
      .filter((id) => id !== currentUserId)
      .map(
        (id) =>
          nextStepNames.names[id] ?? t('projects.revisionPage.aColleague'),
      ),
    submitterName: submission
      ? (nextStepNames.names[submission.submitted_by_user_id] ?? null)
      : null,
  })

  return { nextStep, nextStepNames }
}

function useReviewChrome({
  submission,
  revision,
  record,
  revisionOptions,
  revisionId,
  permission,
}: {
  submission: ReviewSubmissionWire | null
  revision: RevisionWire | null
  record: {
    locked_at?: string | null
    locked_by_revision_id?: string | null
  } | null
  revisionOptions: RevisionOptionWire[]
  revisionId: string
  permission: ReturnType<typeof deriveReviewActionPermission> | null
}) {
  const headerLifecycle = deriveReviewLifecycle({
    submissionState: submission?.state ?? null,
    lockedAt: record?.locked_at ?? null,
    lockedByRevisionId: record?.locked_by_revision_id ?? null,
    viewedRevisionId: revision?.id ?? null,
    supersededByRevisionId: revision?.superseded_by_revision_id ?? null,
  })

  const round = revision
    ? revisionOptions.filter(
        (option) =>
          Date.parse(option.created_at) <= Date.parse(revision.created_at),
      ).length
    : 0

  const comparableOptions = revisionOptions.filter(
    (option) => option.id !== revisionId,
  )

  const canComment = canCommentOnRevision({
    canReview: permission?.canReview === true,
    canWithdraw: permission?.canWithdraw === true,
    state: submission?.state ?? '',
  })

  return { headerLifecycle, round, comparableOptions, canComment }
}

export function useReviewDerived({
  data,
  revisionId,
  currentUserId,
  currentUserName,
  search,
}: {
  data: ReturnType<typeof useReviewWorkspaceData>
  revisionId: string
  currentUserId: string
  currentUserName: string
  search: WorkspaceSearch
}) {
  const {
    submission,
    revision,
    record,
    revisionOptions,
    decisions,
    signatures,
  } = data

  const isLocked = Boolean(record?.locked_at)

  useReportFrozen(
    isLocked || submission?.state === 'approved' ? 'approved' : false,
  )

  const permission = useMemo(() => {
    if (!submission || !revision) return null

    return deriveReviewActionPermission({
      state: submission.state,
      supersededByRevisionId: revision.superseded_by_revision_id,
      assignedReviewerUserIds: submission.assigned_reviewer_user_ids,
      submittedByUserId: submission.submitted_by_user_id,
      currentUserId,
    })
  }, [submission, revision, currentUserId])

  const commentDrafts = useReviewCommentDrafts({
    revisionId,
    userId: currentUserId,
    enabled:
      permission?.canReview === true && submission?.state === 'submitted',
  })

  const comments = useReviewComments({
    commentsQuery: data.commentsQuery,
    decisions,
    currentUserId,
    currentUserName,
  })

  const integrityDigest = revision?.integrity_digest ?? null

  const envelopes = useReviewEnvelopes({
    comparisonRevisionQuery: data.comparisonRevisionQuery,
    revision,
  })

  const checks = useReviewChecks({
    checksQuery: data.checksQuery,
    submission,
    revision,
    integrityDigest,
    revisionId,
    sheetEvidence: envelopes.afterEnvelope?.sheetEvidence,
  })

  const { nextStep, nextStepNames } = useReviewNextStep({
    submission,
    revision,
    isLocked,
    currentUserId,
    currentUserName,
    signatures,
  })

  const { headerLifecycle, round, comparableOptions, canComment } =
    useReviewChrome({
      submission,
      revision,
      record,
      revisionOptions,
      revisionId,
      permission,
    })

  const authorName = submission
    ? (nextStepNames.names[submission.submitted_by_user_id] ?? null)
    : null

  const signing = useReviewSigning({
    submission,
    revision,
    signatures,
    integrityDigest,
    currentUserId,
    permission,
    isLocked,
    search,
  })

  return {
    isLocked,
    permission,
    commentDrafts,
    ...comments,
    integrityDigest,
    ...checks,
    ...envelopes,
    nextStep,
    headerLifecycle,
    authorName,
    round,
    comparableOptions,
    canComment,
    ...signing,
  }
}

export function useReviewActions({
  revisionId,
  search,
  queryClient,
  submission,
  revision,
  record,
  commentDrafts,
  openNextReview,
  commentsPanelRef,
  setCommentSelection,
  setRequestChangesAsk,
  permission,
}: {
  revisionId: string
  search: WorkspaceSearch
  queryClient: ReturnType<typeof useQueryClient>
  submission: ReviewSubmissionWire | null
  revision: RevisionWire | null
  record: { identifier?: string } | null
  commentDrafts: ReturnType<typeof useReviewCommentDrafts>
  openNextReview: ReturnType<typeof useOpenNextReview>
  commentsPanelRef: RefObject<HTMLDivElement | null>
  setCommentSelection: (
    value: { revisionId: string; anchor: ReviewCommentTarget } | null,
  ) => void
  setRequestChangesAsk: Dispatch<SetStateAction<number>>
  permission: ReturnType<typeof deriveReviewActionPermission> | null
}) {
  const navigate = useNavigate()

  function handleStayOnPage(patch: Partial<WorkspaceSearch>) {
    void navigate({
      to: '/review/$revisionId',
      params: { revisionId },
      search: { ...search, ...patch, tab: undefined },
      replace: true,
    })
  }

  function navigateComparison(id: string | null) {
    handleStayOnPage({ comparisonRevisionId: id ?? undefined })
  }

  function startComment(requested: ReviewCommentTarget) {
    const canSuggest =
      permission?.canReview === true && submission?.state === 'submitted'

    const anchor =
      requested.suggest && !canSuggest
        ? { targetKind: requested.targetKind, target: requested.target }
        : requested

    setCommentSelection({ revisionId, anchor })
    requestAnimationFrame(() => {
      commentsPanelRef.current
        ?.querySelector<HTMLTextAreaElement>('textarea')
        ?.focus()
    })
  }

  async function afterDecision(
    kind: ReviewDecisionKind,
    input: ReviewDecisionInput,
  ) {
    if (!submission || !revision) return

    if (kind === 'request_changes' && commentDrafts.count > 0) {
      await returnWithDraftComments(reviewsDataClient, {
        revisionId: revision.id,
        drafts: commentDrafts.drafts,
        decision: input,
      })
      commentDrafts.clear()
      await queryClient.invalidateQueries({
        queryKey: commentsQueryKeys.forRevision(revisionId),
      })
    } else {
      await runDecision(kind, input)
    }

    await queryClient.invalidateQueries({
      queryKey: reviewWorkspaceQueryKeys.decisions(submission.id),
    })
    await queryClient.invalidateQueries({
      queryKey: reviewWorkspaceQueryKeys.submissionForRevision(revision.id),
    })

    if (kind === 'request_changes' || kind === 'reject') {
      void openNextReview({
        revisionId,
        decision: kind === 'reject' ? 'rejected' : 'returned',
        identifier: record?.identifier ?? null,
      })
    }
  }

  return {
    handleStayOnPage,
    navigateComparison,
    startComment,
    afterDecision,
    setRequestChangesAsk,
  }
}

function anchorFor(
  selection: { revisionId: string; anchor: ReviewCommentTarget } | null,
  revisionId: string,
): ReviewCommentTarget | null {
  return selection?.revisionId === revisionId ? selection.anchor : null
}

function roomIdFor(
  enabled: boolean,
  workspaceId: string | undefined,
  recordId: string | null,
): string | null {
  return enabled ? safeBuildRoomId(workspaceId, 'record', recordId) : null
}

function isPermissionDenied(
  revisionError: Error | null,
  submissionError: Error | null,
): boolean {
  return (
    (revisionError instanceof DataClientError &&
      (revisionError.code === 'permission_denied' ||
        revisionError.code === 'unauthenticated')) ||
    (submissionError instanceof DataClientError &&
      submissionError.code === 'permission_denied')
  )
}

export function useReviewWorkspaceState() {
  const auth = useRouteContext({ from: '__root__', select: (c) => c.auth })
  const queryClient = useQueryClient()
  const { revisionId, search } = useWorkspaceLocation()

  const currentUserId = auth?.user.id ?? ''
  const currentUserName = auth?.user.name ?? ''
  const commentsPanelRef = useRef<HTMLDivElement>(null)

  const [commentSelection, setCommentSelection] = useState<{
    revisionId: string
    anchor: ReviewCommentTarget
  } | null>(null)

  const commentAnchor = anchorFor(commentSelection, revisionId)

  const [marks, setMarks] = useState(true)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [requestChangesAsk, setRequestChangesAsk] = useState(0)

  const data = useReviewWorkspaceData(
    revisionId,
    search.comparisonRevisionId ?? null,
  )

  const collaborationEnabled = useCollaborationEnabled()

  const collaborationRoomId = roomIdFor(
    collaborationEnabled,
    auth?.workspace?.id,
    data.recordId,
  )

  const derived = useReviewDerived({
    data,
    revisionId,
    currentUserId,
    currentUserName,
    search,
  })

  const openNextReview = useOpenNextReview()

  const actions = useReviewActions({
    revisionId,
    search,
    queryClient,
    submission: data.submission,
    revision: data.revision,
    record: data.record,
    commentDrafts: derived.commentDrafts,
    openNextReview,
    commentsPanelRef,
    setCommentSelection,
    setRequestChangesAsk,
    permission: derived.permission,
  })

  const permissionDenied = isPermissionDenied(
    data.revisionQuery.error,
    data.submissionQuery.error,
  )

  const loading =
    data.revisionQuery.isLoading ||
    data.submissionQuery.isLoading ||
    (data.recordId !== null && data.recordsQuery.isLoading)

  const hasMargin =
    (data.commentsQuery.data?.length ?? 0) > 0 ||
    derived.commentDrafts.count > 0 ||
    commentAnchor !== null

  return {
    ...data,
    ...derived,
    ...actions,
    revisionId,
    search,
    currentUserId,
    currentUserName,
    commentsPanelRef,
    commentSelection,
    setCommentSelection,
    commentAnchor,
    marks,
    setMarks,
    detailsOpen,
    setDetailsOpen,
    historyOpen,
    setHistoryOpen,
    requestChangesAsk,
    setRequestChangesAsk,
    collaborationRoomId,
    openNextReview,
    queryClient,
    permissionDenied,
    loading,
    hasMargin,
  }
}
