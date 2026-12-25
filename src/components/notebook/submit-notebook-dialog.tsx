import { Skeleton } from '#/components/ui/skeleton'
import {
  independentReviewerCount,
  onlyTheAuthorReviews,
  useIndependentReviewRequired,
} from '#/lib/independent-review'
import {
  absenceKeys,
  absenceOf,
  absenceState,
  fetchAbsences,
} from '#/lib/absences'
import { statusIsIn } from '#/lib/workflow-words'
import { formatDate } from '#/lib/format-date'
import { rich, t } from '#/copy'
import { toast } from '#/components/ui/sonner'
import { returnToHere } from '#/lib/return-to'
import { useIsMutating, useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'

import { Select } from '#/components/ui/select'
import { Icon } from '#/components/icons'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { ChoiceCheckbox } from '#/components/ui/choice'
import { Person } from '#/components/ui/person'
import { Field, Input } from '#/components/ui/input'
import { DateField } from '#/components/ui/date-field'
import { useOfflineEdits } from '#/components/offline/offline-edits'
import { Notice } from '#/components/ui/alert'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import {
  fetchAvailableReviewWorkflows,
  notebookDataClient,
  previewSubmissionDigest,
  submitRecordRevision,
} from '#/lib/notebook-data'
import type {
  NotebookBlock,
  NotebookRecord,
  SubmissionDigestPreview,
} from '#/lib/notebook-data'
import {
  submissionCanonicalSignature,
  submissionCompositionSummary,
  submissionHasBlockingChecks,
  submissionReadinessChecks,
  submissionSheetInstanceIds,
} from '#/lib/notebook-submission'
import {
  reviewerCandidates,
  reviewerOptionLabel,
} from '#/lib/notebook-experience'
import { workflowLabel } from '#/lib/reviews'
import { readinessItems } from '#/components/overview/readiness'
import { useSheetWarningItems } from './use-sheet-warning-items'
import type { ExperimentReadiness } from '#/components/overview/readiness'
import { useUserNames } from '#/lib/user-names'
import {
  adminQueryKeys,
  fetchWorkspaceMembers,
  WORKSPACE_ROLE_LABELS,
} from '#/lib/workspace-admin'
import {
  expiredSigningSignInSearch,
  isExpiredSigningSession,
  requestSignatureStepUp,
} from '#/lib/signatures'
import { useDemoSigning } from '#/lib/demo-signing'
import { useSignaturePolicy } from '#/lib/use-signature-policy'
import {
  fetchWorkspaceCertifications,
  isCurrentStatement,
  signatureCertificationDataClient,
  signatureCertificationQueryKeys,
} from '#/lib/signature-certification'

import { BlockPreview } from './block-preview'
import { useCommittedRef } from './use-committed-ref'
import { runDefaultRevisionChecks } from '#/lib/review-checks'
import { Card } from '#/components/ui/card'

const WORKFLOW_KEY = 'default-scientific-review'
const WORKFLOW_VERSION = 1

function cloneBlock(block: NotebookBlock): NotebookBlock {
  return {
    ...block,
    payload: structuredClone(block.payload),
  }
}

interface FrozenRecordMeta {
  title: string
  status: string
  properties: NotebookRecord['properties']
  structureVersion: number
  metadataVersion: number
}

function frozenRecordMeta(record: NotebookRecord): FrozenRecordMeta {
  return {
    title: record.title,
    status: record.status,
    properties: structuredClone(record.properties),
    structureVersion: record.structureVersion,
    metadataVersion: record.metadataVersion,
  }
}

interface VerifiedSubmission {
  digest: SubmissionDigestPreview
  blocks: NotebookBlock[]
  record: FrozenRecordMeta | null

  signature: string
}

function useSheetsSaving(sheetIds: string[]) {
  const sheetMutations = useIsMutating({
    predicate: (mutation) => {
      const key = mutation.options.mutationKey
      const id = z.string().safeParse(key?.[1]).data

      return (
        key?.[0] === 'sheet-save' && id !== undefined && sheetIds.includes(id)
      )
    },
  })

  const { edits } = useOfflineEdits()

  return (
    sheetIds.length > 0 &&
    (sheetMutations > 0 ||
      edits.some((edit) => edit.kind === 'cell' || edit.kind === 'row'))
  )
}

function useNotebookSubmission({
  open,
  onOpenChange,
  recordId,
  projectId,
  reviewerUserId,
  workspaceId,
  record = null,
  blocks = [],
  hasUnsavedWork = false,
  archivedAt = null,
  lockedAt = null,
  activeReview = false,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  recordId: string
  projectId: string
  reviewerUserId: string
  workspaceId?: string

  record?: NotebookRecord | null

  blocks?: NotebookBlock[]

  hasUnsavedWork?: boolean

  archivedAt?: string | null
  lockedAt?: string | null
  activeReview?: boolean
}) {
  const navigate = useNavigate()

  const sheetIds = submissionSheetInstanceIds(blocks)
  const sheetsSaving = useSheetsSaving(sheetIds)

  const {
    verified,
    invalidated,
    preview,
    liveSignatureRef,
    resetVerification,
    refuseVerification,
  } = useSubmissionPreview({
    open,
    recordId,
    reviewerUserId,
    record,
    blocks,
    hasUnsavedWork,
    sheetsSaving,
  })

  const [selectedReviewerIds, setSelectedReviewerIds] = useState<string[]>([])
  const selectedReviewers = new Set(selectedReviewerIds)
  const reviewerTouched = useRef(false)

  const {
    canReview,
    shownReviewers,
    reviewersSettled,
    automaticReviewerKey,
    reviewerNames,
    namesLoading,
    absences,
  } = useSubmissionCandidates({
    open,
    recordId,
    projectId,
    workspaceId,
    reviewerUserId,
  })

  const independentReview = useIndependentReviewRequired(workspaceId, projectId)
  const [dueDate, setDueDate] = useState('')

  const [workflowId, setWorkflowId] = useState(
    `${WORKFLOW_KEY}/${WORKFLOW_VERSION}`,
  )

  const demoSigning = useDemoSigning()
  const [authorPassword, setAuthorPassword] = useState('')
  const [authorConfirmation, setAuthorConfirmation] = useState('')
  const attemptRef = useRef<{ arguments: string; key: string } | null>(null)

  const workflows = useQuery({
    queryKey: ['review-workflows', workspaceId],
    queryFn: () => fetchAvailableReviewWorkflows(notebookDataClient),
    enabled: open,
  })

  const workflow = workflows.data?.find(
    (item) => `${item.definition_key}/${item.version}` === workflowId,
  )

  const offeredFirst = workflows.data?.[0]
  useEffect(() => {
    if (offeredFirst && !workflow) {
      setWorkflowId(`${offeredFirst.definition_key}/${offeredFirst.version}`)
    }
  }, [offeredFirst, workflow])
  const { reviewWorkflow } = useSignaturePolicy(workspaceId)

  const certifications = useQuery({
    queryKey: signatureCertificationQueryKeys.workspace(workspaceId ?? 'none'),
    queryFn: () =>
      fetchWorkspaceCertifications(
        signatureCertificationDataClient,
        workspaceId!,
      ),
    enabled:
      open && Boolean(workspaceId) && Boolean(workflow?.requires_signature),
  })

  const notCertified =
    Boolean(workflow?.requires_signature) &&
    certifications.isSuccess &&
    !isCurrentStatement(
      certifications.data.find((row) => row.userId === reviewerUserId),
    )

  const [session, setSession] = useState({ open, reviewerUserId })

  if (session.open !== open || session.reviewerUserId !== reviewerUserId) {
    setSession({ open, reviewerUserId })
    setAuthorPassword('')
    setAuthorConfirmation('')

    if (open) {
      setSelectedReviewerIds([])
      setDueDate('')
      setWorkflowId(`${WORKFLOW_KEY}/${WORKFLOW_VERSION}`)
    }
  }

  useEffect(() => {
    if (open) {
      reviewerTouched.current = false
      attemptRef.current = null
    }
  }, [open, reviewerUserId])

  const reviewersReady = useReviewersReady({
    open,
    reviewersSettled,
    automaticReviewerKey,
    choose: setSelectedReviewerIds,
  })

  useEffect(() => {
    if (!open || reviewerTouched.current || !reviewersSettled) return

    if (automaticReviewerKey)
      setSelectedReviewerIds(automaticReviewerKey.split(','))
  }, [open, reviewersSettled, automaticReviewerKey])

  const submit = useMutation({
    mutationFn: async () => {
      if (!workflow || !verified || submissionHasBlockingChecks(checks))
        throw new Error(
          t('notebook.submitNotebookDialog.checkTheCurrentSnapshot2'),
        )

      const input = {
        recordId,
        expectedSourceDigest: verified.digest.sourceDigest,
        workflowDefinitionKey: workflow.definition_key,
        workflowDefinitionVersion: workflow.version,
        reviewerUserIds: [...new Set(selectedReviewerIds)].sort(),
        dueAt: dueDate ? new Date(`${dueDate}T00:00:00`).toISOString() : null,
      }

      const argumentsKey = JSON.stringify(input)

      if (attemptRef.current?.arguments !== argumentsKey) {
        attemptRef.current = {
          arguments: argumentsKey,
          key: crypto.randomUUID(),
        }
      }

      const idempotencyKey = attemptRef.current.key

      if (!workflow.requires_signature)
        return submitRecordRevision(notebookDataClient, {
          ...input,
          idempotencyKey,
        })

      if (
        !workspaceId ||
        (!demoSigning && !authorPassword) ||
        !authorConfirmation.trim()
      )
        throw new Error(
          t('notebook.submitNotebookDialog.enterYourSigningPassword'),
        )
      const password = authorPassword
      setAuthorPassword('')

      const proof = await requestSignatureStepUp({
        workspaceId,
        purpose: 'author-submit',
        password,
        recordId,
        revisionDigest: input.expectedSourceDigest,
        workflowDefinitionKey: input.workflowDefinitionKey,
        workflowDefinitionVersion: input.workflowDefinitionVersion,
        reviewerUserIds: input.reviewerUserIds,
        confirmed: true,
        idempotencyKey,
        dueAt: input.dueAt,
      })

      if (liveSignatureRef.current !== verified.signature)
        throw new Error(
          t('notebook.submitNotebookDialog.theNotebookChangedCheck'),
        )

      return submitRecordRevision(notebookDataClient, {
        ...input,
        idempotencyKey,
        authorSigningToken: proof.token,
        authorConfirmationPhrase: authorConfirmation,
      })
    },
    onSuccess: async (result) => {
      onOpenChange(false)
      toast.success(t('notebook.submitNotebookDialog.submitted'))

      try {
        await runDefaultRevisionChecks(notebookDataClient, result.revision.id)
      } catch {
        // retried on the review page
      }

      void navigate({
        to: '/review/$revisionId',
        params: { revisionId: result.revision.id },
      })
    },

    onError: (error) => {
      refuseVerification()

      if (isExpiredSigningSession(error)) {
        onOpenChange(false)
        void navigate({
          to: '/sign-in',
          search: expiredSigningSignInSearch(window.location.pathname),
        })
      }
    },
  })

  const previewErrorMessage = submissionErrorMessage(preview.error)

  const submitErrorMessage = isExpiredSigningSession(submit.error)
    ? t('notebook.submitNotebookDialog.yourSessionHasExpired')
    : submissionErrorMessage(submit.error)

  const readiness = useQuery({
    queryKey: ['ui-port', 'experiment-readiness', recordId],
    queryFn: () =>
      notebookDataClient.rpc<ExperimentReadiness>('experiment_readiness', {
        p_record_id: recordId,
      }),
    enabled: open && record?.kind === 'experiment',
    retry: false,
    staleTime: 0,
  })

  const { items: sheetWarningItems, names: sheetNames } = useSheetWarningItems(
    blocks,
    open,
  )

  const openItems = [
    ...readinessItems(readiness.data, blocks).map((item) => ({
      id: item.id,
      label: item.title,
      detail: item.detail ?? '',
      blocking: item.severity === 'blocking',
    })),
    ...sheetWarningItems,
  ]

  const checks = submissionReadinessChecks({
    openItems,
    hasUnsavedWork,
    archivedAt,
    lockedAt,
    activeReview,
    reviewerCount: selectedReviewerIds.length,
    signerMustBeSomeoneElse: onlyTheAuthorReviews({
      regulated: independentReview.regulated,
      authorId: reviewerUserId,
      reviewerIds: selectedReviewerIds,
    }),
    independentReviewerCount: independentReviewerCount(
      independentReview.required,
      selectedReviewerIds,
      reviewerUserId,
    ),
    minReviewers: reviewWorkflow.enabled ? reviewWorkflow.minReviewers : 1,
    digest: verified?.digest.sourceDigest ?? null,
    digestPending: preview.isPending,
    digestError: previewErrorMessage,
    sheetCount: sheetIds.length,
    sheetsSaving,
  })

  const blocked = submissionHasBlockingChecks(checks)

  const draftExperiment =
    record?.kind === 'experiment' &&
    statusIsIn('experiment', record.status, 'not_started', ['draft'])

  const unreadableReviewers = draftExperiment
    ? selectedReviewerIds.filter(
        (id) =>
          id !== reviewerUserId &&
          shownReviewers.find((member) => member.userId === id)?.role !==
            'owner',
      )
    : []

  const sheetInstanceIds = submissionSheetInstanceIds(blocks)

  function toggleReviewer(userId: string) {
    reviewerTouched.current = true
    setSelectedReviewerIds((current) =>
      current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId],
    )
  }

  function handleOpenChange(next: boolean) {
    if (!next) resetVerification()

    onOpenChange(next)
  }

  return {
    workflows,
    workflowId,
    setWorkflowId,
    submit,
    shownReviewers,
    canReview,
    selectedReviewers,
    toggleReviewer,
    reviewersReady,
    reviewerNames,
    namesLoading,
    absences,
    dueDate,
    setDueDate,
    workflow,
    notCertified,
    demoSigning,
    authorPassword,
    setAuthorPassword,
    authorConfirmation,
    setAuthorConfirmation,
    checks,
    sheetInstanceIds,
    sheetNames,
    verified,
    unreadableReviewers,
    invalidated,
    previewErrorMessage,
    preview,
    submitErrorMessage,
    blocked,
    selectedReviewerIds,
    handleOpenChange,
  }
}

function useSubmissionPreview({
  open,
  recordId,
  reviewerUserId,
  record,
  blocks,
  hasUnsavedWork: blocksUnsaved,
  sheetsSaving,
}: Pick<
  Parameters<typeof useNotebookSubmission>[0],
  'open' | 'recordId' | 'reviewerUserId'
> & {
  record: NotebookRecord | null
  blocks: NotebookBlock[]
  hasUnsavedWork: boolean
  sheetsSaving: boolean
}) {
  const hasUnsavedWork = blocksUnsaved || sheetsSaving
  const [verified, setVerified] = useState<VerifiedSubmission | null>(null)
  const [invalidated, setInvalidated] = useState(false)
  const [session, setSession] = useState({ open, reviewerUserId })

  if (session.open !== open || session.reviewerUserId !== reviewerUserId) {
    setSession({ open, reviewerUserId })

    if (open) {
      setVerified(null)
      setInvalidated(false)
    }
  }

  const liveSignature = submissionCanonicalSignature({ record, blocks })

  if (verified && verified.signature !== liveSignature) {
    setInvalidated(true)
    setVerified(null)
  }

  const inputsRef = useCommittedRef({ record, blocks })
  const liveSignatureRef = useCommittedRef(liveSignature)
  const requestSignatureRef = useRef<string | null>(null)

  const preview = useMutation({
    mutationFn: () => {
      requestSignatureRef.current = liveSignatureRef.current

      return previewSubmissionDigest(notebookDataClient, recordId)
    },
    onSuccess: (result) => {
      const { record: verifiedRecord, blocks: verifiedBlocks } =
        inputsRef.current

      if (
        requestSignatureRef.current === null ||
        liveSignatureRef.current !== requestSignatureRef.current
      ) {
        setInvalidated(true)

        return
      }

      setVerified({
        digest: result,
        blocks: verifiedBlocks.map(cloneBlock),
        record: verifiedRecord ? frozenRecordMeta(verifiedRecord) : null,
        signature: requestSignatureRef.current,
      })
      setInvalidated(false)
    },
  })

  const checkedSignature = useRef<string | null>(null)

  // Saving work (a sheet edit, say) makes the verified snapshot stale even
  // though the notebook blocks did not change; check again once it lands.
  useEffect(() => {
    if (open && hasUnsavedWork) checkedSignature.current = null
  }, [open, hasUnsavedWork])

  if (open && hasUnsavedWork && verified) setVerified(null)

  useEffect(() => {
    if (!open) {
      checkedSignature.current = null

      return
    }

    if (hasUnsavedWork || verified || preview.isPending) return

    if (checkedSignature.current === liveSignature) return
    checkedSignature.current = liveSignature
    preview.mutate()
  }, [open, hasUnsavedWork, verified, preview, liveSignature])

  function resetVerification() {
    setVerified(null)
    setInvalidated(false)
  }

  function refuseVerification() {
    setVerified(null)

    checkedSignature.current = null
  }

  return {
    verified,
    invalidated,
    preview,
    liveSignatureRef,
    resetVerification,
    refuseVerification,
  }
}

// The reviewer boxes wait for the first answer: the automatic choice lands
// with it, and a tick made a moment before would be turned back off. The
// choice is made in the same render that turns the boxes on.
function useReviewersReady({
  open,
  reviewersSettled,
  automaticReviewerKey,
  choose,
}: {
  open: boolean
  reviewersSettled: boolean
  automaticReviewerKey: string
  choose: (ids: string[]) => void
}): boolean {
  const [ready, setReady] = useState(false)

  if (open && reviewersSettled && !ready) {
    setReady(true)

    if (automaticReviewerKey) choose(automaticReviewerKey.split(','))
  }

  if (!open && ready) setReady(false)

  return ready
}

function pickShownReviewers(
  reviewers: ReturnType<typeof reviewerCandidates>,
  reviewerUserId: string,
) {
  const others = reviewers.filter((member) => member.userId !== reviewerUserId)

  const shownReviewers =
    others.length > 0
      ? others
      : reviewers.length > 0
        ? reviewers
        : [{ userId: reviewerUserId, role: 'member', suspendedAt: null }]

  return { others, shownReviewers }
}

function usePreviousRoundReviewers(open: boolean, recordId: string) {
  return useQuery({
    queryKey: ['ui-port', 'submit-previous-reviewers', recordId],
    queryFn: async () => {
      const last = (
        await notebookDataClient.list<{
          state: string
          assigned_reviewer_user_ids: string[]
        }>(
          'review_submissions',
          `?record_id=eq.${recordId}&order=submitted_at.desc&limit=1&select=state,assigned_reviewer_user_ids`,
        )
      ).at(0)

      return last?.state === 'returned' ? last.assigned_reviewer_user_ids : []
    },
    enabled: open,
    staleTime: 0,
  })
}

function useSubmissionCandidates({
  open,
  recordId,
  projectId,
  workspaceId,
  reviewerUserId,
}: Pick<
  Parameters<typeof useNotebookSubmission>[0],
  'open' | 'recordId' | 'projectId' | 'workspaceId' | 'reviewerUserId'
>) {
  const defaultReviewer = useQuery({
    queryKey: ['ui-port', 'submit-default-reviewer', recordId, projectId],
    queryFn: async () => {
      const own = (
        await notebookDataClient.list<{ reviewer_user_id: string | null }>(
          'records',
          `?id=eq.${recordId}&select=reviewer_user_id&limit=1`,
        )
      ).at(0)

      if (own?.reviewer_user_id) return own.reviewer_user_id

      const parent = (
        await notebookDataClient.list<{
          default_reviewer_user_id: string | null
        }>(
          'projects',
          `?id=eq.${projectId}&select=default_reviewer_user_id&limit=1`,
        )
      ).at(0)

      return parent?.default_reviewer_user_id ?? null
    },
    enabled: open,
    staleTime: 30_000,
  })

  const previousRound = usePreviousRoundReviewers(open, recordId)

  const absences = useQuery({
    queryKey: absenceKeys.all(workspaceId ?? 'none'),
    queryFn: () => fetchAbsences(notebookDataClient, workspaceId!),
    enabled: open && Boolean(workspaceId),
  })

  const members = useQuery({
    queryKey: adminQueryKeys.members(workspaceId ?? 'none'),
    queryFn: () => fetchWorkspaceMembers(notebookDataClient, workspaceId!),
    enabled: open && Boolean(workspaceId),
  })

  const reviewAccess = useQuery({
    queryKey: ['ui-port', 'project-review-candidates', projectId],
    queryFn: () =>
      notebookDataClient.rpc<Array<{ user_id: string }>>(
        'project_review_candidates',
        { p_project_id: projectId },
      ),
    enabled: open && Boolean(projectId),
    staleTime: 30_000,
  })

  const canReview = (userId: string) =>
    !reviewAccess.data ||
    reviewAccess.data.some((row) => row.user_id === userId)

  const { others, shownReviewers } = pickShownReviewers(
    reviewerCandidates(members.data ?? []).filter((member) =>
      canReview(member.userId),
    ),
    reviewerUserId,
  )

  const defaultReviewerId = defaultReviewer.data ?? null

  const reviewersSettled =
    !members.isFetching &&
    !defaultReviewer.isFetching &&
    !previousRound.isFetching

  const automaticReviewerId = automaticSubmissionReviewer({
    defaultReviewerId,
    reviewerUserId,
    others,
  })

  const previousReviewerIds = (previousRound.data ?? []).filter((id) =>
    shownReviewers.some((member) => member.userId === id),
  )

  const automaticReviewerKey = (
    previousReviewerIds.length > 0
      ? previousReviewerIds
      : automaticReviewerId
        ? [automaticReviewerId]
        : []
  ).join(',')

  const { names: reviewerNames, loading: namesLoading } = useUserNames([
    ...shownReviewers.map((member) => member.userId),
    ...(absences.data ?? []).flatMap((absence) =>
      absence.delegateUserId ? [absence.delegateUserId] : [],
    ),
  ])

  return {
    canReview,
    shownReviewers,
    reviewersSettled,
    automaticReviewerKey,
    reviewerNames,
    namesLoading: namesLoading || members.isLoading,
    absences,
  }
}

function automaticSubmissionReviewer({
  defaultReviewerId,
  reviewerUserId,
  others,
}: {
  defaultReviewerId: string | null
  reviewerUserId: string
  others: ReturnType<typeof reviewerCandidates>
}) {
  if (defaultReviewerId && defaultReviewerId !== reviewerUserId)
    return defaultReviewerId

  if (others.length === 0) return reviewerUserId

  return others.length === 1 ? others[0].userId : null
}

function submissionErrorMessage(error: Error | null) {
  return error instanceof Error ? error.message : null
}

export function SubmitNotebookDialog(
  props: Parameters<typeof useNotebookSubmission>[0],
) {
  const { open, projectId, reviewerUserId, workspaceId } = props
  const submission = useNotebookSubmission(props)

  const {
    workflows,
    workflowId,
    setWorkflowId,
    submit,
    shownReviewers,
    canReview,
    selectedReviewers,
    toggleReviewer,
    reviewersReady,
    reviewerNames,
    namesLoading,
    absences,
    dueDate,
    setDueDate,
    workflow,
    notCertified,
    demoSigning,
    authorPassword,
    setAuthorPassword,
    authorConfirmation,
    setAuthorConfirmation,
    checks,
    sheetInstanceIds,
    sheetNames,
    verified,
    unreadableReviewers,
    invalidated,
    previewErrorMessage,
    preview,
    submitErrorMessage,
    handleOpenChange,
  } = submission

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader
          title={t('notebook.submitNotebookDialog.title')}
          description={t('notebook.submitNotebookDialog.description')}
        />
        <DialogBody className="text-body">
          {(workflows.data?.length ?? 0) > 1 ? (
            <Field label={t('notebook.submitNotebookDialog.label')}>
              <Select
                aria-label={t('notebook.submitNotebookDialog.label')}
                value={workflowId}
                disabled={submit.isPending || workflows.isPending}
                onChange={(event) => {
                  setWorkflowId(event.target.value)
                  setAuthorPassword('')
                  setAuthorConfirmation('')
                }}
              >
                {(workflows.data ?? []).map((item) => (
                  <option
                    key={`${item.definition_key}/${item.version}`}
                    value={`${item.definition_key}/${item.version}`}
                  >
                    {workflowLabel(item.definition_key)} (v{item.version})
                    {item.requires_signature
                      ? t(
                          'notebook.submitNotebookDialog.authoredSignatureRequired',
                        )
                      : ''}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {workflows.isError ? (
            <Notice tone="bad">
              {t('notebook.submitNotebookDialog.reviewWorkflowsCouldNot')}
            </Notice>
          ) : null}
          <fieldset className="space-y-2">
            <legend className="text-prose font-medium">
              {t('notebook.submitNotebookDialog.reviewers')}
            </legend>
            {shownReviewers.map((member) => (
              <ChoiceCheckbox
                key={member.userId}
                variant="plain"
                className="items-center text-prose"
                disabled={
                  submit.isPending ||
                  !reviewersReady ||
                  (!canReview(member.userId) &&
                    !selectedReviewers.has(member.userId))
                }
                checked={selectedReviewers.has(member.userId)}
                onCheckedChange={() => toggleReviewer(member.userId)}
                title={
                  <span className="flex items-center gap-2">
                    {namesLoading ? (
                      <Skeleton className="h-3.5 w-36" />
                    ) : (
                      <Person
                        userId={member.userId}
                        name={reviewerOptionLabel(
                          {
                            ...member,
                            role:
                              new Map(
                                Object.entries(WORKSPACE_ROLE_LABELS),
                              ).get(member.role) ?? member.role,
                            name: reviewerNames[member.userId],
                          },
                          reviewerUserId,
                        )}
                      />
                    )}
                    {(() => {
                      const away = absenceOf(absences.data ?? [], member.userId)

                      if (!away || absenceState(away) !== 'away') return null
                      const date = formatDate(away.endsOn, { year: false })

                      return (
                        <span className="text-fg-muted">
                          {' · '}
                          {away.delegateUserId
                            ? t('people.away.badgeCovered', {
                                date,
                                name:
                                  reviewerNames[away.delegateUserId] ??
                                  away.delegateUserId.slice(0, 8),
                              })
                            : t('people.away.badge', { date })}
                        </span>
                      )
                    })()}
                  </span>
                }
              />
            ))}
          </fieldset>

          <Field
            label={t('notebook.submitNotebookDialog.dueDateLabel')}
            hint={t('notebook.submitNotebookDialog.hint')}
          >
            <DateField
              value={dueDate || undefined}
              onChange={(day) => setDueDate(day ?? '')}
              label={t('notebook.submitNotebookDialog.ariaLabel')}
              placeholder={t('notebook.submitNotebookDialog.noDueDate')}
            />
          </Field>

          {workflow?.requires_signature ? (
            <SubmissionAuthorSignature
              pending={submit.isPending}
              notCertified={notCertified}
              demoSigning={demoSigning}
              authorPassword={authorPassword}
              setAuthorPassword={setAuthorPassword}
              authorConfirmation={authorConfirmation}
              setAuthorConfirmation={setAuthorConfirmation}
            />
          ) : null}

          {/* NOTE-04: readiness derived from canonical state plus the
              server-owned digest check — no invented validation rules. */}
          <SubmissionReadiness
            checks={checks}
            sheetInstanceIds={sheetInstanceIds}
            sheetNames={sheetNames}
            projectId={projectId}
          />
          {/* NOTE-04: preview of what submission will pin, rendered from
              the frozen snapshot bound to the verified digest. Reuses the
              read-only block previews; labelled as a preview, not evidence. */}
          {verified ? <SubmissionEvidencePreview verified={verified} /> : null}

          {unreadableReviewers.length > 0 ? (
            <Notice tone="warn">
              {t(
                'notebook.submitNotebookDialog.unreadablereviewersCannotOpenA',
                {
                  unreadableReviewers: unreadableReviewers
                    .map(
                      (id) =>
                        reviewerNames[id] ??
                        t('notebook.submitNotebookDialog.aReviewer'),
                    )
                    .join(', '),
                },
              )}
            </Notice>
          ) : null}
          {invalidated && !verified ? (
            <p className="text-fg-muted" role="status">
              {t('notebook.submitNotebookDialog.theNotebookChangedSince')}
            </p>
          ) : null}
          {previewErrorMessage ? (
            <Notice tone="bad">
              <p className="m-0">{previewErrorMessage}</p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-2"
                disabled={preview.isPending}
                onClick={() => preview.mutate()}
              >
                {t('common.actions.tryAgain')}
              </Button>
            </Notice>
          ) : null}
          {submitErrorMessage ? (
            <Notice tone="bad">{submitErrorMessage}</Notice>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <SubmissionSubmitButton
            submission={submission}
            workspaceId={workspaceId}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SubmissionSubmitButton({
  submission,
  workspaceId,
}: {
  submission: ReturnType<typeof useNotebookSubmission>
  workspaceId?: string
}) {
  const {
    submit,
    preview,
    blocked,
    unreadableReviewers,
    selectedReviewerIds,
    canReview,
    verified,
    workflow,
    notCertified,
    demoSigning,
    authorPassword,
    authorConfirmation,
  } = submission

  return (
    <Button
      type="button"
      variant="primary"
      disabled={
        submit.isPending ||
        preview.isPending ||
        blocked ||
        unreadableReviewers.length > 0 ||
        selectedReviewerIds.some((id) => !canReview(id)) ||
        !verified ||
        !workflow ||
        (workflow.requires_signature &&
          (notCertified ||
            !workspaceId ||
            (!demoSigning && !authorPassword) ||
            !authorConfirmation.trim())) ||
        selectedReviewerIds.length === 0
      }
      onClick={() => submit.mutate()}
    >
      {t('common.actions.submit')}
    </Button>
  )
}

function SubmissionAuthorSignature({
  pending,
  notCertified,
  demoSigning,
  authorPassword,
  setAuthorPassword,
  authorConfirmation,
  setAuthorConfirmation,
}: Pick<
  ReturnType<typeof useNotebookSubmission>,
  | 'notCertified'
  | 'demoSigning'
  | 'authorPassword'
  | 'setAuthorPassword'
  | 'authorConfirmation'
  | 'setAuthorConfirmation'
> & { pending: boolean }) {
  return (
    <fieldset className="space-y-3" disabled={pending || notCertified}>
      <legend className="text-prose font-medium">
        {t('notebook.submitNotebookDialog.authoredSignature')}
      </legend>
      {notCertified ? (
        <Notice tone="warn">
          <p className="m-0">
            {t('notebook.submitNotebookDialog.thisWorkflowNeedsYour')}
          </p>
          <p className="m-0 mt-1.5 text-label">
            {t('notebook.submitNotebookDialog.certifyInSettingsElectronic')}
          </p>
          <p className="m-0 mt-1.5">
            <Link
              to="/settings/account/signature"
              search={{ returnTo: returnToHere('submit') }}
              className="underline"
            >
              {t('notebook.submitNotebookDialog.openSignatureSettings')}
            </Link>
          </p>
        </Notice>
      ) : null}
      <p className="text-caption text-fg-muted">
        {t('notebook.submitNotebookDialog.iAuthoredTheExact')}
      </p>
      {demoSigning ? (
        <Notice tone="info" title={t('notebook.eSignDialog.demoTitle')}>
          {t('notebook.eSignDialog.demoNotice')}
        </Notice>
      ) : (
        <Field
          label={t('notebook.submitNotebookDialog.signingPasswordLabel')}
          hint={t('notebook.submitNotebookDialog.signingPasswordHint')}
        >
          <Input
            aria-label={t(
              'notebook.submitNotebookDialog.authorSigningPasswordAriaLabel',
            )}
            type="password"
            autoComplete="current-password"
            value={authorPassword}
            onChange={(event) => setAuthorPassword(event.target.value)}
          />
        </Field>
      )}
      <Field label={t('notebook.submitNotebookDialog.typeYourNameToLabel')}>
        <Input
          aria-label={t(
            'notebook.submitNotebookDialog.authorSignatureConfirmationAriaLabel',
          )}
          autoComplete="off"
          value={authorConfirmation}
          onChange={(event) => setAuthorConfirmation(event.target.value)}
        />
      </Field>
      {demoSigning ? null : (
        <p className="text-caption text-fg-muted">
          {t('notebook.submitNotebookDialog.threeFailedPasswordAttempts')}
        </p>
      )}
    </fieldset>
  )
}

const READINESS_ICON = {
  pass: { name: 'check', tone: 'text-success-text' },
  fail: { name: 'x', tone: 'text-danger-text' },
  warn: { name: 'warn', tone: 'text-warning-text' },
  pending: { name: 'clock', tone: 'text-fg-muted' },
  manual: { name: 'clock', tone: 'text-fg-muted' },
} as const

function SubmissionReadiness({
  checks,
  sheetInstanceIds,
  sheetNames,
  projectId,
}: {
  checks: ReturnType<typeof submissionReadinessChecks>
  sheetInstanceIds: string[]
  sheetNames: Record<string, string>
  projectId: string
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-prose font-medium">
        {t('notebook.submitNotebookDialog.readiness')}
      </legend>
      <ul className="space-y-1.5" data-testid="submission-readiness">
        {checks.map((check) => (
          <li key={check.id} className="flex items-start gap-2 text-caption">
            <Icon
              name={READINESS_ICON[check.state].name}
              size={14}
              className={cn(
                'mt-0.5 shrink-0',
                READINESS_ICON[check.state].tone,
              )}
            />
            <span>
              <span
                className={
                  check.state === 'fail'
                    ? 'font-medium text-danger-text'
                    : 'font-medium text-fg'
                }
              >
                {check.label}
              </span>
              {check.state === 'pass' ? null : (
                <span className="block text-fg-muted">{check.detail}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
      {sheetInstanceIds.length > 0 ? (
        <p className="text-caption text-fg-muted">
          {rich('notebook.submitNotebookDialog.sheetsToCheck', {
            sheets: sheetInstanceIds.map((instanceId, index) => (
              <span key={instanceId}>
                {index > 0 ? ', ' : null}
                <Link
                  to="/sheets/$sheetId"
                  params={{ sheetId: instanceId }}
                  search={{ projectId }}
                  className="underline underline-offset-2 hover:text-fg"
                >
                  {sheetNames[instanceId] ??
                    t('notebook.submitNotebookDialog.sheetNumber', {
                      n: index + 1,
                    })}
                </Link>
              </span>
            )),
          })}
        </p>
      ) : null}
    </fieldset>
  )
}

function SubmissionEvidencePreview({
  verified,
}: {
  verified: VerifiedSubmission
}) {
  const composition = submissionCompositionSummary(verified.blocks)
  const orderedBlocks = [...verified.blocks].sort((a, b) => a.order - b.order)

  return (
    <details
      aria-label={t('notebook.submitNotebookDialog.evidencePreviewAriaLabel')}
      className="rounded-md border"
    >
      <summary className="cursor-pointer px-3 py-2 text-caption font-medium text-fg">
        {t('notebook.submitNotebookDialog.previewWhatSubmittingWill', {
          blocks: t('notebook.submitNotebookDialog.compositionBlocks', {
            count: composition.blockCount,
          }),
        })}
      </summary>
      <div className="space-y-2 p-3 pt-0">
        <p className="text-caption text-fg-muted">
          {t('notebook.submitNotebookDialog.thisIsAPreview')}
        </p>
        <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
          {orderedBlocks.length === 0 ? (
            <p className="text-caption text-fg-muted">
              {t('notebook.submitNotebookDialog.thisNotebookHasNo')}
            </p>
          ) : (
            orderedBlocks.map((block) => (
              <Card
                padding="sm"
                tone="plain"
                key={block.id}
                className="border-border-subtle"
              >
                <BlockPreview block={block} />
              </Card>
            ))
          )}
        </div>
      </div>
    </details>
  )
}
