import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'

import { rich, t } from '#/copy'

import { CollaborationRoom } from '#/components/collaboration/collaboration-room'
import { PresenceStack } from '#/components/collaboration/presence-avatars'
import { RecordHistoryTimeline } from '#/components/audit'
import { CommentPanel } from '#/components/comments'
import {
  commentsQueryKeys,
  fetchCommentsForRecord,
  groupCommentsIntoThreads,
  threadState,
} from '#/lib/comments-data'
import type { CommentWire } from '#/lib/comments-data'
import { returnWithCommentsLabel } from '#/lib/review-comment-drafts'
import type {
  ReviewCommentDraft,
  ReviewCommentDrafts,
  useReviewCommentDrafts,
} from '#/lib/review-comment-drafts'

import type { CanonicalRevisionEnvelope } from '#/lib/revision-diff'
import type { PreSignInput } from '#/components/review/pre-sign-summary'
import { RevisionDocumentReview } from '#/components/review'
import { SuggestEditComposer } from '#/components/review/suggest-edit-composer'
import { SuggestionBody } from '#/components/comments/suggestion-body'
import { ReviewBar } from '#/components/review/review-bar'
import type { ReviewChecksState } from '#/components/review/review-bar'
import type { checkFindings } from '#/lib/review-check-findings'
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
import { TitleLoading } from '#/components/ui/title-loading'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import { personOption } from '#/components/record-picker/entity-options'
import { Textarea } from '#/components/ui/textarea'
import { AmendNotebookDialog } from '#/components/notebook/amend-notebook-dialog'
import { reviewQueryKeys, reviewsDataClient } from '#/lib/reviews'
import { formatDate, formatNotebookDateTime } from '#/lib/notebook-data'
import {
  blockedReasonLabel,
  DECISION_CONSEQUENCE,
  DECISION_NEXT_STATE,
  reviewWorkspaceQueryKeys,
} from '#/lib/review-workspace'
import type {
  deriveReviewActionPermission,
  ReviewBlockedReason,
  ReviewDecisionInput,
  ReviewDecisionKind,
  ReviewDecisionWire,
  RevisionOptionWire,
} from '#/lib/review-workspace'
import type { ReviewSubmissionWire } from '#/lib/reviews'
import type { RevisionWire } from '#/lib/notebook-data'
import {
  signatureMeaningEnabled,
  fetchSignatureWitnessCandidates,
  signatureQueryKeys,
  SIGNATURE_MEANING_LABEL,
  signRevision,
  requestSignatureWitness,
  requestSignatureStepUp,
  expiredSigningSignInSearch,
  isExpiredSigningSession,
} from '#/lib/signatures'
import { Notice } from '#/components/ui/alert'
import type { useSignaturePolicy } from '#/lib/use-signature-policy'
import type { useOpenNextReview } from '#/lib/review-queue'
import type { useApproveAndSign } from './-use-approve-and-sign'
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
import { sign002QueryKeys } from '#/lib/sign-002'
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
import type { reviewNextStep } from '#/lib/review-next-step'
import { ReviewNextStepPanel } from '#/components/review/review-next-step'

import {
  useReviewWorkspaceState,
  useSigningMeanings,
} from './-review-workspace-state'
import {
  buildApprovalSteps,
  buildStepperState,
  certificationGateReason,
  checksGateReason,
  commentTargetLabel,
  renderError,
  statusLabel,
  useWorkspaceLocation,
} from './-revision-page-helpers'
import type { ReviewCommentTarget } from './-revision-page-helpers'
import type { WorkspaceSearch } from './-workspace-search'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { Field } from '#/components/ui/input'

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

function RouteShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {children}
    </div>
  )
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

export function ReviewWorkspaceRoute({
  room,
}: {
  room?: ComponentType<{ roomId: string | null; children: ReactNode }>
} = {}) {
  return <ReviewWorkspace room={room} />
}

function ReviewWorkspace({
  room,
}: {
  room?: ComponentType<{ roomId: string | null; children: ReactNode }>
}) {
  const state = useReviewWorkspaceState()

  const {
    revisionId,
    search,
    currentUserId,
    currentUserName,
    commentsPanelRef,
    commentAnchor,
    setCommentSelection,
    marks,
    setMarks,
    detailsOpen,
    setDetailsOpen,
    historyOpen,
    setHistoryOpen,
    requestChangesAsk,
    setRequestChangesAsk,
    collaborationRoomId,
    revision,
    submission,
    record,
    project,
    permission,
    revisionOptions,
    effectiveComparisonId,
    decisions,
    signatures,
    commentsQuery,
    timelineQuery,
    integrityDigest,
    commentDrafts,
    openCommentCount,
    returnedByName,
    latestReturn,
    permissionDenied,
    loading,
    headerLifecycle,
    authorName,
    round,
    comparableOptions,
    canComment,
    checksGate,
    checksState,
    shownFindings,
    hasMargin,
    nextStep,
    beforeEnvelope,
    afterEnvelope,
    preSign,
    handleStayOnPage,
    navigateComparison,
    startComment,
    afterDecision,
    approvedAwaitingSignature,
    signRequested,
    approveAndSign,
    openSigning,
    signingOpen,
    openNextReview,
    queryClient,
    isLocked,
    recordId,
  } = state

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
      [commentsPanelRef],
    ),
  )

  const Room = room ?? CollaborationRoom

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

  const menuItems = (
    <ReviewMenuItems
      comparableOptions={comparableOptions}
      effectiveComparisonId={effectiveComparisonId}
      canComment={canComment}
      revision={revision}
      recordId={recordId}
      onCompare={navigateComparison}
      onComment={() => startComment({ targetKind: 'revision', target: {} })}
      onDetails={() => setDetailsOpen(true)}
      onHistory={() => setHistoryOpen(true)}
    />
  )

  const draftList = <ReviewDraftList drafts={commentDrafts.drafts} />

  const actions =
    submission && permission ? (
      <ReviewBarActions
        approvedAwaitingSignature={approvedAwaitingSignature}
        signRequested={signRequested}
        onSigning={openSigning}
        menuItems={menuItems}
        draftList={draftList}
        submission={submission}
        permission={permission}
        integrityDigest={integrityDigest}
        draftCommentCount={commentDrafts.count}
        approveBlockedReason={
          checksGateReason(checksGate) ??
          certificationGateReason({
            loaded: state.signing.certifications.isSuccess,
            certified: state.signing.certificationCurrent,
          })
        }
        onApproveAndSign={approveAndSign.onApproveAndSign}
        openDecision={search.decide}
        openRequest={requestChangesAsk}
        onAfterDecision={afterDecision}
      />
    ) : null

  const renderBlockNote = (blockId: string) => (
    <BlockFindingsNote
      blockId={blockId}
      findings={shownFindings}
      canRequest={
        permission?.canReview === true && submission?.state === 'submitted'
      }
      onRequest={(text) => {
        commentDrafts.addDraft({
          targetKind: 'block',
          target: { blockId },
          body: text,
        })
        setRequestChangesAsk((count) => count + 1)
      }}
    />
  )

  const unplacedFindings = shownFindings.filter(
    (finding) =>
      finding.blockId === null ||
      !afterEnvelope?.sheetEvidence?.some(
        (evidence) => evidence.blockId === finding.blockId,
      ),
  )

  return (
    <Room roomId={collaborationRoomId}>
      <RouteShell>
        <div className="flex h-full min-w-0 flex-1 flex-col">
          <ReviewWorkspaceBar
            loading={loading}
            record={record}
            authorName={authorName}
            round={round}
            checksState={checksState}
            shownFindings={shownFindings}
            marks={marks}
            setMarks={setMarks}
            effectiveComparisonId={effectiveComparisonId}
            commentDrafts={commentDrafts}
            actions={actions}
            submission={submission}
            revision={revision}
            project={project}
            permission={permission}
            isLocked={isLocked}
            recordId={recordId}
          />

          <ReviewWorkspaceBody
            submission={submission}
            permission={permission}
            nextStep={nextStep}
            openCommentCount={openCommentCount}
            returnedByName={returnedByName}
            latestReturn={latestReturn}
            recordId={recordId}
            onStayOnPage={handleStayOnPage}
            commentsQuery={commentsQuery}
            unplacedFindings={unplacedFindings}
            commentDrafts={commentDrafts}
            setRequestChangesAsk={setRequestChangesAsk}
            beforeEnvelope={beforeEnvelope}
            afterEnvelope={afterEnvelope}
            revisionOptions={revisionOptions}
            revisionId={revisionId}
            effectiveComparisonId={effectiveComparisonId}
            marks={marks}
            search={search}
            canComment={canComment}
            startComment={startComment}
            renderBlockNote={renderBlockNote}
            hasMargin={hasMargin}
            revision={revision}
            currentUserId={currentUserId}
            currentUserName={currentUserName}
            commentsPanelRef={commentsPanelRef}
            commentAnchor={commentAnchor}
            setCommentSelection={setCommentSelection}
          />

          <ReviewWorkspaceOverlays
            submission={submission}
            revision={revision}
            preSign={preSign}
            record={record}
            signatures={signatures}
            integrityDigest={integrityDigest}
            currentUserId={currentUserId}
            currentUserName={currentUserName}
            signingOpen={signingOpen}
            approveAndSign={approveAndSign}
            openNextReview={openNextReview}
            revisionId={revisionId}
            detailsOpen={detailsOpen}
            setDetailsOpen={setDetailsOpen}
            historyOpen={historyOpen}
            setHistoryOpen={setHistoryOpen}
            timelineQuery={timelineQuery}
            decisions={decisions}
            revisionOptions={revisionOptions}
            headerLifecycle={headerLifecycle}
            loading={loading}
            isLocked={isLocked}
            recordId={recordId}
            queryClient={queryClient}
          />
        </div>
      </RouteShell>
    </Room>
  )
}

function ReviewWorkspaceBar({
  record,
  authorName,
  round,
  checksState,
  shownFindings,
  marks,
  setMarks,
  effectiveComparisonId,
  commentDrafts,
  actions,
  submission,
  revision,
  project,
  permission,
  isLocked,
  recordId,
  loading,
}: {
  record: {
    title?: string
    identifier?: string
    locked_at?: string | null
    locked_by_revision_id?: string | null
  } | null
  authorName: string | null
  round: number
  checksState: ReviewChecksState
  shownFindings: ReturnType<typeof checkFindings>
  marks: boolean
  setMarks: (marks: boolean) => void
  effectiveComparisonId: string | null
  commentDrafts: ReturnType<typeof useReviewCommentDrafts>
  actions: ReactNode
  submission: ReviewSubmissionWire | null
  revision: RevisionWire | null
  project: { title?: string } | undefined
  permission: ReturnType<typeof deriveReviewActionPermission> | null
  isLocked: boolean
  recordId: string | null
  loading: boolean
}) {
  return (
    <>
      <ReviewBar
        title={
          record || !loading ? (
            record?.title || t('projects.revisionPage.header.untitled')
          ) : (
            <TitleLoading label={t('common.states.loading')} />
          )
        }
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
    </>
  )
}

function ReviewWorkspaceBody({
  submission,
  permission,
  nextStep,
  openCommentCount,
  returnedByName,
  latestReturn,
  recordId,
  onStayOnPage,
  commentsQuery,
  unplacedFindings,
  commentDrafts,
  setRequestChangesAsk,
  beforeEnvelope,
  afterEnvelope,
  revisionOptions,
  revisionId,
  effectiveComparisonId,
  marks,
  search,
  canComment,
  startComment,
  renderBlockNote,
  hasMargin,
  revision,
  currentUserId,
  currentUserName,
  commentsPanelRef,
  commentAnchor,
  setCommentSelection,
}: {
  submission: ReviewSubmissionWire | null
  permission: ReturnType<typeof deriveReviewActionPermission> | null
  nextStep: ReturnType<typeof reviewNextStep>
  openCommentCount: number
  returnedByName: string | null
  latestReturn: ReviewDecisionWire | null
  recordId: string | null
  onStayOnPage: (patch: Partial<WorkspaceSearch>) => void
  commentsQuery: ReturnType<typeof useReviewWorkspaceState>['commentsQuery']
  unplacedFindings: ReturnType<typeof checkFindings>
  commentDrafts: ReturnType<typeof useReviewCommentDrafts>
  setRequestChangesAsk: React.Dispatch<React.SetStateAction<number>>
  beforeEnvelope: CanonicalRevisionEnvelope | null
  afterEnvelope: CanonicalRevisionEnvelope | null
  revisionOptions: RevisionOptionWire[]
  revisionId: string
  effectiveComparisonId: string | null
  marks: boolean
  search: WorkspaceSearch
  canComment: boolean
  startComment: (target: ReviewCommentTarget) => void
  renderBlockNote: (blockId: string) => ReactNode
  hasMargin: boolean
  revision: RevisionWire | null
  currentUserId: string
  currentUserName: string
  commentsPanelRef: React.RefObject<HTMLDivElement | null>
  commentAnchor: ReviewCommentTarget | null
  setCommentSelection: (
    value: { revisionId: string; anchor: ReviewCommentTarget } | null,
  ) => void
}) {
  return (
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

              onStayOnPage({ commentId: firstOpen?.root.id })
            }}
          />
        ) : null}

        {unplacedFindings.length > 0 ? (
          <div className="flex flex-col gap-1.5" data-check-finding="record">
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
            onOpenComment={(commentId) => onStayOnPage({ commentId })}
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
              permission?.canReview === true && submission.state === 'submitted'
            }
          />
        ) : null}
      </div>
    </div>
  )
}

function ReviewWorkspaceOverlays({
  submission,
  revision,
  preSign,
  record,
  signatures,
  integrityDigest,
  currentUserId,
  currentUserName,
  signingOpen,
  approveAndSign,
  openNextReview,
  revisionId,
  detailsOpen,
  setDetailsOpen,
  historyOpen,
  setHistoryOpen,
  timelineQuery,
  decisions,
  revisionOptions,
  headerLifecycle,
  loading,
  isLocked,
  recordId,
  queryClient,
}: {
  submission: ReviewSubmissionWire | null
  revision: RevisionWire | null
  preSign: PreSignInput | null
  record: { project_id?: string | null; identifier?: string } | null
  signatures: SignatureWire[]
  integrityDigest: string | null
  currentUserId: string
  currentUserName: string
  signingOpen: boolean
  approveAndSign: ReturnType<typeof useApproveAndSign>
  openNextReview: ReturnType<typeof useOpenNextReview>
  revisionId: string
  detailsOpen: boolean
  setDetailsOpen: (open: boolean) => void
  historyOpen: boolean
  setHistoryOpen: (open: boolean) => void
  timelineQuery: ReturnType<typeof useReviewWorkspaceState>['timelineQuery']
  decisions: ReviewDecisionWire[]
  revisionOptions: RevisionOptionWire[]
  headerLifecycle: ReturnType<typeof deriveReviewLifecycle>
  loading: boolean
  isLocked: boolean
  recordId: string | null
  queryClient: ReturnType<typeof useQueryClient>
}) {
  return (
    <>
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
              refreshing={timelineQuery.isFetching && !timelineQuery.isLoading}
            />
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}

function ReviewMenuItems({
  comparableOptions,
  effectiveComparisonId,
  canComment,
  revision,
  recordId,
  onCompare,
  onComment,
  onDetails,
  onHistory,
}: {
  comparableOptions: RevisionOptionWire[]
  effectiveComparisonId: string | null
  canComment: boolean
  revision: RevisionWire | null
  recordId: string | null
  onCompare: (id: string | null) => void
  onComment: () => void
  onDetails: () => void
  onHistory: () => void
}) {
  return (
    <>
      {comparableOptions.length > 0 ? (
        <>
          <DropdownMenuGroup>
            <DropdownMenuLabel>
              {t('projects.reviewRoom.menu.compareWith')}
            </DropdownMenuLabel>
            <DropdownMenuItem
              hint={effectiveComparisonId === null ? '✓' : undefined}
              onClick={() => onCompare(null)}
            >
              {t('projects.reviewRoom.menu.noEarlier')}
            </DropdownMenuItem>
            {comparableOptions.map((option) => (
              <DropdownMenuItem
                key={option.id}
                hint={effectiveComparisonId === option.id ? '✓' : undefined}
                onClick={() => onCompare(option.id)}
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
        <DropdownMenuItem icon="comment" onClick={onComment}>
          {t('projects.reviewRoom.commentOnWhole')}
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem icon="info" onClick={onDetails}>
        {t('projects.reviewRoom.menu.details')}
      </DropdownMenuItem>
      <DropdownMenuItem icon="clock" onClick={onHistory}>
        {t('projects.reviewRoom.menu.history')}
      </DropdownMenuItem>
      {revision ? (
        <DropdownMenuLinkItem
          icon="download"
          render={
            <a
              href={`/api/export/revision/${revision.id}/package`}
              aria-label={t('projects.reviewRoom.menu.evidence')}
            />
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
}

function ReviewDraftList({ drafts }: { drafts: ReviewCommentDraft[] }) {
  if (drafts.length === 0) return null

  return (
    <div className="mx-5 mt-1 flex flex-col gap-2 text-label">
      <p className="m-0 font-medium text-fg-muted">
        {t('projects.reviewRoom.goesWithIt')}
      </p>
      <ul className="m-0 flex max-h-40 list-none flex-col gap-1.5 overflow-y-auto p-0">
        {drafts.map((draft) => (
          <Card
            render={<li />}
            tone="muted"
            padding="sm"
            key={draft.id}
            className="flex flex-col gap-0.5 "
          >
            <span className="line-clamp-2 text-fg">{draft.body}</span>
            <span className="text-fg-muted">{commentTargetLabel(draft)}</span>
          </Card>
        ))}
      </ul>
    </div>
  )
}

function ReviewBarActions({
  approvedAwaitingSignature,
  signRequested,
  onSigning,
  menuItems,
  draftList,
  submission,
  permission,
  integrityDigest,
  draftCommentCount,
  approveBlockedReason,
  onApproveAndSign,
  openDecision,
  openRequest,
  onAfterDecision,
}: {
  approvedAwaitingSignature: boolean
  signRequested: boolean
  onSigning: () => void
  menuItems: ReactNode
  draftList: ReactNode
  submission: ReviewSubmissionWire
  permission: ReturnType<typeof deriveReviewActionPermission>
  integrityDigest: string | null
  draftCommentCount: number
  approveBlockedReason: string | null
  onApproveAndSign: (() => void) | undefined
  openDecision?: ReviewDecisionKind
  openRequest: number
  onAfterDecision: (
    kind: ReviewDecisionKind,
    input: ReviewDecisionInput,
  ) => Promise<void>
}) {
  return (
    <>
      {approvedAwaitingSignature ? (
        <Button variant="primary" onClick={onSigning}>
          <Icon name="edit" size={14} aria-hidden />
          {t('projects.revisionPage.signing.signNow')}
        </Button>
      ) : signRequested ? (
        <Button variant="primary" onClick={onSigning}>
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
        draftCommentCount={draftCommentCount}
        approveBlockedReason={approveBlockedReason}
        onApprovedForSigning={onSigning}
        onApproveAndSign={onApproveAndSign}
        openDecision={openDecision}
        openRequest={openRequest}
        onAfterDecision={onAfterDecision}
      />
    </>
  )
}

function BlockFindingsNote({
  blockId,
  findings,
  canRequest,
  onRequest,
}: {
  blockId: string
  findings: ReturnType<typeof checkFindings>
  canRequest: boolean
  onRequest: (text: string) => void
}) {
  const here = findings.filter((finding) => finding.blockId === blockId)

  if (here.length === 0) return null

  return (
    <div className="mt-2 flex flex-col gap-1.5" data-check-finding={blockId}>
      {here.map((finding) => (
        <FindingNote
          key={finding.id}
          text={finding.text}
          onRequest={canRequest ? () => onRequest(finding.text) : undefined}
        />
      ))}
    </div>
  )
}

function HeaderMeta({
  lifecycle,
  projectTitle,
  record,
  recordId,
}: {
  lifecycle: ReturnType<typeof deriveReviewLifecycle>
  projectTitle: string | null
  record: { identifier?: string; kind?: string } | null
  recordId?: string | null
}) {
  return (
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
            kind={record.kind === 'experiment' ? 'experiment' : 'record'}
            id={recordId}
            identifier={record.identifier}
          />
        </span>
      ) : null}
    </>
  )
}

function HeaderActions({
  recordId,
  revision,
}: {
  recordId?: string | null
  revision: RevisionWire | null
}) {
  return (
    <>
      <PresenceStack className="justify-end" />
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
  )
}

function LockNotice({
  lockedByRevisionId,
  lockedAt,
}: {
  lockedByRevisionId: string | null
  lockedAt: string | null
}) {
  return (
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
  )
}

function WorkspaceNotices({
  state,
  isSuperseded,
  isLocked,
  submission,
  noPermission,
  lockedByRevisionId,
  lockedAt,
}: {
  state: string | null
  isSuperseded: boolean
  isLocked: boolean
  submission: ReviewSubmissionWire | null
  noPermission: boolean
  lockedByRevisionId: string | null
  lockedAt: string | null
}) {
  const lockedOut = isLocked && !submission

  // Returned, rejected and withdrawn reviews each have their own next-step
  // panel below, so a second generic notice would only repeat it.
  const inactive =
    state &&
    !['submitted', 'approved', 'returned', 'rejected', 'withdrawn'].includes(
      state,
    ) &&
    !isSuperseded

  if (!lockedOut && !isSuperseded && !inactive && !noPermission) return null

  return (
    <div className="space-y-2 px-4 pt-3 md:px-6">
      {lockedOut ? (
        <LockNotice
          lockedByRevisionId={lockedByRevisionId}
          lockedAt={lockedAt}
        />
      ) : null}
      {isSuperseded ? (
        <Notice tone="warn" role="status">
          {t('projects.revisionPage.header.superseded')}
        </Notice>
      ) : null}
      {inactive ? (
        <Notice role="status">
          {t('projects.revisionPage.header.inactive', {
            state: statusLabel(state).toLowerCase(),
          })}
        </Notice>
      ) : null}
      {noPermission ? (
        <Notice
          icon={false}
          role="status"
          className="text-caption text-fg-muted"
        >
          {t('projects.revisionPage.header.noPermission')}
        </Notice>
      ) : null}
    </div>
  )
}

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

  embedded?: boolean
  submission: ReviewSubmissionWire | null
  record: { identifier?: string; title?: string; kind?: string } | null
  projectTitle: string | null
  revision: RevisionWire | null
  permission: ReturnType<typeof deriveReviewActionPermission> | null
  isLocked: boolean
  lockedAt: string | null
  lockedByRevisionId: string | null

  recordId?: string | null
}) {
  const isSuperseded =
    revision?.superseded_by_revision_id !== null && revision !== null

  const state = submission?.state ?? null

  const lifecycle = deriveReviewLifecycle({
    submissionState: state,
    lockedAt: lockedAt,
    lockedByRevisionId: lockedByRevisionId,
    viewedRevisionId: revision?.id ?? null,
    supersededByRevisionId: revision?.superseded_by_revision_id ?? null,
  })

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
          title={
            record
              ? record.title || t('projects.revisionPage.header.untitled')
              : ''
          }
          meta={
            <HeaderMeta
              lifecycle={lifecycle}
              projectTitle={projectTitle}
              record={record}
              recordId={recordId}
            />
          }
          actions={<HeaderActions recordId={recordId} revision={revision} />}
          tabs={tabs}
        />
      )}
      <WorkspaceNotices
        state={state}
        isSuperseded={isSuperseded}
        isLocked={isLocked}
        submission={submission}
        noPermission={Boolean(noPermission)}
        lockedByRevisionId={lockedByRevisionId}
        lockedAt={lockedAt}
      />
    </>
  )
}

export function ReturnedCommentsBanner({
  openCommentCount,
  returnedByName,
  returnedAt,
  recordId,
  onGoToComment,
}: {
  openCommentCount: number

  returnedByName: string | null
  returnedAt: string | null
  recordId: string | null
  onGoToComment: () => void
}) {
  return (
    <Notice
      role="status"
      tone="warn"
      icon="arrowLeft"
      className="text-caption text-warning-text"
      action={
        <>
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
                className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-caption font-medium text-primary-foreground no-underline hover:bg-primary/90"
              >
                {t('projects.revisionPage.returned.resubmit')}
              </Link>
            )
          ) : null}
        </>
      }
    >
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
    </Notice>
  )
}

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
    <Card render={<li />} padding="none" className="p-2 text-caption">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="font-medium text-fg">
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
          <Textarea
            rows={3}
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
        <p className="leading-5 text-fg">
          <SuggestionBody body={draft.body} />
        </p>
      )}
    </Card>
  )
}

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
    <Card
      render={<section />}
      tone="muted"
      aria-label={t('projects.revisionPage.drafts.title')}
      className="mb-3 border-dashed"
    >
      <SectionHeading
        as="h3"
        level="small"
        className="mb-2 flex flex-wrap items-center gap-2"
      >
        <Badge variant="chg">
          {t('projects.revisionPage.drafts.count', { count })}
        </Badge>
        <span className="text-caption font-normal text-fg-muted">
          {t('projects.revisionPage.drafts.private', {
            action: returnWithCommentsLabel(count).toLowerCase(),
          })}
        </span>
      </SectionHeading>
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
    </Card>
  )
}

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

  onOpenComment?: (commentId: string) => void
  recordId: string | null

  revisionComments: CommentWire[]
  focusCommentId?: string
  renderBlockNote?: (blockId: string) => ReactNode
}) {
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
          <p className="m-0 min-w-0 text-caption text-fg-muted">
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

                onCancelAnchor()

                return added
              }
            : undefined
        }
      />
    </aside>
  )
}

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

  revisionOptions: RevisionOptionWire[]
}) {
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
      <div className="p-3 text-prose text-fg-muted">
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

export function ActionButtons(props: Parameters<typeof ActionButtonsState>[0]) {
  return <ActionButtonsState key={props.openRequest ?? 0} {...props} />
}

function ActionButtonsState({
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
  openRequest?: number

  layout?: 'panel' | 'bar'

  menuItems?: ReactNode

  draftList?: ReactNode
  submission: ReviewSubmissionWire
  permission: ReturnType<typeof deriveReviewActionPermission>
  integrityDigest: string | null

  draftCommentCount?: number

  approveBlockedReason?: string | null
  onAfterDecision: (
    kind: ReviewDecisionKind,
    input: ReviewDecisionInput,
  ) => Promise<void>
  onApprovedForSigning?: () => void

  onApproveAndSign?: () => void

  openDecision?: ReviewDecisionKind
}) {
  const [note, setNote] = useState('')

  const [pendingKind, setPendingKind] = useState<ReviewDecisionKind | null>(
    openRequest > 0 ? 'request_changes' : null,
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
      <p className="text-center text-caption text-fg-muted">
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
        expectedRevisionDigest: integrityDigest ?? '',
      })
      setPendingKind(null)
      setNote('')

      if (kind === 'approve') onApprovedForSigning?.()
    } catch (err) {
      setError(renderError(err))
    } finally {
      setSubmittingKind(null)
    }
  }

  const reviewActions: ReviewAction[] = [
    {
      kind: 'approve',
      label: t('projects.revisionPage.actions.approve'),
      variant: 'default',
      icon: 'check',
    },
    {
      kind: 'request_changes',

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

  if (layout === 'bar')
    return (
      <ActionButtonsBar
        permission={permission}
        approveBlockedReason={approveBlockedReason}
        onApproveAndSign={onApproveAndSign}
        menuItems={menuItems}
        draftCommentCount={draftCommentCount}
        draftList={draftList}
        note={note}
        setNote={setNote}
        pendingKind={pendingKind}
        setPendingKind={setPendingKind}
        submittingKind={submittingKind}
        error={error}
        setError={setError}
        confirm={confirm}
      />
    )

  return (
    <ActionButtonsPanel
      reviewActions={reviewActions}
      permission={permission}
      approveBlockedReason={approveBlockedReason}
      onApproveAndSign={onApproveAndSign}
      draftCommentCount={draftCommentCount}
      note={note}
      setNote={setNote}
      pendingKind={pendingKind}
      setPendingKind={setPendingKind}
      submittingKind={submittingKind}
      error={error}
      setError={setError}
      confirm={confirm}
    />
  )
}

type ReviewAction = {
  kind: ReviewDecisionKind
  label: string
  variant: 'default' | 'secondary' | 'danger'
  icon: IconName
}

type DecisionStateProps = {
  note: string
  setNote: (note: string) => void
  pendingKind: ReviewDecisionKind | null
  setPendingKind: (kind: ReviewDecisionKind | null) => void
  submittingKind: ReviewDecisionKind | null
  error: string | null
  setError: (error: string | null) => void
  confirm: () => void
}

function ActionButtonsBar({
  permission,
  approveBlockedReason,
  onApproveAndSign,
  menuItems,
  draftCommentCount,
  draftList,
  note,
  setNote,
  pendingKind,
  setPendingKind,
  submittingKind,
  error,
  setError,
  confirm,
}: DecisionStateProps & {
  permission: ReturnType<typeof deriveReviewActionPermission>
  approveBlockedReason: string | null
  onApproveAndSign: (() => void) | undefined
  menuItems: ReactNode
  draftCommentCount: number
  draftList: ReactNode
}) {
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

function ActionButtonsPanel({
  reviewActions,
  permission,
  approveBlockedReason,
  onApproveAndSign,
  draftCommentCount,
  note,
  setNote,
  pendingKind,
  setPendingKind,
  submittingKind,
  error,
  setError,
  confirm,
}: DecisionStateProps & {
  reviewActions: ReviewAction[]
  permission: ReturnType<typeof deriveReviewActionPermission>
  approveBlockedReason: string | null
  onApproveAndSign: (() => void) | undefined
  draftCommentCount: number
}) {
  return (
    <div className="space-y-2">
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
        <p className="m-0 text-caption text-fg-muted" role="status">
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
  trigger?: boolean

  draftList?: ReactNode
  kind: ReviewDecisionKind
  label: string
  variant: 'default' | 'secondary' | 'danger'
  icon: IconName
  disabled: boolean
  blockedReason?: ReviewBlockedReason

  blockedText?: string

  draftCommentCount?: number

  wide?: boolean
  note: string
  setNote: (value: string) => void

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
          <p
            role="alert"
            className="mx-5 mt-0 mb-3 text-label text-danger-text"
          >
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

function PermissionDenied() {
  return (
    <div className="flex min-h-72 flex-col items-center justify-center gap-2 p-6 text-center">
      <Icon name="x" size={32} className="text-fg-muted" aria-hidden />
      <p className="text-heading">
        {t('projects.revisionPage.permissionDenied.title')}
      </p>
      <p className="max-w-xs text-prose text-fg-muted">
        {t('projects.revisionPage.permissionDenied.body')}
      </p>
    </div>
  )
}

function MissingRevision() {
  return (
    <div className="flex min-h-72 flex-col items-center justify-center gap-2 p-6 text-center">
      <Icon name="check" size={32} className="text-fg-muted" aria-hidden />
      <p className="text-heading">{t('projects.revisionPage.missing.title')}</p>
      <p className="max-w-xs text-prose text-fg-muted">
        {t('projects.revisionPage.missing.body')}
      </p>
    </div>
  )
}

type SigningState = ReturnType<typeof useSigningMeanings>

function useWitnessCandidates(submissionId: string, projectId: string | null) {
  return useQuery({
    queryKey: ['signature-witness-candidates', submissionId],
    queryFn: () =>
      projectId
        ? fetchSignatureWitnessCandidates(reviewsDataClient, submissionId)
        : Promise.resolve([]),
    enabled: projectId !== null,

    placeholderData: keepPreviousData,
  })
}

function SignatureRow({
  signature,
  integrityDigest,
  revision,
}: {
  signature: SignatureWire
  integrityDigest: string | null
  revision: RevisionWire
}) {
  const validity = deriveSignatureApplicability({
    signatureDigest: signature.revision_integrity_digest,
    viewedRevisionDigest: integrityDigest,
    viewedRevisionSupersededBy: revision.superseded_by_revision_id,
  })

  const tone =
    validity.applicability === 'current'
      ? 'text-success-text'
      : validity.applicability === 'superseded'
        ? 'text-warning-text'
        : 'text-destructive'

  return (
    <li
      className="text-label"
      title={t('projects.revisionPage.signing.signatureTooltip', {
        method: t(
          signature.auth_method === 'demo'
            ? 'projects.revisionPage.signing.method.demo'
            : signature.auth_method === 'password'
              ? 'projects.revisionPage.signing.method.password'
              : 'projects.revisionPage.signing.method.session',
        ),
        digest: signature.revision_integrity_digest.slice(0, 12),
      })}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-fg">
          {signature.signer_name ??
            t('projects.revisionPage.signing.historicalSigner', {
              id: signature.signer_user_id.slice(0, 8),
            })}
          {signature.auth_method === 'demo' ? (
            <Badge
              variant="kind"
              className="ml-2"
              title={t('projects.signatures.demoSignatureTooltip')}
            >
              {t('projects.signatures.demoSignature')}
            </Badge>
          ) : null}
        </span>
        <span className="text-fg-muted">
          {formatNotebookDateTime(signature.signed_at, { zone: true })}
        </span>
      </div>
      <p className="mt-1 text-fg-muted">
        {signatureMeaningLabel(signature.signature_meaning)}
      </p>
      <p className={`mt-1 text-caption ${tone}`}>{validity.explanation}</p>
    </li>
  )
}

function SignatureList({
  signatures,
  integrityDigest,
  revision,
}: {
  signatures: SignatureWire[]
  integrityDigest: string | null
  revision: RevisionWire
}) {
  if (signatures.length === 0) {
    return (
      <p className="text-caption text-fg-muted">
        {t('projects.revisionPage.signing.none')}
      </p>
    )
  }

  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {signatures.map((signature) => (
        <SignatureRow
          key={signature.id}
          signature={signature}
          integrityDigest={integrityDigest}
          revision={revision}
        />
      ))}
    </ul>
  )
}

function isPostSubmissionMeaning(
  meaning: SignatureMeaning,
): meaning is PostSubmissionSignatureMeaning {
  return (
    meaning === 'reviewed' ||
    meaning === 'reviewed-and-approved' ||
    meaning === 'witnessed'
  )
}

function SignatureSigningDialog({
  hideTrigger = false,
  open,
  onOpenChange,
  submission,
  revision,
  integrityDigest,
  meanings,
  approving,
  requestedMeaning,
  currentUserName,
  signing,
  error,
  preSign,
  onConfirm,
}: {
  hideTrigger?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  submission: ReviewSubmissionWire
  revision: RevisionWire
  integrityDigest: string | null
  meanings: SignatureMeaning[]
  approving: boolean
  requestedMeaning: SignatureMeaning | undefined
  currentUserName: string
  signing: boolean
  error: string | null
  preSign: PreSignInput | null | undefined
  onConfirm: (
    meaning: PostSubmissionSignatureMeaning,
    confirmation: string,
    password: string,
  ) => Promise<void>
}) {
  return (
    <SignatureDialog
      hideTrigger={hideTrigger}
      open={open}
      onOpenChange={onOpenChange}
      revision={revision}
      integrityDigest={integrityDigest}
      meanings={
        approving
          ? ['reviewed-and-approved']
          : meanings.filter(isPostSubmissionMeaning)
      }
      approving={approving}
      requestedMeaning={
        requestedMeaning && isPostSubmissionMeaning(requestedMeaning)
          ? requestedMeaning
          : undefined
      }
      currentUserName={currentUserName}
      signing={signing}
      error={error}
      preSign={preSign}
      cancelLabel={
        submission.state === 'approved'
          ? t('projects.revisionPage.signing.signLater')
          : undefined
      }
      onConfirm={onConfirm}
    />
  )
}

function signingUnavailableNotice({
  certifications,
  eligibility,
  alreadySigned,
  certificationCurrent,
  submission,
  currentUserId,
  authorMaySign,
  isAssignedReviewer,
  integrityDigest,
  revision,
  checksQuery,
  checksPassed,
}: {
  certifications: SigningState['certifications']
  eligibility: SigningState['eligibility']
  alreadySigned: boolean
  certificationCurrent: boolean
  submission: ReviewSubmissionWire
  currentUserId: string
  authorMaySign: boolean
  isAssignedReviewer: boolean
  integrityDigest: string | null
  revision: RevisionWire
  checksQuery: SigningState['checksQuery']
  checksPassed: boolean
}) {
  if (certifications.isError || eligibility.isError) {
    return (
      <p className="text-caption text-fg-muted">
        {t('projects.revisionPage.signing.eligibilityFailed')}
      </p>
    )
  }

  if (certifications.isSuccess && !alreadySigned && !certificationCurrent) {
    return (
      <p className="text-caption text-warning-text">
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
    )
  }

  if (alreadySigned) {
    return (
      <p className="text-caption text-fg-muted">
        {t('projects.revisionPage.signing.alreadySigned')}
      </p>
    )
  }

  if (submission.submitted_by_user_id === currentUserId && !authorMaySign) {
    return (
      <p className="text-caption text-fg-muted">
        {t('projects.revisionPage.signing.isAuthor')}
      </p>
    )
  }

  if (!isAssignedReviewer) {
    return (
      <p className="text-caption text-fg-muted">
        {t('projects.revisionPage.signing.notAssigned')}
      </p>
    )
  }

  if (!integrityDigest) {
    return (
      <p className="text-caption text-fg-muted">
        {t('projects.revisionPage.signing.noFingerprint')}
      </p>
    )
  }

  if (revision.superseded_by_revision_id !== null) {
    return (
      <p className="text-caption text-fg-muted">
        {t('projects.revisionPage.signing.superseded')}
      </p>
    )
  }

  if (eligibility.isSuccess && !eligibility.data.writer) {
    return (
      <p className="text-caption text-fg-muted">
        {t('projects.revisionPage.signing.roleCannot')}
      </p>
    )
  }

  if (checksQuery.isSuccess && !checksPassed) {
    return (
      <p className="text-caption text-fg-muted">
        {t('projects.revisionPage.signing.checksNotPassed')}
      </p>
    )
  }

  if (eligibility.isSuccess && certifications.isSuccess) {
    return (
      <p className="text-caption text-fg-muted">
        {t('projects.revisionPage.signing.unavailable')}
      </p>
    )
  }

  return null
}

function SigningUnavailable(
  props: Parameters<typeof signingUnavailableNotice>[0],
) {
  return signingUnavailableNotice(props)
}

function canRequestSignatureWitness({
  policy,
  projectId,
  writer,
  integrityDigest,
  state,
  superseded,
  submittedByUserId,
  assignedReviewerUserIds,
  currentUserId,
}: {
  policy: ReturnType<typeof useSignaturePolicy>['policy']
  projectId: string | null
  writer: boolean | undefined
  integrityDigest: string | null
  state: ReviewSubmissionWire['state']
  superseded: boolean
  submittedByUserId: string
  assignedReviewerUserIds: readonly string[]
  currentUserId: string
}) {
  return Boolean(
    signatureMeaningEnabled(policy, 'witnessed') &&
    projectId !== null &&
    writer &&
    integrityDigest &&
    ['submitted', 'approved'].includes(state) &&
    !superseded &&
    (submittedByUserId === currentUserId ||
      assignedReviewerUserIds.includes(currentUserId)),
  )
}

function WitnessRequest({
  members,
  witnesses,
  witnessUserId,
  setWitnessUserId,
  selectedWitness,
  requestingWitness,
  onRequest,
}: {
  members: ReturnType<typeof useWitnessCandidates>
  witnesses: NonNullable<ReturnType<typeof useWitnessCandidates>['data']>
  witnessUserId: string
  setWitnessUserId: (id: string) => void
  selectedWitness:
    | NonNullable<ReturnType<typeof useWitnessCandidates>['data']>[number]
    | undefined
  requestingWitness: boolean
  onRequest: () => void
}) {
  return (
    <div className="mt-3 space-y-2">
      <Field label={t('projects.revisionPage.signing.requestWitnessLabel')}>
        <PickerSelect
          noun="member"
          id="signature-witness"
          value={witnessUserId}
          disabled={requestingWitness || members.isLoading || members.isError}
          onChange={(id) => setWitnessUserId(id)}
          clearLabel="Choose another permitted member"
          options={witnesses.map((member) => ({
            ...personOption(member.user_id, member.name, member.workspace_role),

            status: member.can_read_record
              ? undefined
              : {
                  tone: 'warn' as const,
                  label: t('projects.revisionPage.label'),
                },
          }))}
        />
      </Field>
      {members.isError ? (
        <p className="text-caption text-fg-muted">
          {t('projects.revisionPage.signing.witnessesFailed')}
        </p>
      ) : members.isLoading ? (
        <p className="text-caption text-fg-muted">
          {t('projects.revisionPage.signing.witnessesLoading')}
        </p>
      ) : witnesses.length === 0 ? (
        <p className="text-caption text-fg-muted">
          {t('projects.revisionPage.signing.noWitnesses')}
        </p>
      ) : null}
      {selectedWitness && !selectedWitness.can_read_record ? (
        <p role="alert" className="text-caption text-destructive">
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
        onClick={onRequest}
      >
        {t('projects.revisionPage.signing.requestWitness')}
      </Button>
    </div>
  )
}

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
  dialogOnly?: boolean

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

  approveFirst?: { run: () => Promise<void>; done: () => void } | null

  onApprovedAndSigned?: () => void
}) {
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [signing, setSigning] = useState(false)
  const [witnessUserId, setWitnessUserId] = useState('')
  const [requestingWitness, setRequestingWitness] = useState(false)
  const { revisionId, search } = useWorkspaceLocation()
  const navigate = useNavigate()

  const signingState = useSigningMeanings({
    submission,
    revision,
    signatures,
    integrityDigest,
    currentUserId,
  })

  const members = useWitnessCandidates(submission.id, projectId)
  const witnesses = members.data ?? []

  const canRequestWitness = canRequestSignatureWitness({
    policy: signingState.policy,
    projectId,
    writer: signingState.eligibility.data?.writer,
    integrityDigest,
    state: submission.state,
    superseded: revision.superseded_by_revision_id !== null,
    submittedByUserId: submission.submitted_by_user_id,
    assignedReviewerUserIds: submission.assigned_reviewer_user_ids,
    currentUserId,
  })

  const selectedWitness = witnesses.find(
    (member) => member.user_id === witnessUserId,
  )

  const isAssignedReviewer =
    submission.assigned_reviewer_user_ids.includes(currentUserId)

  const alreadySigned = signatures.some(
    (sig) => sig.signer_user_id === currentUserId,
  )

  const canSign = signingState.meanings.length > 0

  const canApproveAndSign = signingState.meanings.includes(
    'reviewed-and-approved',
  )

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

  const dialog = (
    <SignatureSigningDialog
      hideTrigger={dialogOnly}
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)

        if (next) setError(null)
      }}
      submission={submission}
      revision={revision}
      integrityDigest={integrityDigest}
      meanings={signingState.meanings}
      approving={approveFirst !== null}
      requestedMeaning={search.signatureMeaning}
      currentUserName={currentUserName}
      signing={signing}
      error={error}
      preSign={preSign}
      onConfirm={handleSigned}
    />
  )

  if (dialogOnly) {
    return canSign && ['submitted', 'approved'].includes(submission.state)
      ? dialog
      : null
  }

  return (
    <SignaturePanelBody
      dialog={dialog}
      signatures={signatures}
      integrityDigest={integrityDigest}
      revision={revision}
      submission={submission}
      canSign={canSign}
      withDialog={withDialog}
      signingState={signingState}
      alreadySigned={alreadySigned}
      currentUserId={currentUserId}
      isAssignedReviewer={isAssignedReviewer}
      canRequestWitness={canRequestWitness}
      members={members}
      witnesses={witnesses}
      witnessUserId={witnessUserId}
      setWitnessUserId={setWitnessUserId}
      selectedWitness={selectedWitness}
      requestingWitness={requestingWitness}
      onRequest={() => void handleWitnessRequested()}
      error={error}
      open={open}
    />
  )
}

function SignaturePanelBody({
  dialog,
  signatures,
  integrityDigest,
  revision,
  submission,
  canSign,
  withDialog,
  signingState,
  alreadySigned,
  currentUserId,
  isAssignedReviewer,
  canRequestWitness,
  members,
  witnesses,
  witnessUserId,
  setWitnessUserId,
  selectedWitness,
  requestingWitness,
  onRequest,
  error,
  open,
}: {
  dialog: ReactNode
  signatures: SignatureWire[]
  integrityDigest: string | null
  revision: RevisionWire
  submission: ReviewSubmissionWire
  canSign: boolean
  withDialog: boolean
  signingState: SigningState
  alreadySigned: boolean
  currentUserId: string
  isAssignedReviewer: boolean
  canRequestWitness: boolean
  members: ReturnType<typeof useWitnessCandidates>
  witnesses: NonNullable<ReturnType<typeof useWitnessCandidates>['data']>
  witnessUserId: string
  setWitnessUserId: (id: string) => void
  selectedWitness:
    | NonNullable<ReturnType<typeof useWitnessCandidates>['data']>[number]
    | undefined
  requestingWitness: boolean
  onRequest: () => void
  error: string | null
  open: boolean
}) {
  return (
    <InspectorSection title={t('projects.revisionPage.signing.title')}>
      <SignatureList
        signatures={signatures}
        integrityDigest={integrityDigest}
        revision={revision}
      />

      {['submitted', 'approved'].includes(submission.state) ? (
        <div className="mt-2">
          {canSign ? (
            withDialog ? (
              dialog
            ) : null
          ) : (
            <SigningUnavailable
              certifications={signingState.certifications}
              eligibility={signingState.eligibility}
              alreadySigned={alreadySigned}
              certificationCurrent={signingState.certificationCurrent}
              submission={submission}
              currentUserId={currentUserId}
              authorMaySign={signingState.authorMaySign}
              isAssignedReviewer={isAssignedReviewer}
              integrityDigest={integrityDigest}
              revision={revision}
              checksQuery={signingState.checksQuery}
              checksPassed={signingState.checksPassed}
            />
          )}
        </div>
      ) : null}
      {canRequestWitness ? (
        <WitnessRequest
          members={members}
          witnesses={witnesses}
          witnessUserId={witnessUserId}
          setWitnessUserId={setWitnessUserId}
          selectedWitness={selectedWitness}
          requestingWitness={requestingWitness}
          onRequest={onRequest}
        />
      ) : null}
      {error && !open ? (
        <p role="alert" className="mt-2 text-caption text-destructive">
          {error}
        </p>
      ) : null}
    </InspectorSection>
  )
}

function signatureMeaningLabel(meaning: SignatureMeaning): string {
  return SIGNATURE_MEANING_LABEL[meaning]
}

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
              className="flex items-center justify-between gap-2 text-caption"
            >
              <Link
                to="/review/$revisionId"
                params={{ revisionId: entry.id }}
                className="min-w-0 truncate font-mono no-underline hover:underline"
              >
                {entry.id.slice(0, 8)}
              </Link>
              <span className="truncate text-fg-muted">{entry.reason}</span>
              <span className="shrink-0 text-fg-muted">
                {formatDate(entry.createdAt)}
              </span>
              {isCurrent ? (
                <Badge variant="kind" className="h-4 shrink-0 px-1 text-micro">
                  {t('projects.revisionPage.chain.viewed')}
                </Badge>
              ) : null}
            </li>
          )
        })}
      </ol>
      <p className="mt-1 text-caption text-fg-muted">
        {t('projects.revisionPage.chain.note')}
      </p>
    </InspectorSection>
  )
}

function EvidenceExportSection({ revisionId }: { revisionId: string }) {
  return (
    <InspectorSection title={t('projects.revisionPage.evidenceExport.title')}>
      <p className="mb-2 text-caption text-fg-muted">
        {t('projects.revisionPage.evidenceExport.body')}
      </p>
      <Button
        variant="secondary"
        nativeButton={false}
        className="w-full"
        render={
          <a
            href={`/api/export/revision/${revisionId}/package`}
            aria-label={t('projects.revisionPage.evidenceExport.download')}
          />
        }
      >
        <Icon name="download" className="size-3.5 shrink-0" aria-hidden />
        {t('projects.revisionPage.evidenceExport.download')}
      </Button>
    </InspectorSection>
  )
}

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
      <Card
        render={<section />}
        tone="plain"
        padding="none"
        role="status"
        className="border-success bg-success-wash p-2 text-caption text-success-text"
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
      </Card>
    )
  }

  return (
    <InspectorSection title={t('projects.revisionPage.amendment.title')}>
      <p className="mb-2 text-caption text-fg-muted">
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
