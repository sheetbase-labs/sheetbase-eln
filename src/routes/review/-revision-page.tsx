/**
 * REV-007 — Review & Approvals workspace route.
 *
 * `/review/$revisionId` combines the REV-003 version diff, REV-004 anchored
 * comments, REV-005 reviewer check results and the REV-007 review-decision
 * transition RPCs into one cohesive workspace for a submitted revision. The
 * left/main region is a tabbed view (Diff · Comments · Checks · History); the
 * right inspector shows revision identity, integrity digest, the approval
 * stepper, assigned reviewers and the request-changes / reject / approve /
 * withdraw actions with their explicit consequences.
 *
 * Guards are mirrored from the SECURITY DEFINER transition RPCs: the UI never
 * offers an action against a superseded, withdrawn or already-completed
 * review, or to a viewer who lacks the permission the RPC enforces. The RPC
 * remains the authority — every action also passes the digest the actor
 * viewed so a stale-action race surfaces as a recoverable error.
 */
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import {
  Link,
  useNavigate,
  useParams,
  useRouteContext,
  useSearch,
} from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { rich, t } from '#/copy'

import { CollaborationRoom } from '#/components/collaboration/collaboration-room'
import { safeBuildRoomId } from '#/components/collaboration/collaboration-room-id'
import { PresenceStack } from '#/components/collaboration/presence-avatars'
import { useCollaborationEnabled } from '#/lib/collaboration/collaboration-enabled'
import { RecordHistoryTimeline } from '#/components/audit'
import type { ApprovalStepDef, ApprovalStepStatus } from '#/components/audit'
import { CommentPanel } from '#/components/comments'
import {
  commentsQueryKeys,
  fetchCommentsForRecord,
  fetchCommentsForRevision,
  groupCommentsIntoThreads,
  threadState,
} from '#/lib/comments-data'
import type {
  CommentTarget,
  CommentTargetKind,
  CommentWire,
} from '#/lib/comments-data'
import {
  returnWithCommentsLabel,
  returnWithDraftComments,
  useReviewCommentDrafts,
} from '#/lib/review-comment-drafts'
import type {
  ReviewCommentDraft,
  ReviewCommentDrafts,
} from '#/lib/review-comment-drafts'
import { z } from 'zod'

import { diffRevisionEnvelopes } from '#/lib/revision-diff'
import type { CanonicalRevisionEnvelope } from '#/lib/revision-diff'
import { buildPreSignReview } from '#/lib/pre-sign-review'
import type { PreSignInput } from '#/components/review/pre-sign-summary'
import { RevisionDocumentReview } from '#/components/review'
import { SuggestEditComposer } from '#/components/review/suggest-edit-composer'
import { SuggestionBody } from '#/components/comments/suggestion-body'
import type { SuggestedEdit } from '#/lib/sheet-comment-anchor'
import { ReviewBar } from '#/components/review/review-bar'
import type { ReviewChecksState } from '#/components/review/review-bar'
import {
  calculationLabelResolver,
  checkFindings,
  latestCheckResult,
} from '#/lib/review-check-findings'
import { Sheet, SheetContent } from '#/components/ui/sheet'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import type { StatusVocabulary } from '#/components/scientific/status-badge'
import {
  ConfirmDialog,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
  ConfirmDialogTrigger,
} from '#/components/ui/confirm-dialog'
import { SignatureDialog } from '#/components/review/sign-dialogs'
import { PartSignoffReviewSection } from '#/components/notebook/part-signoff'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Skeleton } from '#/components/ui/skeleton'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import { personOption } from '#/components/record-picker/entity-options'
import { Textarea } from '#/components/inventory/list'
import { AmendNotebookDialog } from '#/components/notebook/amend-notebook-dialog'
import { DataClientError } from '#/lib/data-client'
import {
  fetchProjectsForReviews,
  fetchRecordsForReviews,
  reviewQueryKeys,
  reviewsDataClient,
  workflowStepsFor,
} from '#/lib/reviews'
import { formatDate, formatNotebookDateTime } from '#/lib/notebook-data'
import {
  fetchReviewCheckResults,
  reviewCheckQueryKeys,
  runDefaultRevisionChecks,
} from '#/lib/review-checks'
import type { ReviewCheckResultWire } from '#/lib/review-checks'
import {
  approveReview,
  blockedReasonLabel,
  DECISION_CONSEQUENCE,
  DECISION_NEXT_STATE,
  deriveReviewActionPermission,
  fetchReviewDecisions,
  fetchReviewSubmissionByRevision,
  fetchRevisionOptionsForRecord,
  fetchRevisionRow,
  reviewWorkspaceQueryKeys,
  rejectReview,
  requestChangesOnReview,
  toCanonicalEnvelope,
  withdrawReview,
} from '#/lib/review-workspace'
import type {
  ReviewBlockedReason,
  ReviewDecisionInput,
  ReviewDecisionKind,
  ReviewDecisionWire,
  RevisionOptionWire,
} from '#/lib/review-workspace'
import type { ReviewSubmissionWire } from '#/lib/reviews'
import type { RevisionWire } from '#/lib/notebook-data'
import {
  availableSignatureMeanings,
  signatureMeaningEnabled,
  fetchSignatureEligibility,
  fetchSignatureWitnessCandidates,
  fetchSignaturesForSubmission,
  signatureChecksPassed,
  signatureQueryKeys,
  SIGNATURE_MEANING_LABEL,
  signRevision,
  requestSignatureWitness,
  requestSignatureStepUp,
  expiredSigningSignInSearch,
  isExpiredSigningSession,
} from '#/lib/signatures'
import { Notice } from '#/components/ui/alert'
import { useReportFrozen } from '#/components/workspace/workspace-navigation'
import { useSignaturePolicy } from '#/lib/use-signature-policy'
import { useOpenNextReview } from '#/lib/review-queue'
import { useApproveAndSign } from './-use-approve-and-sign'
import {
  ReviewProgress,
  ReviewReviewers,
} from '#/components/review/review-inspector-parts'
import type { ReviewStep } from '#/components/review/review-inspector-parts'
import type {
  PostSubmissionSignatureMeaning,
  SignatureMeaning,
  SignatureWire,
} from '#/lib/signatures'
import {
  fetchWorkspaceCertifications,
  isCurrentStatement,
  signatureCertificationDataClient,
  signatureCertificationQueryKeys,
} from '#/lib/signature-certification'
import {
  fetchRecordTimeline,
  sign002DataClient,
  sign002QueryKeys,
} from '#/lib/sign-002'
import {
  buildAmendmentChain,
  deriveReviewLifecycle,
  deriveSignatureApplicability,
} from '#/lib/review-lifecycle'
import { Status } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import {
  DescriptionList,
  PageHeader,
  InspectorSection,
} from '#/components/ui/layout'
import { useUserNames } from '#/lib/user-names'
import {
  useRegisterShortcuts,
  useShortcutScope,
} from '#/components/shortcuts/shortcut-provider'
import { reviewShortcuts } from '#/lib/shortcut-scopes'
import { cn } from '#/lib/utils'
import { ObjectLink } from '#/components/ui/object-link'
import { returnToHere } from '#/lib/return-to'
import { reviewNextStep } from '#/lib/review-next-step'
import { ReviewNextStepPanel } from '#/components/review/review-next-step'

import { useRegulatedLab } from '#/lib/regulated-lab'
import {
  embeddedWorkspaceSearchSchema,
  workspaceSearchSchema,
} from './-workspace-search'
import type { WorkspaceSearch } from './-workspace-search'

/** What a saved revision's recorded reason means to a scientist. */
function revisionReasonLabel(reason: string): string {
  switch (reason) {
    case 'submit':
      return t('projects.revisionPage.inspector.reasons.submit')
    case 'sign':
      return t('projects.revisionPage.inspector.reasons.sign')
    case 'manual':
      return t('projects.revisionPage.inspector.reasons.manual')
    case 'validate':
      return t('projects.revisionPage.inspector.reasons.validate')
    case 'amend':
      return t('projects.revisionPage.inspector.reasons.amend')
    default:
      return reason
  }
}

/**
 * The route renders inside the app shell: one full-width column, with the
 * review bar on top and the document under it.
 */
function RouteShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {children}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Deep-linkable search state. `tab` keeps the active panel shareable; the
// comparison revision id lets a reviewer link to a specific before/after
// diff view.
// ---------------------------------------------------------------------------

/**
 * R5-NOTE-01: the review workspace's pending comment target. It started as a
 * frozen-Sheet selection (REV-004); the annotated document also anchors a
 * comment to a block, a change or the whole revision, so the workspace carries
 * the target kind and target the `create_comment` RPC validates.
 */
export type ReviewCommentTarget = {
  targetKind: CommentTargetKind
  target: CommentTarget
  /** Set when the reviewer is suggesting an edit to these words, not commenting. */
  suggest?: SuggestedEdit
}

/** Human name for the pending comment target, shared with the comments tab. */
// react-doctor-disable-next-line react-doctor/only-export-components -- commentTargetLabel names a review target and is imported by the comment surfaces beside this page.
export function commentTargetLabel(target: ReviewCommentTarget): string {
  return t(`projects.revisionPage.commentTargets.${target.targetKind}`)
}

/**
 * The workspace mounts in two places: the stand-alone `/review/$revisionId`
 * page (non-experiment records) and the experiment's Review tab. It reads the
 * revision and the deep-link search from whichever route it sits under.
 */
function useWorkspaceLocation() {
  const { revisionId, expId } = useParams({ strict: false })
  const rawSearch = useSearch({ strict: false })

  // The experiment page's own list search owns `tab`, so the panel travels as
  // `view` there; the workspace reads either as `tab`.
  const search = useMemo(() => {
    if (!expId) return workspaceSearchSchema.parse(rawSearch)

    const { view, ...rest } = embeddedWorkspaceSearchSchema.parse(rawSearch)

    return { ...rest, tab: view }
  }, [expId, rawSearch])

  return { revisionId: revisionId ?? '', search, expId }
}

// ---------------------------------------------------------------------------
// Workspace status vocabulary (mirrors the inbox).
// ---------------------------------------------------------------------------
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

const toneByLifecycle = {
  draft: 'draft',
  'under-review': 'review',
  'changes-requested': 'warn',
  approved: 'ok',
  'signed-locked': 'ok',
  superseded: 'draft',
  withdrawn: 'draft',
  rejected: 'bad',
} as const satisfies Record<string, Tone>

/** GOV-04 derived lifecycle vocabulary (never a second backend state). */
const lifecycleVocabulary: StatusVocabulary = {
  draft: {
    label: t('projects.revisionPage.status.draft'),
    tone: 'neutral',
    icon: 'download',
  },
  'under-review': {
    label: t('projects.revisionPage.status.underReview'),
    tone: 'info',
    icon: 'check',
  },
  'changes-requested': {
    label: t('projects.revisionPage.status.changesRequested'),
    tone: 'warning',
    icon: 'arrowLeft',
  },
  approved: {
    label: t('projects.revisionPage.status.approved'),
    tone: 'success',
    icon: 'check',
  },
  'signed-locked': {
    label: t('projects.revisionPage.status.signedLocked'),
    tone: 'violet',
    icon: 'lock',
  },
  superseded: {
    label: t('projects.revisionPage.status.superseded'),
    tone: 'neutral',
    icon: 'check',
  },
  withdrawn: {
    label: t('projects.revisionPage.status.withdrawn'),
    tone: 'neutral',
    icon: 'arrowLeft',
  },
  rejected: {
    label: t('projects.revisionPage.status.rejected'),
    tone: 'danger',
    icon: 'x',
  },
}

/** Each review step's state, by the step key its workflow names. */
interface StepperState {
  [step: string]: ApprovalStepStatus
}

/** A thrown value that carries a message of its own. */
const ERROR_MESSAGE = z.object({ message: z.string() })

/** Runtime-safe status label lookup (state values come from the DB/RPC). */
// react-doctor-disable-next-line react-doctor/only-export-components -- statusLabel reads the page’s status vocabulary and is used by the header, checks and stepper.
export function statusLabel(state: string): string {
  return Object.hasOwn(workspaceStatusVocabulary, state)
    ? workspaceStatusVocabulary[state].label
    : state
}

/**
 * REV-01.3: who may comment on the revision from the review workspace. An
 * active reviewer or the submitter of the current round can comment; once the
 * submission is returned the author (and any workspace member) resolves or
 * replies to the returned threads, matching the comment RPCs' workspace
 * membership boundary.
 */
// react-doctor-disable-next-line react-doctor/only-export-components -- canCommentOnRevision states the page’s comment permission and is used by every comment surface.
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

// ---------------------------------------------------------------------------
// Route component.
// ---------------------------------------------------------------------------

export function ReviewWorkspaceRoute() {
  return <ReviewWorkspace />
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- the review workspace is one screen: document, diff, checks, comments and inspector share one revision selection.
// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- the route resolves the revision, its submission and the reader’s permission before it can draw anything; the branches are those states.
function ReviewWorkspace() {
  // Both routes require a session; the root context carries it.
  const auth = useRouteContext({ from: '__root__', select: (c) => c.auth })

  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { revisionId, search } = useWorkspaceLocation()

  const currentUserId = auth?.user.id ?? ''
  const currentUserName = auth?.user.name ?? ''
  const commentsPanelRef = useRef<HTMLDivElement>(null)

  const [commentSelection, setCommentSelection] = useState<{
    revisionId: string
    anchor: ReviewCommentTarget
  } | null>(null)

  const commentAnchor =
    commentSelection?.revisionId === revisionId ? commentSelection.anchor : null

  // The reader's own view of the page: marks on or off, and the two panels the
  // menu opens. None of them is a tab.
  const [marks, setMarks] = useState(true)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)

  // A failed check can send the review back with its reason filled in; the
  // bar's Request changes dialog opens when this count goes up.
  const [requestChangesAsk, setRequestChangesAsk] = useState(0)

  // SHELL-03.3 — the Review scope. The diff registers N/P itself (it owns the
  // change selection); this route adds R to start a reply on the first open
  // thread in the comments panel. The inspector registers Approve and sign
  // only when its current approval or signing action is eligible.
  useShortcutScope('review')
  useRegisterShortcuts(
    useMemo(
      () =>
        reviewShortcuts({
          reply: () => {
            const trigger =
              commentsPanelRef.current?.querySelector<HTMLButtonElement>(
                '[aria-label="Reply to thread"]',
              )

            trigger?.click()
            requestAnimationFrame(() => {
              commentsPanelRef.current
                ?.querySelector<HTMLTextAreaElement>(
                  '[aria-label="Reply body"]',
                )
                ?.focus()
            })
          },
        }),
      [],
    ),
  )

  // --- Data queries -------------------------------------------------------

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

  // COLLAB-04: reviewers share the record's canonical collaboration room.
  // Null when collaboration is disabled or the workspace/record identity is
  // incomplete — CollaborationRoom then renders children unchanged.
  const collaborationEnabled = useCollaborationEnabled()

  const collaborationRoomId = collaborationEnabled
    ? safeBuildRoomId(auth?.workspace?.id, 'record', recordId)
    : null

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

  // REV-01.3: the same query key the CommentPanel uses, so react-query dedupes
  // the fetch; the returned banner derives how many threads remain to resolve.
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

  // SIGN-002: complete chronological history for the record, fetched via the
  // record_timeline RPC. Invalidated after review/sign/amendment actions.
  const timelineQuery = useQuery({
    queryKey: sign002QueryKeys.timeline(recordId ?? ''),
    queryFn: () => fetchRecordTimeline(sign002DataClient, recordId!),
    enabled: recordId !== null,
  })

  // --- Derived state ------------------------------------------------------

  const revision = revisionQuery.data ?? null
  const submission = submissionQuery.data ?? null

  const record = useMemo(
    () => (recordsQuery.data ?? []).find((r) => r.id === recordId) ?? null,
    [recordsQuery.data, recordId],
  )

  const isLocked = Boolean(record?.locked_at)

  // The pane tab never says "In review" over an approved review, whether the
  // record is locked yet or still waits for a signature.
  useReportFrozen(
    isLocked || submission?.state === 'approved' ? 'approved' : false,
  )

  const project = useMemo(() => {
    const map = projectsQuery.data ?? new Map()

    return record?.project_id ? map.get(record.project_id) : undefined
  }, [projectsQuery.data, record])

  const revisionOptions = revisionOptionsQuery.data ?? []
  const comparisonRevisionId = search.comparisonRevisionId ?? null

  // Default the comparison to the most recent prior revision of the same
  // record (the revision immediately older than the submitted one).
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
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- the default comparison is the newest earlier revision; re-running it for the derived effective id would fight the reader’s choice.
  }, [revisionOptions, revision])

  const effectiveComparisonId = comparisonRevisionId ?? defaultComparisonId

  const comparisonRevisionQuery = useQuery({
    queryKey: reviewWorkspaceQueryKeys.revision(effectiveComparisonId ?? ''),
    queryFn: () => fetchRevisionRow(reviewsDataClient, effectiveComparisonId!),
    enabled: effectiveComparisonId !== null,
  })

  const decisions = decisionsQuery.data ?? []
  const signatures = signaturesQuery.data ?? []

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

  // REV-01.3: the reviewer drafts comments privately while the review is
  // active; they are only published when the reviewer returns the submission.
  const commentDrafts = useReviewCommentDrafts({
    revisionId,
    userId: currentUserId,
    enabled:
      permission?.canReview === true && submission?.state === 'submitted',
  })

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
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- the latest return names the last request_changes decision; adding more deps would recompute on unrelated re-renders.
    [decisions],
  )

  // QA-180: the banner names who returned the submission. A decision row only
  // carries the actor's id, so resolve it the way the rest of the app does
  // rather than printing a UUID at the author.
  const returnedByUserId = latestReturn?.actor_user_id ?? null

  const returnedByNames = useUserNames(
    returnedByUserId ? [returnedByUserId] : [],
    { id: currentUserId, name: currentUserName },
  )

  const returnedByName = returnedByUserId
    ? (returnedByNames.names[returnedByUserId] ??
      t('projects.revisionPage.aColleague'))
    : null

  const integrityDigest = revision?.integrity_digest ?? null

  // Signing is offered from the banner as well as the inspector, so the
  // dialog's state lives here.
  const [signingOpen, setSigningOpen] = useState(false)

  const signing = useSigningMeanings({
    submission,
    revision,
    signatures,
    integrityDigest,
    currentUserId,
  })

  // The checks run on their own: the author's submit starts them, and a
  // review that has none yet (an older submission, or a run that failed) gets
  // them here, once, so nobody has to find a Run button before they can
  // approve or sign.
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

  // What happens next, in words, for the reader.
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

  // --- Error / permission state ------------------------------------------

  const permissionDenied =
    (revisionQuery.error instanceof DataClientError &&
      (revisionQuery.error.code === 'permission_denied' ||
        revisionQuery.error.code === 'unauthenticated')) ||
    (submissionQuery.error instanceof DataClientError &&
      submissionQuery.error.code === 'permission_denied')

  // --- Derived envelopes (computed before any early return so hook order
  // is stable across renders) --------------------------------------------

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

  // --- Search state (the URL keeps deep links to a comment) ---------------

  function stayOnPage(patch: Partial<WorkspaceSearch>) {
    // react-doctor-disable-next-line react-doctor/tanstack-start-no-navigate-in-render -- stayOnPage runs from comparison and comment events, never during render.
    void navigate({
      to: '/review/$revisionId',
      params: { revisionId },
      search: { ...search, ...patch, tab: undefined },
      replace: true,
    })
  }

  function navigateComparison(id: string | null) {
    stayOnPage({ comparisonRevisionId: id ?? undefined })
  }

  // --- What the checks found, as sentences about a block ------------------

  const calculationLabel = useMemo(
    () => calculationLabelResolver(afterEnvelope?.sheetEvidence),
    [afterEnvelope],
  )

  const latestResult = latestCheckResult(
    checksQuery.isSuccess ? checksQuery.data : null,
    integrityDigest,
  )

  const findings = useMemo(
    () => checkFindings(latestResult, calculationLabel),
    [latestResult, calculationLabel],
  )

  // --- Decision -----------------------------------------------------------

  const openNextReview = useOpenNextReview()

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

  // --- Render -------------------------------------------------------------

  const loading =
    revisionQuery.isLoading ||
    submissionQuery.isLoading ||
    (recordId !== null && recordsQuery.isLoading)

  if (permissionDenied) {
    return (
      <RouteShell>
        <PermissionDenied />
      </RouteShell>
    )
  }

  if (!loading && !revision) {
    return (
      <RouteShell>
        <MissingRevision />
      </RouteShell>
    )
  }

  const headerLifecycle = deriveReviewLifecycle({
    submissionState: submission?.state ?? null,
    lockedAt: record?.locked_at ?? null,
    lockedByRevisionId: record?.locked_by_revision_id ?? null,
    viewedRevisionId: revision?.id ?? null,
    supersededByRevisionId: revision?.superseded_by_revision_id ?? null,
  })

  const authorName = submission
    ? (nextStepNames.names[submission.submitted_by_user_id] ?? null)
    : null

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

  const checksState: ReviewChecksState =
    checksGate === 'passed'
      ? 'passed'
      : checksGate === 'running'
        ? 'running'
        : checksGate === 'failed'
          ? 'failed'
          : 'unknown'

  const shownFindings = checksState === 'failed' ? findings : []

  const hasMargin =
    (commentsQuery.data?.length ?? 0) > 0 ||
    commentDrafts.count > 0 ||
    commentAnchor !== null

  function startComment(requested: ReviewCommentTarget) {
    // A suggestion is a private draft; only a reviewer deciding can make one.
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

    // REV-01.3: returning carries the reviewer's private drafts — the decision
    // is taken first (the drafts cannot leak if the return is refused), then
    // the drafts are published together.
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

    // The decision is taken: say so and open the next review waiting.
    if (kind === 'request_changes' || kind === 'reject') {
      void openNextReview({
        revisionId,
        decision: kind === 'reject' ? 'rejected' : 'returned',
        identifier: record?.identifier ?? null,
      })
    }
  }

  const approvedAwaitingSignature =
    submission?.state === 'approved' && !isLocked && signing.meanings.length > 0

  // A witness or co-signer arrives from their inbox with the meaning asked of
  // them in the address, on a review that is not waiting on its approver.
  const signRequested =
    Boolean(search.signatureMeaning) &&
    submission?.state === 'submitted' &&
    !isLocked &&
    signing.meanings.length > 0

  const menuItems = (
    <>
      {comparableOptions.length > 0 ? (
        <>
          <DropdownMenuGroup>
            <DropdownMenuLabel>
              {t('projects.reviewRoom.menu.compareWith')}
            </DropdownMenuLabel>
            <DropdownMenuItem
              hint={effectiveComparisonId === null ? '✓' : undefined}
              onClick={() => navigateComparison(null)}
            >
              {t('projects.reviewRoom.menu.noEarlier')}
            </DropdownMenuItem>
            {comparableOptions.map((option) => (
              <DropdownMenuItem
                key={option.id}
                hint={effectiveComparisonId === option.id ? '✓' : undefined}
                onClick={() => navigateComparison(option.id)}
              >
                {formatDate(option.created_at)} ·{' '}
                {revisionReasonLabel(option.reason)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
        </>
      ) : null}
      {canComment ? (
        <DropdownMenuItem
          icon="comment"
          onClick={() => startComment({ targetKind: 'revision', target: {} })}
        >
          {t('projects.reviewRoom.commentOnWhole')}
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem icon="info" onClick={() => setDetailsOpen(true)}>
        {t('projects.reviewRoom.menu.details')}
      </DropdownMenuItem>
      <DropdownMenuItem icon="clock" onClick={() => setHistoryOpen(true)}>
        {t('projects.reviewRoom.menu.history')}
      </DropdownMenuItem>
      {revision ? (
        <DropdownMenuLinkItem
          icon="download"
          render={
            // react-doctor-disable-next-line react-doctor/anchor-has-content -- the menu item forwards its label to this anchor.
            <a href={`/api/export/revision/${revision.id}/package`} />
          }
        >
          {t('projects.reviewRoom.menu.evidence')}
        </DropdownMenuLinkItem>
      ) : null}
      {recordId ? (
        <DropdownMenuLinkItem
          icon="file"
          render={<Link to="/records/$recordId" params={{ recordId }} />}
        >
          {t('projects.reviewRoom.menu.openRecord')}
        </DropdownMenuLinkItem>
      ) : null}
    </>
  )

  const draftList =
    commentDrafts.drafts.length > 0 ? (
      <div className="mx-5 mt-1 flex flex-col gap-2 text-label">
        <p className="m-0 font-medium text-fg-muted">
          {t('projects.reviewRoom.goesWithIt')}
        </p>
        <ul className="m-0 flex max-h-40 list-none flex-col gap-1.5 overflow-y-auto p-0">
          {commentDrafts.drafts.map((draft) => (
            <li
              key={draft.id}
              className="flex flex-col gap-0.5 rounded-md border border-border bg-surface-muted/40 px-3 py-2"
            >
              <span className="line-clamp-2 text-fg">{draft.body}</span>
              <span className="text-fg-muted">{commentTargetLabel(draft)}</span>
            </li>
          ))}
        </ul>
      </div>
    ) : null

  const actions =
    submission && permission ? (
      <>
        {approvedAwaitingSignature ? (
          <Button variant="primary" onClick={openSigning}>
            <Icon name="edit" size={14} aria-hidden />
            {t('projects.revisionPage.signing.signNow')}
          </Button>
        ) : signRequested ? (
          <Button variant="primary" onClick={openSigning}>
            <Icon name="edit" size={14} aria-hidden />
            {t('projects.signDialog.trigger')}
          </Button>
        ) : null}
        <ActionButtons
          layout="bar"
          menuItems={menuItems}
          draftList={draftList}
          submission={submission}
          permission={permission}
          integrityDigest={integrityDigest}
          draftCommentCount={commentDrafts.count}
          approveBlockedReason={checksGateReason(checksGate)}
          onApprovedForSigning={openSigning}
          onApproveAndSign={approveAndSign.onApproveAndSign}
          openDecision={search.decide}
          openRequest={requestChangesAsk}
          onAfterDecision={afterDecision}
        />
      </>
    ) : null

  // A failed check reads where it happened, in words, and one press sends the
  // review back with that sentence as a comment on the block.
  const renderBlockNote = (blockId: string) => {
    const here = shownFindings.filter((finding) => finding.blockId === blockId)

    if (here.length === 0) return null

    return (
      <div className="mt-2 flex flex-col gap-1.5" data-check-finding={blockId}>
        {here.map((finding) => (
          <FindingNote
            key={finding.id}
            text={finding.text}
            onRequest={
              permission?.canReview === true &&
              submission?.state === 'submitted'
                ? () => {
                    commentDrafts.addDraft({
                      targetKind: 'block',
                      target: { blockId },
                      body: finding.text,
                    })
                    setRequestChangesAsk((count) => count + 1)
                  }
                : undefined
            }
          />
        ))}
      </div>
    )
  }

  const unplacedFindings = shownFindings.filter(
    (finding) =>
      finding.blockId === null ||
      !afterEnvelope?.sheetEvidence?.some(
        (evidence) => evidence.blockId === finding.blockId,
      ),
  )

  // COLLAB-04: the whole workspace shares the record's collaboration room;
  // CollaborationRoom renders children unchanged until the provider is
  // mounted, so SSR markup is unaffected.
  return (
    <CollaborationRoom roomId={collaborationRoomId}>
      <RouteShell>
        <div className="flex h-full min-w-0 flex-1 flex-col">
          <ReviewBar
            title={record?.title ?? t('projects.revisionPage.header.untitled')}
            identifier={record?.identifier ?? null}
            authorName={authorName}
            roundLabel={
              round > 1
                ? t('projects.reviewRoom.round', { round })
                : round === 1
                  ? t('projects.reviewRoom.firstSubmission')
                  : null
            }
            checks={{
              state: checksState,
              count: Math.max(1, shownFindings.length),
              authorName: authorName ?? t('projects.reviewNextStep.theAuthor'),
            }}
            onShowFinding={() =>
              document
                .querySelector('[data-check-finding]')
                ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
            }
            marks={marks}
            onMarksChange={setMarks}
            canCompare={effectiveComparisonId !== null}
            draftCount={commentDrafts.count}
            actions={actions}
          />

          <WorkspaceHeader
            embedded
            submission={submission}
            record={record}
            projectTitle={project?.title ?? null}
            revision={revision}
            permission={permission}
            isLocked={isLocked}
            lockedAt={record?.locked_at ?? null}
            lockedByRevisionId={record?.locked_by_revision_id ?? null}
            recordId={recordId}
          />

          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <div className="flex flex-col gap-3 px-4 pt-3 md:px-6">
              {submission &&
              !(submission.state === 'submitted' && permission?.canReview) ? (
                <ReviewNextStepPanel step={nextStep} />
              ) : null}

              {submission?.state === 'returned' ? (
                <ReturnedCommentsBanner
                  openCommentCount={openCommentCount}
                  returnedByName={returnedByName}
                  returnedAt={latestReturn?.created_at ?? null}
                  recordId={recordId}
                  onGoToComment={() => {
                    const firstOpen = groupCommentsIntoThreads(
                      commentsQuery.data ?? [],
                    ).find((thread) => threadState(thread) === 'open')

                    stayOnPage({ commentId: firstOpen?.root.id })
                  }}
                />
              ) : null}

              {unplacedFindings.length > 0 ? (
                <div
                  className="flex flex-col gap-1.5"
                  data-check-finding="record"
                >
                  {unplacedFindings.map((finding) => (
                    <FindingNote
                      key={finding.id}
                      text={finding.text}
                      onRequest={
                        permission?.canReview === true &&
                        submission?.state === 'submitted'
                          ? () => {
                              commentDrafts.addDraft({
                                targetKind: 'revision',
                                target: {},
                                body: finding.text,
                              })
                              setRequestChangesAsk((count) => count + 1)
                            }
                          : undefined
                      }
                    />
                  ))}
                </div>
              ) : null}
            </div>

            <div className="flex min-w-0 flex-1 gap-8 px-4 py-4 md:px-6 lg:pl-14 max-lg:flex-col">
              <div className="min-w-0 flex-1">
                <ReviewDocument
                  beforeEnvelope={beforeEnvelope}
                  afterEnvelope={afterEnvelope}
                  revisionOptions={revisionOptions}
                  currentRevisionId={revisionId}
                  effectiveComparisonId={effectiveComparisonId}
                  marks={marks && effectiveComparisonId !== null}
                  recordId={recordId}
                  revisionComments={commentsQuery.data ?? []}
                  focusCommentId={search.commentId}
                  onOpenComment={(commentId) => stayOnPage({ commentId })}
                  onCommentTarget={canComment ? startComment : undefined}
                  renderBlockNote={renderBlockNote}
                />
              </div>

              {hasMargin && submission && revision ? (
                <ReviewMargin
                  ref={commentsPanelRef}
                  revisionId={revisionId}
                  focusCommentId={search.commentId}
                  commentAnchor={commentAnchor}
                  onCancelAnchor={() => setCommentSelection(null)}
                  currentUserId={currentUserId}
                  currentUserName={currentUserName}
                  canComment={canComment}
                  drafts={commentDrafts}
                  canDraft={
                    permission?.canReview === true &&
                    submission.state === 'submitted'
                  }
                />
              ) : null}
            </div>
          </div>
        </div>

        {/* The signing dialog lives here, once, whichever way it is opened. */}
        {submission && revision ? (
          <SignaturePanel
            dialogOnly
            preSign={preSign}
            submission={submission}
            revision={revision}
            projectId={record?.project_id ?? null}
            signatures={signatures}
            integrityDigest={integrityDigest}
            currentUserId={currentUserId}
            currentUserName={currentUserName}
            open={signingOpen}
            onOpenChange={approveAndSign.onOpenChange}
            approveFirst={approveAndSign.approveFirst}
            onApprovedAndSigned={() =>
              void openNextReview({
                revisionId,
                decision: 'approved',
                identifier: record?.identifier ?? null,
              })
            }
          />
        ) : null}

        <Sheet open={detailsOpen} onOpenChange={setDetailsOpen}>
          <SheetContent title={t('projects.reviewRoom.detailsTitle')}>
            <ReviewInspector
              revision={revision}
              submission={submission}
              record={record}
              decisions={decisions}
              signatures={signatures}
              currentUserId={currentUserId}
              currentUserName={currentUserName}
              integrityDigest={integrityDigest}
              loading={loading}
              isLocked={isLocked}
              recordId={recordId}
              revisionOptions={revisionOptions}
              lifecycleStatus={headerLifecycle.status}
              onAfterAmendment={async () => {
                await queryClient.invalidateQueries({
                  queryKey: reviewWorkspaceQueryKeys.revision(revisionId),
                })
                await queryClient.invalidateQueries({
                  queryKey: reviewQueryKeys.recordsForReviews(
                    recordId ? [recordId] : [],
                  ),
                })

                if (recordId) {
                  await queryClient.invalidateQueries({
                    queryKey: sign002QueryKeys.timeline(recordId),
                  })
                }
              }}
            />
          </SheetContent>
        </Sheet>

        <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
          <SheetContent
            title={t('projects.reviewRoom.historyTitle')}
            className="lg:w-[480px]"
          >
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <RecordHistoryTimeline
                events={timelineQuery.data ?? []}
                loading={timelineQuery.isLoading}
                error={timelineQuery.error}
                revisionId={revision?.id ?? null}
                integrityDigest={revision?.integrity_digest ?? null}
                currentUserId={currentUserId}
                currentUserName={currentUserName}
                onRefresh={() => void timelineQuery.refetch()}
                refreshing={
                  timelineQuery.isFetching && !timelineQuery.isLoading
                }
              />
            </div>
          </SheetContent>
        </Sheet>
      </RouteShell>
    </CollaborationRoom>
  )
}

// ---------------------------------------------------------------------------
// Helpers shared by the route component.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Workspace header — record identity, status, stale/superseded banners.
// ---------------------------------------------------------------------------

/** NOTE-04: exported for tests — asserts the working-Notebook/evidence links. */
// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- the header states identity, permission, lock and submission state for the same revision.
export function WorkspaceHeader({
  submission,
  record,
  projectTitle,
  revision,
  permission,
  isLocked,
  lockedAt,
  lockedByRevisionId,
  recordId,
  tabs,
  embedded = false,
}: {
  tabs?: React.ReactNode
  /** Inside the experiment page, which already owns the title and tabs. */
  embedded?: boolean
  submission: ReviewSubmissionWire | null
  record: { identifier?: string; title?: string; kind?: string } | null
  projectTitle: string | null
  revision: RevisionWire | null
  permission: ReturnType<typeof deriveReviewActionPermission> | null
  isLocked: boolean
  lockedAt: string | null
  lockedByRevisionId: string | null
  /** NOTE-04: the reviewed record, for working-Notebook/evidence links. */
  recordId?: string | null
}) {
  const isSuperseded =
    revision?.superseded_by_revision_id !== null && revision !== null

  const state = submission?.state ?? null

  // GOV-04: one derived lifecycle from authoritative fields — never a
  // second state machine. Viewed-revision supersession outranks the
  // record-level lock, so an amended predecessor can never present its
  // successor's lock as its own.
  const lifecycle = deriveReviewLifecycle({
    submissionState: state,
    lockedAt: lockedAt,
    lockedByRevisionId: lockedByRevisionId,
    viewedRevisionId: revision?.id ?? null,
    supersededByRevisionId: revision?.superseded_by_revision_id ?? null,
  })

  const hasNotices =
    (isLocked && !submission) ||
    isSuperseded ||
    (state && state !== 'submitted' && state !== 'approved')

  const noPermission =
    permission &&
    !permission.canReview &&
    !permission.canWithdraw &&
    state === 'submitted' &&
    !isSuperseded

  return (
    <>
      {embedded ? null : (
        <PageHeader
          compact
          trail={[
            {
              label: t('projects.revisionPage.breadcrumbs.inbox'),
              link: { to: '/inbox' },
            },
            { label: record?.identifier ?? revision?.id ?? '', mono: true },
          ]}
          title={record?.title ?? t('projects.revisionPage.header.untitled')}
          meta={
            <>
              <span className="text-fg">
                <Status tone={toneByLifecycle[lifecycle.status]}>
                  {lifecycleVocabulary[lifecycle.status].label}
                </Status>
              </span>
              {projectTitle ? <span>{projectTitle}</span> : null}
              {recordId && record?.identifier ? (
                <span className="max-md:hidden">
                  <ObjectLink
                    kind={
                      record.kind === 'experiment' ? 'experiment' : 'record'
                    }
                    id={recordId}
                    identifier={record.identifier}
                  />
                </span>
              ) : null}
            </>
          }
          actions={
            <>
              {/* COLLAB-04: who else is reviewing right now. */}
              <PresenceStack className="justify-end" />
              {/* NOTE-04: from the submit flow's success state, the working
                Notebook and the frozen evidence view must both stay reachable —
                audit history (this review) is not the same as the snapshot. */}
              {recordId && revision ? (
                <>
                  <Link
                    to="/records/$recordId"
                    params={{ recordId }}
                    className="text-body font-medium text-fg hover:underline"
                  >
                    {t('projects.revisionPage.header.openNotebook')}
                  </Link>
                  <Link
                    to="/evidence/$revisionId"
                    params={{ revisionId: revision.id }}
                    className="text-body text-fg-muted hover:underline"
                  >
                    {t('projects.revisionPage.header.viewEvidence')}
                  </Link>
                </>
              ) : null}
            </>
          }
          tabs={tabs}
        />
      )}
      {hasNotices || noPermission ? (
        <div className="space-y-2 px-4 pt-3 md:px-6">
          {isLocked && !submission ? (
            <Notice icon="lock" role="status">
              {lockedByRevisionId
                ? rich('projects.revisionPage.header.lockedByRevision', {
                    id: (
                      <span className="font-mono">
                        {lockedByRevisionId.slice(0, 8)}
                      </span>
                    ),
                  })
                : t('projects.revisionPage.header.lockedBy')}
              {lockedAt ? (
                <span className="ml-1 text-fg-muted">
                  {t('projects.revisionPage.header.lockedOn', {
                    date: formatDate(lockedAt),
                  })}
                </span>
              ) : null}
            </Notice>
          ) : null}
          {isSuperseded ? (
            <Notice tone="warn" role="status">
              {t('projects.revisionPage.header.superseded')}
            </Notice>
          ) : null}
          {state &&
          state !== 'submitted' &&
          state !== 'approved' &&
          !isSuperseded ? (
            <Notice role="status">
              {t('projects.revisionPage.header.inactive', {
                state: statusLabel(state).toLowerCase(),
              })}
            </Notice>
          ) : null}
          {noPermission ? (
            <div
              role="status"
              className="rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground"
            >
              {t('projects.revisionPage.header.noPermission')}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  )
}

// ---------------------------------------------------------------------------
// REV-01.3 — returned banner (author) and private draft tray (reviewer).
// ---------------------------------------------------------------------------

/**
 * The author-facing banner on a returned submission: who returned it, how many
 * threads remain to resolve, a jump to the first open comment, and a resubmit
 * action that stays disabled until every returned comment is resolved.
 */
export function ReturnedCommentsBanner({
  openCommentCount,
  returnedByName,
  returnedAt,
  recordId,
  onGoToComment,
}: {
  openCommentCount: number
  /** Display name of the reviewer who returned it, when the workspace can name them. */
  returnedByName: string | null
  returnedAt: string | null
  recordId: string | null
  onGoToComment: () => void
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-warning-border bg-warning-wash px-3 py-2 text-xs text-warning-text"
    >
      <Icon name="arrowLeft" size={14} aria-hidden />
      <span>
        <span className="font-semibold">
          {t('projects.revisionPage.returned.title')}
        </span>
        {returnedByName
          ? t('projects.revisionPage.returned.by', { name: returnedByName })
          : ''}
        {returnedAt
          ? t('projects.revisionPage.returned.on', {
              date: formatDate(returnedAt),
            })
          : ''}
        {t('projects.revisionPage.returned.toResolve', {
          count: openCommentCount,
        })}
      </span>
      <span className="flex-1" />
      {openCommentCount > 0 ? (
        <Button size="sm" variant="secondary" onClick={onGoToComment}>
          {t('projects.revisionPage.returned.goTo')}
        </Button>
      ) : null}
      {recordId ? (
        openCommentCount > 0 ? (
          <Button
            size="sm"
            variant="primary"
            disabled
            title={t('projects.revisionPage.returned.resolveFirst')}
          >
            {t('projects.revisionPage.returned.resubmitOpen', {
              count: openCommentCount,
            })}
          </Button>
        ) : (
          <Link
            to="/records/$recordId"
            params={{ recordId }}
            className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground no-underline hover:bg-primary/90"
          >
            {t('projects.revisionPage.returned.resubmit')}
          </Link>
        )
      ) : null}
    </div>
  )
}

/** One reviewer draft: edit its body in place or delete it before returning. */
function DraftCommentRow({
  draft,
  onEdit,
  onDelete,
}: {
  draft: ReviewCommentDraft
  onEdit: (id: string, body: string) => void
  onDelete: (id: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [body, setBody] = useState(draft.body)
  useEffect(() => {
    setBody(draft.body)
  }, [draft.body])

  const target =
    draft.targetKind === 'revision'
      ? t('projects.revisionPage.drafts.wholeRevision')
      : draft.targetKind.replace(/^sheet_/, '').replace(/_/g, ' ')

  return (
    <li className="rounded-md border bg-card p-2 text-xs">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="font-medium text-foreground">
          {t('projects.revisionPage.drafts.you')}
        </span>
        <span className="min-w-0 flex-1 truncate text-fg-muted">
          {t('projects.revisionPage.drafts.notSent')}
        </span>
        {!editing ? (
          <>
            <Button
              size="sm"
              variant="quiet"
              aria-label={t('projects.revisionPage.drafts.editLabel')}
              onClick={() => setEditing(true)}
            >
              {t('projects.revisionPage.drafts.edit')}
            </Button>
            <Button
              size="sm"
              variant="quiet"
              aria-label={t('projects.revisionPage.drafts.deleteLabel')}
              onClick={() => onDelete(draft.id)}
            >
              {t('projects.revisionPage.drafts.delete')}
            </Button>
          </>
        ) : null}
      </div>
      <p className="mb-1.5 text-fg-muted">
        {t('projects.revisionPage.drafts.anchoredTo', { target })}
      </p>
      {editing ? (
        <div className="space-y-2">
          <textarea
            className="min-h-[60px] w-full rounded-md border border-border bg-surface px-3 py-2 placeholder:text-fg-faint text-xs leading-5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            aria-label={t('projects.revisionPage.drafts.bodyLabel')}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              disabled={!body.trim()}
              onClick={() => {
                onEdit(draft.id, body.trim())
                setEditing(false)
              }}
            >
              {t('projects.revisionPage.drafts.save')}
            </Button>
            <Button
              size="sm"
              variant="quiet"
              onClick={() => {
                setBody(draft.body)
                setEditing(false)
              }}
            >
              {t('projects.revisionPage.drafts.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <p className="leading-5 text-foreground">
          <SuggestionBody body={draft.body} />
        </p>
      )}
    </li>
  )
}

/**
 * The reviewer's private drafts. They are held in the reviewer's browser and
 * are not written to the database — and so not visible to the author — until
 * the reviewer returns the submission with them.
 */
export function DraftCommentsTray({
  drafts,
  onEdit,
  onDelete,
}: {
  drafts: ReviewCommentDraft[]
  onEdit: (id: string, body: string) => void
  onDelete: (id: string) => void
}) {
  if (drafts.length === 0) return null
  const count = drafts.length

  return (
    <section
      aria-label={t('projects.revisionPage.drafts.title')}
      className="mb-3 rounded-lg border border-dashed bg-surface-muted/30 p-3"
    >
      <header className="mb-2 flex flex-wrap items-center gap-2">
        <Badge variant="chg">
          {t('projects.revisionPage.drafts.count', { count })}
        </Badge>
        <span className="text-xs text-fg-muted">
          {t('projects.revisionPage.drafts.private', {
            action: returnWithCommentsLabel(count).toLowerCase(),
          })}
        </span>
      </header>
      <ol className="space-y-2">
        {drafts.map((draft) => (
          <DraftCommentRow
            key={draft.id}
            draft={draft}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        ))}
      </ol>
    </section>
  )
}

// ---------------------------------------------------------------------------
// The document — the frozen revision read in full, with changes marked.
// ---------------------------------------------------------------------------

function ReviewDocument({
  beforeEnvelope,
  afterEnvelope,
  revisionOptions,
  currentRevisionId,
  effectiveComparisonId,
  marks,
  onCommentTarget,
  onOpenComment,
  recordId,
  revisionComments,
  focusCommentId,
  renderBlockNote,
}: {
  beforeEnvelope: CanonicalRevisionEnvelope | null
  afterEnvelope: CanonicalRevisionEnvelope | null
  revisionOptions: RevisionOptionWire[]
  currentRevisionId: string
  effectiveComparisonId: string | null
  marks: boolean
  onCommentTarget?: (target: ReviewCommentTarget) => void
  /** A comment's count was pressed: reveal that thread in the margin. */
  onOpenComment?: (commentId: string) => void
  recordId: string | null
  /** The frozen revision's own comments (the workspace's existing query). */
  revisionComments: CommentWire[]
  focusCommentId?: string
  renderBlockNote?: (blockId: string) => ReactNode
}) {
  /**
   * R5-NOTE-01: an amendment creates a new revision, so a comment written
   * against an earlier round is anchored to that earlier revision. The record
   * read is the canonical `record_comments` RPC the comments panel already
   * uses; only threads anchored to an older revision of this record are taken,
   * and they are reported as no longer applying rather than re-anchored.
   */
  const reviewedAt = revisionOptions.find(
    (option) => option.id === currentRevisionId,
  )?.created_at

  const recordCommentsQuery = useQuery({
    queryKey: commentsQueryKeys.forRecord(recordId ?? ''),
    queryFn: () => fetchCommentsForRecord(reviewsDataClient, recordId!),
    enabled: recordId !== null && reviewedAt !== undefined,
  })

  const earlierComments = useMemo(() => {
    if (!reviewedAt) return []
    const reviewed = Date.parse(reviewedAt)

    return (recordCommentsQuery.data ?? []).filter(
      (comment) =>
        comment.revision_id !== null &&
        comment.revision_id !== currentRevisionId &&
        Number.isFinite(reviewed) &&
        Date.parse(
          revisionOptions.find((option) => option.id === comment.revision_id)
            ?.created_at ?? '',
        ) < reviewed,
    )
  }, [currentRevisionId, recordCommentsQuery.data, reviewedAt, revisionOptions])

  const revisionLabels = useMemo(() => {
    const labels = new Map<string, string>()

    for (const option of revisionOptions) {
      labels.set(
        option.id,
        `${formatDate(option.created_at)} · ${revisionReasonLabel(option.reason)}`,
      )
    }

    return labels
  }, [revisionOptions])

  const documentComments = useMemo(
    () => [...earlierComments, ...revisionComments],
    [earlierComments, revisionComments],
  )

  if (!afterEnvelope) {
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-6 w-1/3" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    )
  }

  return (
    <section
      aria-label={t('projects.revisionPage.diffPanel.label')}
      className="mx-auto w-full max-w-[780px]"
    >
      <RevisionDocumentReview
        after={afterEnvelope}
        before={beforeEnvelope}
        revisionId={currentRevisionId}
        comparisonRevisionId={effectiveComparisonId}
        comments={documentComments}
        focusCommentId={focusCommentId}
        onOpenComment={onOpenComment}
        onCommentTarget={onCommentTarget}
        onSheetCommentTarget={(anchor, suggest) =>
          onCommentTarget?.(suggest ? { ...anchor, suggest } : anchor)
        }
        revisionLabels={revisionLabels}
        marks={marks}
        commentsInMargin
        renderBlockNote={renderBlockNote}
      />
    </section>
  )
}

// ---------------------------------------------------------------------------
// The margin — comments beside the document, only where there are some.
// ---------------------------------------------------------------------------

function ReviewMargin({
  ref,
  revisionId,
  focusCommentId,
  commentAnchor,
  onCancelAnchor,
  currentUserId,
  currentUserName,
  canComment,
  drafts,
  canDraft,
}: {
  ref: React.Ref<HTMLDivElement>
  revisionId: string
  focusCommentId?: string
  commentAnchor: ReviewCommentTarget | null
  onCancelAnchor: () => void
  currentUserId: string
  currentUserName: string
  canComment: boolean
  drafts: ReviewCommentDrafts
  canDraft: boolean
}) {
  return (
    <aside
      ref={ref}
      aria-label={t('projects.reviewRoom.margin')}
      className="flex w-full shrink-0 flex-col gap-3 lg:sticky lg:top-0 lg:-mx-1 lg:max-h-[calc(100dvh-8rem)] lg:w-[328px] lg:self-start lg:overflow-y-auto lg:px-1 lg:py-1"
    >
      {commentAnchor ? (
        <div className="flex items-start justify-between gap-3">
          <p className="m-0 min-w-0 text-xs text-fg-muted">
            {t('projects.revisionPage.newCommentTarget', {
              target: commentTargetLabel(commentAnchor),
            })}
          </p>
          <Button
            size="sm"
            variant="quiet"
            className="shrink-0"
            onClick={onCancelAnchor}
          >
            {t('projects.revisionPage.actions.cancel')}
          </Button>
        </div>
      ) : null}
      {commentAnchor?.suggest && canDraft ? (
        <SuggestEditComposer
          key={`${commentAnchor.targetKind}:${commentAnchor.suggest.quote}`}
          quote={commentAnchor.suggest.quote}
          onCancel={onCancelAnchor}
          onAdd={(body) => {
            drafts.addDraft({
              targetKind: commentAnchor.targetKind,
              target: commentAnchor.target,
              body,
            })
            onCancelAnchor()
          }}
        />
      ) : null}
      <DraftCommentsTray
        drafts={drafts.drafts}
        onEdit={drafts.updateBody}
        onDelete={drafts.remove}
      />
      <CommentPanel
        key={revisionId}
        quiet
        revisionId={revisionId}
        focusCommentId={focusCommentId}
        targetKind={commentAnchor?.targetKind ?? 'revision'}
        target={commentAnchor?.target ?? {}}
        currentUserId={currentUserId}
        currentUserName={currentUserName}
        canComment={canComment}
        canCreate={!commentAnchor?.suggest}
        onDraftComment={
          canDraft
            ? (input) => {
                const added = drafts.addDraft(input)

                // The next comment starts fresh, on the revision, not stuck on
                // the block the last one was about.
                onCancelAnchor()

                return added
              }
            : undefined
        }
      />
    </aside>
  )
}

/** A failed check, in words, on the block it concerns. */
function FindingNote({
  text,
  onRequest,
}: {
  text: string
  onRequest?: () => void
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-warning-wash px-3 py-2 text-label text-warning-text"
    >
      <Icon name="warn" size={14} className="shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 basis-60">{text}</span>
      {onRequest ? (
        <Button size="sm" variant="secondary" onClick={onRequest}>
          {t('projects.reviewRoom.requestWithThis')}
        </Button>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Inspector — revision identity, integrity, approval stepper, actions.
// ---------------------------------------------------------------------------

/** The Properties rows: status, record, when it was submitted and why. */
function reviewPropertyItems({
  statusNode,
  identifier,
  submittedAt,
  integrityDigest,
  reason,
}: {
  statusNode: ReactNode
  identifier: string | undefined
  submittedAt: string | null
  integrityDigest: string | null
  reason: string
}): [ReactNode, ReactNode][] {
  const items: [ReactNode, ReactNode][] = [
    [t('projects.revisionPage.inspector.status'), statusNode],
  ]

  if (identifier) {
    items.push([
      t('projects.revisionPage.inspector.record'),
      <span key="id" className="mono">
        {identifier}
      </span>,
    ])
  }

  items.push(
    [
      t('projects.revisionPage.inspector.submitted'),
      <span
        key="submitted"
        title={
          integrityDigest
            ? t('projects.revisionPage.inspector.fingerprintTooltip', {
                digest: integrityDigest.slice(0, 16),
              })
            : undefined
        }
      >
        {submittedAt ? formatDate(submittedAt) : '—'}
      </span>,
    ],
    [t('projects.revisionPage.inspector.reason'), revisionReasonLabel(reason)],
  )

  return items
}

function ReviewInspector({
  revision,
  submission,
  record,
  decisions,
  signatures,
  currentUserId,
  currentUserName,
  integrityDigest,
  loading,
  isLocked,
  recordId,
  onAfterAmendment,
  revisionOptions,
  lifecycleStatus,
}: {
  /** The derived review lifecycle, shown as the Status property. */
  lifecycleStatus: keyof typeof toneByLifecycle
  revision: RevisionWire | null
  submission: ReviewSubmissionWire | null
  record: {
    identifier?: string
    title?: string
    kind?: string
    project_id?: string | null
  } | null
  decisions: ReviewDecisionWire[]
  signatures: SignatureWire[]
  currentUserId: string
  currentUserName: string
  integrityDigest: string | null
  loading: boolean
  isLocked: boolean
  recordId: string | null
  onAfterAmendment: () => Promise<void>
  /** All revisions of this record, for the amendment chain view. */
  revisionOptions: RevisionOptionWire[]
}) {
  // QA-180: an assigned reviewer is a person, not a UUID. Resolve them to names
  // the way the rest of the app does; initials come from the name.
  const reviewerNames = useUserNames(
    submission?.assigned_reviewer_user_ids ?? [],
    { id: currentUserId, name: currentUserName },
  )

  const actorIds = useMemo(
    () => [
      ...(submission ? [submission.submitted_by_user_id] : []),
      ...decisions.map((decision) => decision.actor_user_id),
      ...signatures.map((signature) => signature.signer_user_id),
    ],
    [submission, decisions, signatures],
  )

  const { userLabel: actorLabel } = useUserNames(actorIds, {
    id: currentUserId,
    name: currentUserName,
  })

  if (loading && !revision) {
    return (
      <div className="space-y-3 p-3" aria-busy="true">
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-24 w-full" />
      </div>
    )
  }

  if (!revision) {
    return (
      <div className="p-3 text-sm text-muted-foreground">
        {t('projects.revisionPage.inspector.noRevision')}
      </div>
    )
  }

  const statusNode = (
    <Status tone={toneByLifecycle[lifecycleStatus]}>
      {lifecycleVocabulary[lifecycleStatus].label}
    </Status>
  )

  const steps = buildApprovalSteps(submission)

  const reviewState = buildStepperState(submission, decisions, actorLabel, {
    signers: signatures.map((signature) => signature.signer_user_id),
  })

  const progressSteps: ReviewStep[] = steps.map((step) => {
    const status = reviewState[step.id] ?? { state: 'pending' as const }

    return {
      id: step.id,
      title: step.title,
      state: status.state,
      actor: status.actor
        ? status.actor.unknown
          ? t('projects.approvalStepper.unknownUser')
          : status.actor.name
        : undefined,
      at: status.at,
    }
  })

  const reviewers = (submission?.assigned_reviewer_user_ids ?? []).map(
    (id) => ({
      id,
      name:
        reviewerNames.names[id] ??
        t('projects.revisionPage.inspector.unknownMember'),
      you: id === currentUserId,
    }),
  )

  const propertyItems = reviewPropertyItems({
    statusNode,
    identifier: record?.identifier,
    submittedAt: submission?.submitted_at ?? null,
    integrityDigest,
    reason: revision.reason,
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 text-label">
        <InspectorSection title={t('projects.revisionPage.inspector.title')}>
          <DescriptionList labelWidth={112} items={propertyItems} />
        </InspectorSection>

        <ReviewProgress steps={progressSteps} />

        <ReviewReviewers reviewers={reviewers} />

        {submission ? (
          <SignaturePanel
            withDialog={false}
            submission={submission}
            revision={revision}
            projectId={record?.project_id ?? null}
            signatures={signatures}
            integrityDigest={integrityDigest}
            currentUserId={currentUserId}
            currentUserName={currentUserName}
            open={false}
            onOpenChange={() => undefined}
          />
        ) : null}

        <RevisionChainSection
          revisionOptions={revisionOptions}
          currentRevisionId={revision.id}
        />

        {recordId ? <PartSignoffReviewSection recordId={recordId} /> : null}

        <EvidenceExportSection revisionId={revision.id} />

        {isLocked && recordId ? (
          <AmendmentSection
            recordId={recordId}
            onAfterAmendment={onAfterAmendment}
          />
        ) : null}
      </div>
    </div>
  )
}

async function runDecision(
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

// ---------------------------------------------------------------------------
// Action buttons — request changes, reject, approve, withdraw, each behind a
// confirmation dialog that states the explicit consequence.
// ---------------------------------------------------------------------------

/** Where the revision's checks stand for a decision. */
export type ReviewChecksGate = 'passed' | 'running' | 'failed' | 'unknown'

/**
 * The latest check result for the revision's own fingerprint decides: a
 * blocking failure stops Approve, and so does having no result yet (the
 * checks start by themselves). When the results cannot be read at all the
 * gate stays open and the server remains the authority.
 */
// react-doctor-disable-next-line react-doctor/only-export-components -- reviewChecksGate is the page’s gate rule, used by the checks list and its tests.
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

// react-doctor-disable-next-line react-doctor/only-export-components -- checksGateReason words the gate refusal for the alert beside the existing review summary.
export function checksGateReason(gate: ReviewChecksGate): string | null {
  if (gate === 'running') return t('projects.revisionPage.checks.gateRunning')

  if (gate === 'failed') return t('projects.revisionPage.checks.gateFailed')

  return null
}

// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function, react-doctor/no-giant-component -- the decision bar and its dialogs share one pending decision, one note and one error; they are one state machine drawn two ways (bar and panel).
export function ActionButtons({
  submission,
  permission,
  integrityDigest,
  draftCommentCount = 0,
  approveBlockedReason = null,
  onAfterDecision,
  onApprovedForSigning,
  onApproveAndSign,
  openDecision,
  layout = 'panel',
  menuItems,
  draftList,
  openRequest = 0,
}: {
  /** A count that opens the Request changes dialog each time it goes up. */
  openRequest?: number
  /** `bar` lays the decision out for the reading room's bar: two buttons and a menu. */
  layout?: 'panel' | 'bar'
  /** Extra items for the bar's menu, above Reject. */
  menuItems?: ReactNode
  /** The drafts a request for changes carries, listed in its dialog. */
  draftList?: ReactNode
  submission: ReviewSubmissionWire
  permission: ReturnType<typeof deriveReviewActionPermission>
  integrityDigest: string | null
  /** REV-01.3: how many private drafts a return would carry. */
  draftCommentCount?: number
  /** Why Approve cannot be used yet (the checks), in words; null when it can. */
  approveBlockedReason?: string | null
  onAfterDecision: (
    kind: ReviewDecisionKind,
    input: ReviewDecisionInput,
  ) => Promise<void>
  onApprovedForSigning?: () => void
  /** Approve and sign in one dialog; when given, Approve opens it instead of its own confirmation. */
  onApproveAndSign?: () => void
  /** A decision to open the dialog for on arrival: the header's Approve and
   * Request changes link here, so the dialog is already open. */
  openDecision?: ReviewDecisionKind
}) {
  const [note, setNote] = useState('')

  const [pendingKind, setPendingKind] = useState<ReviewDecisionKind | null>(
    null,
  )

  const openedFor = useRef<ReviewDecisionKind | null>(null)
  useEffect(() => {
    if (
      !openDecision ||
      openedFor.current === openDecision ||
      !permission.canReview ||
      integrityDigest === null ||
      (openDecision === 'approve' && approveBlockedReason)
    )
      return
    openedFor.current = openDecision

    // Where approving goes straight on to signing there is no approve dialog
    // to open: Approve from the experiment's header lands here and carries on
    // into the signing step, as the Approve and sign button does.
    if (openDecision === 'approve' && onApproveAndSign) {
      onApproveAndSign()

      return
    }

    setPendingKind(openDecision)
  }, [
    openDecision,
    permission.canReview,
    integrityDigest,
    approveBlockedReason,
    onApproveAndSign,
  ])

  const askedFor = useRef(0)
  useEffect(() => {
    if (openRequest === 0 || openRequest === askedFor.current) return
    askedFor.current = openRequest
    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- the count is an event (the menu was pressed), not a value the state mirrors; pressing again must open the dialog again.
    setNote('')
    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- same event as above.
    setPendingKind('request_changes')
  }, [openRequest])

  // QA-182: the decision RPC is awaited, so the dialog must not close under a
  // failed action and the button must not accept a second submission.
  const [submittingKind, setSubmittingKind] =
    useState<ReviewDecisionKind | null>(null)

  const [error, setError] = useState<string | null>(null)
  useRegisterShortcuts(
    useMemo(
      () =>
        reviewShortcuts({
          approveAndSign:
            permission.canReview &&
            integrityDigest &&
            onApprovedForSigning &&
            !approveBlockedReason
              ? () => {
                  if (onApproveAndSign) {
                    onApproveAndSign()

                    return
                  }

                  setNote('')
                  setError(null)
                  setPendingKind('approve')
                }
              : undefined,
        }),
      [
        permission.canReview,
        integrityDigest,
        onApprovedForSigning,
        onApproveAndSign,
        approveBlockedReason,
      ],
    ),
  )

  if (integrityDigest === null) {
    return (
      <p className="text-center text-xs text-muted-foreground">
        {t('projects.revisionPage.inspector.noFingerprint')}
      </p>
    )
  }

  async function confirm() {
    if (!pendingKind || submittingKind) return
    const kind = pendingKind
    setError(null)
    setSubmittingKind(kind)

    try {
      await onAfterDecision(kind, {
        submissionId: submission.id,
        note: note.trim() || undefined,
        expectedRevisionDigest: integrityDigest!,
      })
      setPendingKind(null)
      setNote('')

      // Approving leads straight into signing; the dialog offers Sign later.
      if (kind === 'approve') onApprovedForSigning?.()
    } catch (err) {
      setError(renderError(err))
    } finally {
      setSubmittingKind(null)
    }
  }

  const reviewActions: {
    kind: ReviewDecisionKind
    label: string
    variant: 'default' | 'secondary' | 'danger'
    icon: IconName
  }[] = [
    {
      kind: 'approve',
      label: t('projects.revisionPage.actions.approve'),
      variant: 'default',
      icon: 'check',
    },
    {
      kind: 'request_changes',
      // REV-01.3: the return action states how many draft comments it carries.
      label:
        draftCommentCount > 0
          ? returnWithCommentsLabel(draftCommentCount)
          : t('projects.revisionPage.actions.requestChanges'),
      variant: 'secondary',
      icon: 'edit',
    },
    {
      kind: 'reject',
      label: t('projects.revisionPage.actions.reject'),
      variant: 'danger',
      icon: 'x',
    },
  ]

  if (layout === 'bar') {
    const decisionDialog = (kind: ReviewDecisionKind, label: string) => (
      <DecisionDialog
        kind={kind}
        label={label}
        variant={kind === 'reject' ? 'danger' : 'secondary'}
        icon="x"
        trigger={false}
        disabled={false}
        draftCommentCount={kind === 'request_changes' ? draftCommentCount : 0}
        draftList={kind === 'request_changes' ? draftList : undefined}
        note={note}
        setNote={setNote}
        open={pendingKind === kind}
        error={pendingKind === kind ? error : null}
        submitting={submittingKind === kind}
        onOpen={() => setNote('')}
        onConfirm={confirm}
        onOpenChange={(open) => {
          if (open) {
            setPendingKind(kind)
            setError(null)
          } else if (submittingKind === null && pendingKind === kind) {
            setPendingKind(null)
          }
        }}
      />
    )

    return (
      <>
        {permission.canReview ? (
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setNote('')
                setError(null)
                setPendingKind('request_changes')
              }}
              title={
                permission.reviewBlockedReason
                  ? blockedReasonLabel(permission.reviewBlockedReason)
                  : undefined
              }
            >
              {t('projects.reviewRoom.requestChanges')}
            </Button>
            <Button
              variant="primary"
              disabled={approveBlockedReason !== null || !onApproveAndSign}
              onClick={onApproveAndSign}
              title={
                approveBlockedReason
                  ? t('projects.reviewRoom.approveBlocked', {
                      reason: approveBlockedReason,
                    })
                  : undefined
              }
            >
              <Icon name="edit" size={14} aria-hidden />
              {t('projects.reviewRoom.approveAndSign')}
            </Button>
          </>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="secondary"
                aria-label={t('projects.reviewRoom.more')}
              >
                <Icon name="more" size={14} aria-hidden />
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            {menuItems}
            {permission.canReview ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  icon="x"
                  danger
                  onClick={() => {
                    setNote('')
                    setError(null)
                    setPendingKind('reject')
                  }}
                >
                  {t('projects.reviewRoom.menu.reject')}
                </DropdownMenuItem>
              </>
            ) : null}
            {permission.canWithdraw ? (
              <DropdownMenuItem
                icon="arrowLeft"
                onClick={() => {
                  setNote('')
                  setError(null)
                  setPendingKind('withdraw')
                }}
              >
                {t('projects.reviewRoom.menu.withdraw')}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
        {permission.canReview
          ? decisionDialog(
              'request_changes',
              t('projects.reviewRoom.requestChanges'),
            )
          : null}
        {permission.canReview
          ? decisionDialog('reject', t('projects.reviewRoom.menu.reject'))
          : null}
        {permission.canWithdraw
          ? decisionDialog(
              'withdraw',
              t('projects.revisionPage.actions.withdraw'),
            )
          : null}
      </>
    )
  }

  return (
    <div className="space-y-2">
      {/* Only the people who can decide are offered the decisions: an author
          is not shown Approve and Reject greyed out. */}
      <div className="grid grid-cols-2 gap-2">
        {(permission.canReview ? reviewActions : []).map((action) => {
          const waitingOnChecks =
            action.kind === 'approve' && approveBlockedReason !== null

          const disabled = waitingOnChecks

          if (action.kind === 'approve' && onApproveAndSign) {
            return (
              <Button
                key={action.kind}
                variant="primary"
                className="col-span-2 w-full"
                disabled={disabled}
                onClick={onApproveAndSign}
                title={waitingOnChecks ? approveBlockedReason : undefined}
              >
                <Icon name={action.icon} size={14} aria-hidden />
                {t('projects.revisionPage.actions.approveAndSign')}
              </Button>
            )
          }

          return (
            <DecisionDialog
              key={action.kind}
              kind={action.kind}
              label={action.label}
              variant={action.variant}
              icon={action.icon}
              wide={action.kind === 'approve'}
              disabled={disabled}
              blockedReason={permission.reviewBlockedReason ?? undefined}
              blockedText={waitingOnChecks ? approveBlockedReason : undefined}
              draftCommentCount={
                action.kind === 'request_changes' ? draftCommentCount : 0
              }
              note={note}
              setNote={setNote}
              open={pendingKind === action.kind}
              error={pendingKind === action.kind ? error : null}
              submitting={submittingKind === action.kind}
              onOpen={() => {
                setNote('')
              }}
              onConfirm={confirm}
              onOpenChange={(open) => {
                if (open) {
                  setPendingKind(action.kind)
                  setError(null)
                } else if (
                  submittingKind === null &&
                  pendingKind === action.kind
                ) {
                  setPendingKind(null)
                }
              }}
            />
          )
        })}
      </div>

      {approveBlockedReason && permission.canReview ? (
        <p className="m-0 text-xs text-fg-muted" role="status">
          {approveBlockedReason}
        </p>
      ) : null}

      {permission.canWithdraw ? (
        <DecisionDialog
          kind="withdraw"
          label={t('projects.revisionPage.actions.withdraw')}
          variant="secondary"
          icon="arrowLeft"
          disabled={false}
          note={note}
          setNote={setNote}
          open={pendingKind === 'withdraw'}
          error={pendingKind === 'withdraw' ? error : null}
          submitting={submittingKind === 'withdraw'}
          onOpen={() => setNote('')}
          onConfirm={confirm}
          onOpenChange={(open) => {
            if (open) {
              setPendingKind('withdraw')
              setError(null)
            } else if (submittingKind === null && pendingKind === 'withdraw') {
              setPendingKind(null)
            }
          }}
        />
      ) : null}
    </div>
  )
}

function DecisionDialog({
  kind,
  label,
  variant,
  icon: iconName,
  disabled,
  blockedReason,
  blockedText,
  draftCommentCount = 0,
  wide = false,
  trigger = true,
  draftList,
  note,
  setNote,
  error,
  submitting,
  onOpen,
  onConfirm,
  onOpenChange,
  open,
}: {
  /** False when something else (a menu item) opens the dialog. */
  trigger?: boolean
  /** The drafts this return will publish, shown in the dialog. */
  draftList?: ReactNode
  kind: ReviewDecisionKind
  label: string
  variant: 'default' | 'secondary' | 'danger'
  icon: IconName
  disabled: boolean
  blockedReason?: ReviewBlockedReason
  /** A plain-words reason for the disabled button, shown as its tooltip. */
  blockedText?: string
  /** REV-01.3: draft comments this return will publish together. */
  draftCommentCount?: number
  /** Spans both columns of the decision grid (the main decision). */
  wide?: boolean
  note: string
  setNote: (value: string) => void
  /** QA-182: why the decision failed, shown where the action was taken. */
  error?: string | null
  submitting?: boolean
  onOpen: () => void
  onConfirm: () => void
  onOpenChange: (open: boolean) => void
  open?: boolean
}) {
  const nextState = DECISION_NEXT_STATE[kind]

  return (
    <ConfirmDialog open={open} onOpenChange={onOpenChange}>
      {trigger ? (
        <ConfirmDialogTrigger asChild>
          <Button
            variant={variant === 'default' ? 'primary' : variant}
            className={cn('w-full', wide && 'col-span-2')}
            disabled={disabled}
            onClick={onOpen}
            aria-label={label}
            title={
              blockedText ??
              (blockedReason ? blockedReasonLabel(blockedReason) : undefined)
            }
          >
            <Icon name={iconName} size={14} aria-hidden />
            {label}
          </Button>
        </ConfirmDialogTrigger>
      ) : null}
      <ConfirmDialogContent>
        <ConfirmDialogHeader>
          <ConfirmDialogTitle>
            {t('projects.revisionPage.actions.title', { label })}
          </ConfirmDialogTitle>
          <ConfirmDialogDescription>
            {DECISION_CONSEQUENCE[kind]}
            <br />
            <br />
            {t('projects.revisionPage.actions.outcome', {
              state: statusLabel(nextState),
            })}
            {kind === 'request_changes' && draftCommentCount > 0 ? (
              <>
                <br />
                <br />
                {t('projects.revisionPage.actions.returnDrafts', {
                  count: draftCommentCount,
                })}
              </>
            ) : null}
          </ConfirmDialogDescription>
        </ConfirmDialogHeader>
        {draftList}
        <Textarea
          className="mx-5 my-3 box-border min-h-[70px] w-[calc(100%-2.5rem)]"
          placeholder={
            kind === 'approve'
              ? t('projects.revisionPage.actions.approveNote')
              : t('projects.revisionPage.actions.otherNote')
          }
          value={note}
          onChange={(event) => setNote(event.target.value)}
          aria-label={t('projects.revisionPage.actions.noteLabel', { label })}
        />
        {error ? (
          <p role="alert" className="m-0 text-label text-danger-text">
            {error}
          </p>
        ) : null}
        <ConfirmDialogFooter>
          <ConfirmDialogCancel disabled={submitting}>
            {t('projects.revisionPage.actions.cancel')}
          </ConfirmDialogCancel>
          {/* QA-182: the action is a plain button, not a DialogClose — the
              dialog stays open for as long as the transition RPC runs, so a
              refusal is read where the action was taken. */}
          <Button variant="primary" disabled={submitting} onClick={onConfirm}>
            {submitting ? t('projects.revisionPage.actions.submitting') : label}
          </Button>
        </ConfirmDialogFooter>
      </ConfirmDialogContent>
    </ConfirmDialog>
  )
}

// ---------------------------------------------------------------------------
// Approval stepper derivation.
// ---------------------------------------------------------------------------

// react-doctor-disable-next-line react-doctor/only-export-components -- buildApprovalSteps derives the stepper from the submission and its decisions; the tests read it directly.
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
    // Approval is a decision; the record is only signed and locked once
    // someone has signed it, so that is a step of its own.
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

// react-doctor-disable-next-line react-doctor/only-export-components -- buildStepperState derives the stepper’s per-step state and is tested on its own.
export function buildStepperState(
  submission: ReviewSubmissionWire | null,
  decisions: ReviewDecisionWire[],
  userLabel: (userId: string) => string,
  { signers = [] }: { signers?: string[] } = {},
): StepperState {
  if (!submission) return {}

  // Each step names the person who did it, not whoever is looking at the page.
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
    // Approved is not signed: the last step waits until a signature exists.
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

// ---------------------------------------------------------------------------
// Inspector property row.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Error / empty states.
// ---------------------------------------------------------------------------

function PermissionDenied() {
  return (
    <div className="flex min-h-72 flex-col items-center justify-center gap-2 p-6 text-center">
      <Icon name="x" size={32} className="text-fg-muted" aria-hidden />
      <p className="text-sm font-semibold">
        {t('projects.revisionPage.permissionDenied.title')}
      </p>
      <p className="max-w-xs text-sm text-muted-foreground">
        {t('projects.revisionPage.permissionDenied.body')}
      </p>
    </div>
  )
}

function MissingRevision() {
  return (
    <div className="flex min-h-72 flex-col items-center justify-center gap-2 p-6 text-center">
      <Icon name="check" size={32} className="text-fg-muted" aria-hidden />
      <p className="text-sm font-semibold">
        {t('projects.revisionPage.missing.title')}
      </p>
      <p className="max-w-xs text-sm text-muted-foreground">
        {t('projects.revisionPage.missing.body')}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Shared error rendering for action mutations.
// ---------------------------------------------------------------------------

// react-doctor-disable-next-line react-doctor/only-export-components -- renderError turns an action failure into the page’s sentence and is used by every action control.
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

// ---------------------------------------------------------------------------
// SIGN-001 — Signature panel and dialog.
//
// Signing is offered only after a review is approved, and only to an assigned
// reviewer who has not already signed. The dialog states the signature
// meaning, the target revision identity and integrity digest, and the
// assurance level honestly — without compliance labelling. The signer must
// type their recorded name to verify current signing intent at the 'standard'
// assurance level.
// ---------------------------------------------------------------------------

/**
 * What the reader can sign right now, and why not when they cannot. The review
 * page asks this in two places (the signature panel and the next-step banner)
 * and the queries behind it are shared, so both always agree.
 */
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

  // DEC-04 / ADR-0045: a signature requires a current certification. Read the
  // signer's own attestation so the panel states the requirement instead of
  // letting the step-up refuse the password attempt opaquely.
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

  // The sign target requires the revision's checks to have passed for the
  // signed digest (SB008). Read them so the panel states the requirement
  // instead of letting the password attempt be refused opaquely.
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

// react-doctor-disable-next-line react-doctor/no-giant-component -- the signature panel keeps the meaning, the confirmation phrase and the recorded name in one dialog so they are given together.
// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- the signature panel covers signing, witnessing and the recorded-name check in one dialog.
export function SignaturePanel({
  preSign,
  submission,
  revision,
  projectId,
  signatures,
  integrityDigest,
  currentUserId,
  currentUserName,
  open,
  onOpenChange,
  approveFirst = null,
  onApprovedAndSigned,
  dialogOnly = false,
  withDialog = true,
}: {
  /** Renders only the signing dialog, opened from elsewhere (the review bar). */
  dialogOnly?: boolean
  /** False where another instance already holds the signing dialog. */
  withDialog?: boolean
  preSign?: PreSignInput | null
  submission: ReviewSubmissionWire
  revision: RevisionWire
  projectId: string | null
  signatures: SignatureWire[]
  integrityDigest: string | null
  currentUserId: string
  currentUserName: string
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Approve first, then sign, in the one dialog. `done` runs once the approval is recorded. */
  approveFirst?: { run: () => Promise<void>; done: () => void } | null
  /** Runs once an approve-and-sign has been signed, so the reader can move on. */
  onApprovedAndSigned?: () => void
}) {
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [signing, setSigning] = useState(false)
  const [witnessUserId, setWitnessUserId] = useState('')
  const [requestingWitness, setRequestingWitness] = useState(false)
  const { revisionId, search } = useWorkspaceLocation()
  const navigate = useNavigate()

  const {
    authorMaySign,
    eligibility,
    certifications,
    certificationCurrent,
    checksQuery,
    checksPassed,
    policy,
    meanings,
  } = useSigningMeanings({
    submission,
    revision,
    signatures,
    integrityDigest,
    currentUserId,
  })

  const members = useQuery({
    queryKey: ['signature-witness-candidates', submission.id],
    queryFn: () =>
      projectId
        ? fetchSignatureWitnessCandidates(reviewsDataClient, submission.id)
        : Promise.resolve([]),
    enabled: projectId !== null,
    // A background refresh keeps the list on screen instead of blanking it.
    placeholderData: keepPreviousData,
  })

  const canRequestWitness =
    signatureMeaningEnabled(policy, 'witnessed') &&
    projectId !== null &&
    eligibility.data?.writer &&
    integrityDigest &&
    ['submitted', 'approved'].includes(submission.state) &&
    revision.superseded_by_revision_id === null &&
    (submission.submitted_by_user_id === currentUserId ||
      submission.assigned_reviewer_user_ids.includes(currentUserId))

  const witnesses = members.data ?? []

  const selectedWitness = witnesses.find(
    (member) => member.user_id === witnessUserId,
  )

  const isAssignedReviewer =
    submission.assigned_reviewer_user_ids.includes(currentUserId)

  const alreadySigned = signatures.some(
    (sig) => sig.signer_user_id === currentUserId,
  )

  const canSign = meanings.length > 0
  const canApproveAndSign = meanings.includes('reviewed-and-approved')
  useRegisterShortcuts(
    useMemo(
      () =>
        reviewShortcuts({
          approveAndSign:
            canApproveAndSign && integrityDigest
              ? () => {
                  setError(null)
                  onOpenChange(true)
                }
              : undefined,
        }),
      [canApproveAndSign, integrityDigest, onOpenChange],
    ),
  )

  async function handleSigned(
    meaning: PostSubmissionSignatureMeaning,
    confirmation: string,
    password: string,
  ) {
    if (!integrityDigest) {
      setError(t('projects.revisionPage.signing.noDigest'))

      return
    }

    setSigning(true)
    setError(null)

    try {
      if (approveFirst) {
        // The decision is recorded first. If the password is then refused the
        // review stays approved and the same dialog signs on the next try.
        await approveFirst.run()
        approveFirst.done()
      }

      const proof = await requestSignatureStepUp({
        workspaceId: submission.workspace_id,
        purpose: 'sign',
        password,
        submissionId: submission.id,
        revisionDigest: integrityDigest,
        signatureMeaning: meaning,
      })

      await signRevision(reviewsDataClient, {
        submissionId: submission.id,
        signatureMeaning: meaning,
        confirmationPhrase: confirmation,
        expectedRevisionDigest: integrityDigest,
        signingToken: proof.token,
      })
      await queryClient.invalidateQueries({
        queryKey: signatureQueryKeys.forSubmission(submission.id),
      })
      await queryClient.invalidateQueries({
        queryKey: signatureQueryKeys.forRecord(submission.record_id),
      })
      await queryClient.invalidateQueries({
        queryKey: reviewWorkspaceQueryKeys.decisions(submission.id),
      })
      await queryClient.invalidateQueries({
        queryKey: reviewWorkspaceQueryKeys.submissionForRevision(revision.id),
      })
      await queryClient.invalidateQueries({
        queryKey: ['rev-006', 'review-records'],
      })
      await queryClient.invalidateQueries({
        queryKey: signatureQueryKeys.eligibility(submission.id, currentUserId),
      })
      onOpenChange(false)

      if (approveFirst) onApprovedAndSigned?.()
    } catch (err) {
      // R5-SHELL-05: when the session behind the step-up has already ended, a
      // retry can never succeed. Send the person to sign in and back to this
      // review instead of leaving an error they cannot act on.
      if (isExpiredSigningSession(err)) {
        onOpenChange(false)
        void navigate({
          to: '/sign-in',
          search: expiredSigningSignInSearch(`/review/${revisionId}`),
        })

        return
      }

      setError(renderError(err))
    } finally {
      setSigning(false)
    }
  }

  async function handleWitnessRequested() {
    if (
      !canRequestWitness ||
      !integrityDigest ||
      !selectedWitness ||
      // REV-03: a witness who cannot read this record would never see the work
      // item, so the request is refused before it is made.
      !selectedWitness.can_read_record ||
      members.isLoading ||
      members.isError
    )
      return
    setRequestingWitness(true)
    setError(null)

    try {
      await requestSignatureWitness(reviewsDataClient, {
        submissionId: submission.id,
        witnessUserId,
        expectedRevisionDigest: integrityDigest,
        dueAt: null,
      })
      await queryClient.invalidateQueries({ queryKey: ['work-items'] })
      setWitnessUserId('')
    } catch (err) {
      setError(renderError(err))
    } finally {
      setRequestingWitness(false)
    }
  }

  if (dialogOnly) {
    return canSign && ['submitted', 'approved'].includes(submission.state) ? (
      <SignatureDialog
        hideTrigger
        open={open}
        onOpenChange={(next) => {
          onOpenChange(next)

          if (next) setError(null)
        }}
        revision={revision}
        integrityDigest={integrityDigest}
        meanings={approveFirst ? ['reviewed-and-approved'] : meanings}
        approving={approveFirst !== null}
        requestedMeaning={search.signatureMeaning}
        currentUserName={currentUserName}
        signing={signing}
        error={error}
        preSign={preSign}
        cancelLabel={
          submission.state === 'approved'
            ? t('projects.revisionPage.signing.signLater')
            : undefined
        }
        onConfirm={handleSigned}
      />
    ) : null
  }

  return (
    <InspectorSection title={t('projects.revisionPage.signing.title')}>
      {signatures.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {signatures.map((sig) => (
            <li
              key={sig.id}
              className="text-label"
              title={t('projects.revisionPage.signing.signatureTooltip', {
                method: t(
                  sig.auth_method === 'demo'
                    ? 'projects.revisionPage.signing.method.demo'
                    : sig.auth_method === 'password'
                      ? 'projects.revisionPage.signing.method.password'
                      : 'projects.revisionPage.signing.method.session',
                ),
                digest: sig.revision_integrity_digest.slice(0, 12),
              })}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">
                  {sig.signer_name ??
                    t('projects.revisionPage.signing.historicalSigner', {
                      id: sig.signer_user_id.slice(0, 8),
                    })}
                  {sig.auth_method === 'demo' ? (
                    <Badge
                      variant="kind"
                      className="ml-2"
                      title={t('projects.signatures.demoSignatureTooltip')}
                    >
                      {t('projects.signatures.demoSignature')}
                    </Badge>
                  ) : null}
                </span>
                <span className="text-muted-foreground">
                  {formatNotebookDateTime(sig.signed_at, { zone: true })}
                </span>
              </div>
              <p className="mt-1 text-muted-foreground">
                {signatureMeaningLabel(sig.signature_meaning)}
              </p>
              {(() => {
                // GOV-04: does this immutable signature still attest the
                // revision being viewed? Amendments never move signatures.
                const validity = deriveSignatureApplicability({
                  signatureDigest: sig.revision_integrity_digest,
                  viewedRevisionDigest: integrityDigest,
                  viewedRevisionSupersededBy:
                    revision.superseded_by_revision_id,
                })

                const tone =
                  validity.applicability === 'current'
                    ? 'text-success-text'
                    : validity.applicability === 'superseded'
                      ? 'text-warning-text'
                      : 'text-destructive'

                return (
                  <p className={`mt-1 text-xs ${tone}`}>
                    {validity.explanation}
                  </p>
                )
              })()}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">
          {t('projects.revisionPage.signing.none')}
        </p>
      )}

      {['submitted', 'approved'].includes(submission.state) ? (
        <div className="mt-2">
          {canSign ? (
            withDialog ? (
              <SignatureDialog
                open={open}
                onOpenChange={(next) => {
                  onOpenChange(next)

                  if (next) setError(null)
                }}
                revision={revision}
                integrityDigest={integrityDigest}
                meanings={approveFirst ? ['reviewed-and-approved'] : meanings}
                approving={approveFirst !== null}
                requestedMeaning={search.signatureMeaning}
                currentUserName={currentUserName}
                signing={signing}
                error={error}
                // An approved review waits for the signature; leaving the dialog
                // is a choice to sign later, and the Inbox keeps the reminder.
                preSign={preSign}
                cancelLabel={
                  submission.state === 'approved'
                    ? t('projects.revisionPage.signing.signLater')
                    : undefined
                }
                onConfirm={handleSigned}
              />
            ) : null
          ) : certifications.isError || eligibility.isError ? (
            <p className="text-xs text-muted-foreground">
              {t('projects.revisionPage.signing.eligibilityFailed')}
            </p>
          ) : certifications.isSuccess &&
            !alreadySigned &&
            !certificationCurrent ? (
            <p className="text-xs text-warning-text">
              {rich('projects.revisionPage.certificationIsRequiredBefore', {
                link: (text) => (
                  <Link
                    to="/settings/account/signature"
                    search={{ returnTo: returnToHere() }}
                    className="underline"
                  >
                    {text}
                  </Link>
                ),
              })}
            </p>
          ) : alreadySigned ? (
            <p className="text-xs text-muted-foreground">
              {t('projects.revisionPage.signing.alreadySigned')}
            </p>
          ) : submission.submitted_by_user_id === currentUserId &&
            !authorMaySign ? (
            <p className="text-xs text-muted-foreground">
              {t('projects.revisionPage.signing.isAuthor')}
            </p>
          ) : !isAssignedReviewer ? (
            <p className="text-xs text-muted-foreground">
              {t('projects.revisionPage.signing.notAssigned')}
            </p>
          ) : !integrityDigest ? (
            <p className="text-xs text-muted-foreground">
              {t('projects.revisionPage.signing.noFingerprint')}
            </p>
          ) : revision.superseded_by_revision_id !== null ? (
            <p className="text-xs text-muted-foreground">
              {t('projects.revisionPage.signing.superseded')}
            </p>
          ) : eligibility.isSuccess && !eligibility.data.writer ? (
            <p className="text-xs text-muted-foreground">
              {t('projects.revisionPage.signing.roleCannot')}
            </p>
          ) : checksQuery.isSuccess && !checksPassed ? (
            <p className="text-xs text-muted-foreground">
              {t('projects.revisionPage.signing.checksNotPassed')}
            </p>
          ) : eligibility.isSuccess && certifications.isSuccess ? (
            // QA-184: signing has an off switch for every reason the panel can
            // withhold it, so a person never faces an unexplained gap. Both
            // lookups must be settled first, or the statement would be a guess.
            <p className="text-xs text-muted-foreground">
              {t('projects.revisionPage.signing.unavailable')}
            </p>
          ) : null}
        </div>
      ) : null}
      {canRequestWitness ? (
        <div className="mt-3 space-y-2">
          <label htmlFor="signature-witness" className="text-xs font-medium">
            {t('projects.revisionPage.signing.requestWitnessLabel')}
          </label>
          <PickerSelect
            noun="member"
            id="signature-witness"
            value={witnessUserId}
            disabled={requestingWitness || members.isLoading || members.isError}
            onChange={(id) => setWitnessUserId(id)}
            clearLabel="Choose another permitted member"
            options={witnesses.map((member) => ({
              ...personOption(
                member.user_id,
                member.name,
                member.workspace_role,
              ),
              // REV-03: the server's answer for this person, stated here so a
              // member who cannot read the record reads as not askable.
              status: member.can_read_record
                ? undefined
                : {
                    tone: 'warn' as const,
                    label: t('projects.revisionPage.label'),
                  },
            }))}
          />
          {/* QA-183: a greyed picker states why it cannot be used. */}
          {members.isError ? (
            <p className="text-xs text-muted-foreground">
              {t('projects.revisionPage.signing.witnessesFailed')}
            </p>
          ) : members.isLoading ? (
            <p className="text-xs text-muted-foreground">
              {t('projects.revisionPage.signing.witnessesLoading')}
            </p>
          ) : witnesses.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t('projects.revisionPage.signing.noWitnesses')}
            </p>
          ) : null}
          {/* REV-03: the picker states the refusal before the call, with the
              reason the server enforces — this person cannot read this record,
              so the request would be a dead end. */}
          {selectedWitness && !selectedWitness.can_read_record ? (
            <p role="alert" className="text-xs text-destructive">
              {t('projects.revisionPage.signing.witnessCannotRead', {
                name: selectedWitness.name,
              })}
            </p>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            disabled={
              !selectedWitness ||
              !selectedWitness.can_read_record ||
              requestingWitness ||
              members.isLoading ||
              members.isError
            }
            onClick={() => void handleWitnessRequested()}
          >
            {t('projects.revisionPage.signing.requestWitness')}
          </Button>
        </div>
      ) : null}
      {error && !open ? (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </InspectorSection>
  )
}

function signatureMeaningLabel(meaning: SignatureMeaning): string {
  return SIGNATURE_MEANING_LABEL[meaning]
}

// ---------------------------------------------------------------------------
// SIGN-002 — Evidence export and amendment sections.
//
// EvidenceExportSection fetches the machine-readable evidence bundle from the
// export_revision_evidence RPC and offers it as a JSON download with a stable
// filename. The bundle is deterministic (formatVersion 1) so it can be archived
// or diffed. AmendmentSection is the explicit, traceable way to begin a new
// draft from a locked record — it calls create_amendment, which records an
// 'amend' revision, supersedes the locked revision and unlocks the record.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// GOV-04 — Amendment chain. Ordered oldest-first from the authoritative
// superseded_by edges; makes "signed, then amended" legible without moving
// any signature or inventing relationships.
// ---------------------------------------------------------------------------

export function RevisionChainSection({
  revisionOptions,
  currentRevisionId,
}: {
  revisionOptions: RevisionOptionWire[]
  currentRevisionId: string
}) {
  const chain = useMemo(
    () => buildAmendmentChain(revisionOptions),
    [revisionOptions],
  )

  if (chain.length < 2) return null

  return (
    <InspectorSection title={t('projects.revisionPage.chain.title')}>
      <ol className="space-y-1">
        {chain.map((entry) => {
          const isCurrent = entry.id === currentRevisionId

          return (
            <li
              key={entry.id}
              className="flex items-center justify-between gap-2 text-xs"
            >
              <Link
                to="/review/$revisionId"
                params={{ revisionId: entry.id }}
                className="min-w-0 truncate font-mono no-underline hover:underline"
              >
                {entry.id.slice(0, 8)}
              </Link>
              <span className="truncate text-muted-foreground">
                {entry.reason}
              </span>
              <span className="shrink-0 text-muted-foreground">
                {formatDate(entry.createdAt)}
              </span>
              {isCurrent ? (
                <Badge variant="kind" className="h-4 shrink-0 px-1 text-[10px]">
                  {t('projects.revisionPage.chain.viewed')}
                </Badge>
              ) : null}
            </li>
          )
        })}
      </ol>
      <p className="mt-1 text-xs text-muted-foreground">
        {t('projects.revisionPage.chain.note')}
      </p>
    </InspectorSection>
  )
}

function EvidenceExportSection({ revisionId }: { revisionId: string }) {
  return (
    <InspectorSection title={t('projects.revisionPage.evidenceExport.title')}>
      <p className="mb-2 text-xs text-muted-foreground">
        {t('projects.revisionPage.evidenceExport.body')}
      </p>
      <Button
        variant="secondary"
        nativeButton={false}
        className="w-full"
        render={
          // react-doctor-disable-next-line react-doctor/anchor-has-content -- Button forwards its download label to this anchor through Base UI’s render prop.
          <a href={`/api/export/revision/${revisionId}/package`} />
        }
      >
        <Icon name="download" className="size-3.5 shrink-0" aria-hidden />
        {t('projects.revisionPage.evidenceExport.download')}
      </Button>
    </InspectorSection>
  )
}

/** SIGN-002: begin an amendment from a locked record. Exported for tests. */
export function AmendmentSection({
  recordId,
  onAfterAmendment,
}: {
  recordId: string
  onAfterAmendment: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)

  const [result, setResult] = useState<{
    revisionId: string
    unlockedAt: string
  } | null>(null)

  if (result) {
    return (
      <section
        role="status"
        className="rounded-md border border-success bg-success-wash p-2 text-xs text-success-text"
      >
        <Icon
          name="check"
          className="mr-1 inline size-3 align-text-bottom"
          aria-hidden
        />
        {rich('projects.revisionPage.amendment.started', {
          id: (
            <span className="font-mono">{result.revisionId.slice(0, 8)}</span>
          ),
        })}
      </section>
    )
  }

  return (
    <InspectorSection title={t('projects.revisionPage.amendment.title')}>
      <p className="mb-2 text-xs text-muted-foreground">
        {t('projects.revisionPage.amendment.locked')}
      </p>
      <Button
        variant="secondary"
        className="w-full"
        onClick={() => setOpen(true)}
      >
        <Icon name="check" size={14} aria-hidden />
        {t('projects.revisionPage.amendment.start')}
      </Button>
      <AmendNotebookDialog
        open={open}
        onOpenChange={setOpen}
        recordId={recordId}
        onAmended={async (amended) => {
          setResult({
            revisionId: amended.revisionId,
            unlockedAt: amended.unlockedAt,
          })
          await onAfterAmendment()
        }}
      />
    </InspectorSection>
  )
}
