import { useEffect, useState } from 'react'
import { statusIsIn } from '#/lib/workflow-words'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { z } from 'zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { toast } from '#/components/ui/sonner'
import { useIsOnline } from '#/components/offline/offline-edits'
import { useRecordSubmitVariant } from '#/components/notebook/record-actions'
import { useHasSignatureToGive } from '#/components/notebook/sign-notebook-dialog'
import { useReportFrozen } from '#/components/workspace/workspace-navigation'
import { stepProgress } from '#/lib/step-status'
import {
  notebookLifecycleLabel,
  notebookReviewActivity,
  notebookReviewRevisionId,
} from '#/lib/notebook-experience'
import type { NotebookReviewContext } from '#/lib/notebook-experience'
import { deriveReviewActionPermission } from '#/lib/review-workspace'
import { reopenTaskFromSearch } from '#/lib/return-to'
import { notebookDataClient, notebookQueryKeys } from '#/lib/notebook-data'
import type {
  NotebookBlock as NotebookBlockDomain,
  NotebookRecord,
} from '#/lib/notebook-data'
import type { PickerItem } from '#/components/record-picker/record-picker-data'
import { t } from '#/copy'

export function useRecordHeaderDialogs() {
  const [submitOpen, setSubmitOpen] = useState(false)
  const [duplicateOpen, setDuplicateOpen] = useState(false)
  const [labelOpen, setLabelOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [signOpen, setSignOpen] = useState(false)
  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)

  return {
    submitOpen,
    setSubmitOpen,
    duplicateOpen,
    setDuplicateOpen,
    labelOpen,
    setLabelOpen,
    shareOpen,
    setShareOpen,
    signOpen,
    setSignOpen,
    withdrawOpen,
    setWithdrawOpen,
    linkOpen,
    setLinkOpen,
  }
}

export function useRecordReviewState({
  record,
  review = null,
  historicalRevisionId,
  liveLockedAt,
  liveLockedByRevisionId,
}: {
  record: NotebookRecord
  review?: NotebookReviewContext | null
  historicalRevisionId?: string
  liveLockedAt?: string | null
  liveLockedByRevisionId?: string | null
}) {
  const lockedAt = liveLockedAt ?? record.lockedAt
  const lockedByRevisionId = liveLockedByRevisionId ?? record.lockedByRevisionId
  const reviewActivity = notebookReviewActivity(review)

  const activeReview = reviewActivity !== 'none'

  const lifecycle = notebookLifecycleLabel({
    lockedAt,
    archivedAt: record.archivedAt,
    reviewActivity,
    isHistorical: Boolean(historicalRevisionId),
  })

  const reviewRevisionId = notebookReviewRevisionId({
    lockedByRevisionId,
    review,
    historicalRevisionId,
  })

  return {
    lockedAt,
    lockedByRevisionId,
    reviewActivity,
    activeReview,
    lifecycle,
    reviewRevisionId,
    evidenceRevisionId: reviewRevisionId,
    canOpenReview: Boolean(reviewRevisionId),
  }
}

export function useRecordSubmitPermission({
  record,
  projectId,
  currentUserId,
  historicalRevisionId,
  reviewActivity,
  lockedAt,
  embedded,
  canWrite,
}: {
  record: NotebookRecord
  projectId?: string
  currentUserId?: string
  historicalRevisionId?: string
  reviewActivity: string
  lockedAt: string | null
  embedded: boolean
  canWrite: boolean
}) {
  const maySubmit = canWrite && Boolean(projectId && currentUserId)

  const canSubmit =
    maySubmit &&
    !lockedAt &&
    !record.archivedAt &&
    !historicalRevisionId &&
    reviewActivity === 'none'

  const canEditTitle =
    canWrite && !lockedAt && !record.archivedAt && !historicalRevisionId

  const showSubmit =
    canSubmit &&
    !(
      embedded &&
      statusIsIn(record.kind, record.status, 'not_started', ['draft'])
    )

  return { canSubmit, canEditTitle, showSubmit }
}

export function useRecordStepCard({
  record,
  embedded,
  historicalRevisionId,
  hasParts,
  blocks,
}: {
  record: NotebookRecord
  embedded: boolean
  historicalRevisionId?: string
  hasParts: boolean
  blocks: NotebookBlockDomain[]
}) {
  const running = statusIsIn(record.kind, record.status, 'active', [
    'in_progress',
    'returned',
  ])

  const stepCardOn =
    embedded &&
    record.kind === 'experiment' &&
    running &&
    !historicalRevisionId &&
    !record.archivedAt &&
    (hasParts || stepProgress(blocks).length > 0)

  return { stepCardOn }
}

export function useRecordSignPermission({
  record,
  currentUserId,
  currentUserName,
  historicalRevisionId,
  reviewActivity,
  lockedAt,
  lockedByRevisionId,
  reviewRevisionId,
  signatureToGive,
}: {
  record: NotebookRecord
  currentUserId?: string
  currentUserName?: string
  historicalRevisionId?: string
  reviewActivity: string
  lockedAt: string | null
  lockedByRevisionId: string | null
  reviewRevisionId: string | undefined
  signatureToGive?: boolean
}) {
  const hookedSignatureToGive = useHasSignatureToGive({
    revisionId: signatureToGive === undefined ? reviewRevisionId : null,
    currentUserId: signatureToGive === undefined ? currentUserId : undefined,
  })

  const hasSignatureToGive = signatureToGive ?? hookedSignatureToGive

  const approvedOrLocked =
    reviewActivity === 'approved' || Boolean(lockedAt && lockedByRevisionId)

  const canSign =
    Boolean(currentUserId && currentUserName) &&
    !historicalRevisionId &&
    !record.archivedAt &&
    approvedOrLocked &&
    hasSignatureToGive

  return { canSign }
}

export function useRecordWithdrawPermission({
  review = null,
  historicalRevisionId,
  currentUserId,
}: {
  review?: NotebookReviewContext | null
  historicalRevisionId?: string
  currentUserId?: string
}) {
  const withdrawable = review?.submission != null && review.revision != null

  if (historicalRevisionId || !withdrawable) return { canWithdraw: false }

  const canWithdraw = deriveReviewActionPermission({
    state: review.submission!.state,
    supersededByRevisionId: review.revision!.superseded_by_revision_id,
    assignedReviewerUserIds: review.submission!.assigned_reviewer_user_ids,
    submittedByUserId: review.submission!.submitted_by_user_id,
    currentUserId: currentUserId ?? '',
  }).canWithdraw

  return { canWithdraw }
}

export function useRecordHeaderFlags({
  record,
  projectId,
  currentUserId,
  currentUserName,
  historicalRevisionId,
  review = null,
  hasParts = false,
  blocks = [],
  embedded = false,
  canWrite = true,
  liveLockedAt,
  liveLockedByRevisionId,
  signatureToGive,
}: {
  record: NotebookRecord
  projectId?: string
  currentUserId?: string
  currentUserName?: string
  historicalRevisionId?: string
  review?: NotebookReviewContext | null
  hasParts?: boolean
  blocks?: NotebookBlockDomain[]
  embedded?: boolean
  canWrite?: boolean
  liveLockedAt?: string | null
  liveLockedByRevisionId?: string | null
  signatureToGive?: boolean
}) {
  const reviewState = useRecordReviewState({
    record,
    review,
    historicalRevisionId,
    liveLockedAt,
    liveLockedByRevisionId,
  })

  const submit = useRecordSubmitPermission({
    record,
    projectId,
    currentUserId,
    historicalRevisionId,
    reviewActivity: reviewState.reviewActivity,
    lockedAt: reviewState.lockedAt,
    embedded,
    canWrite,
  })

  const { stepCardOn } = useRecordStepCard({
    record,
    embedded,
    historicalRevisionId,
    hasParts,
    blocks,
  })

  const sign = useRecordSignPermission({
    record,
    currentUserId,
    currentUserName,
    historicalRevisionId,
    reviewActivity: reviewState.reviewActivity,
    lockedAt: reviewState.lockedAt,
    lockedByRevisionId: reviewState.lockedByRevisionId,
    reviewRevisionId: reviewState.reviewRevisionId,
    signatureToGive,
  })

  const withdraw = useRecordWithdrawPermission({
    review,
    historicalRevisionId,
    currentUserId,
  })

  return { ...reviewState, ...submit, stepCardOn, ...sign, ...withdraw }
}

export function useReopenTask({
  canSubmit,
  canSign,
  openSubmit,
  openSign,
  onReopen,
}: {
  canSubmit: boolean
  canSign: boolean
  openSubmit: () => void
  openSign: () => void
  onReopen?: (task: 'submit' | 'sign') => void
}) {
  const navigate = useNavigate()

  const reopenTask = useRouterState({
    select: (state) => {
      const parsed = z
        .object({ reopen: z.string().optional() })
        .safeParse(state.location.search)

      return reopenTaskFromSearch(parsed.success ? parsed.data : {})
    },
  })

  const readyReopen =
    reopenTask === 'submit' ? canSubmit && reopenTask : canSign && reopenTask

  const [handledReopen, setHandledReopen] = useState<typeof readyReopen>(false)

  if (handledReopen !== readyReopen) {
    setHandledReopen(readyReopen)

    if (readyReopen === 'submit') {
      if (onReopen) onReopen('submit')
      else openSubmit()
    } else if (readyReopen === 'sign') {
      if (onReopen) onReopen('sign')
      else openSign()
    }
  }

  useEffect(() => {
    const task = reopenTask

    if (!task) return

    if (task === 'submit' && !canSubmit) return

    if (task === 'sign' && !canSign) return

    void navigate({
      to: '.',
      // SAFETY: the router applies this updater to the current route search; `never` only satisfies the union of every route's search shape.
      search: ((
        previous: Record<string, string | number | boolean | undefined>,
      ) => ({
        ...previous,
        reopen: undefined,
      })) as never,
      replace: true,
    })
  }, [canSubmit, canSign, navigate, reopenTask])

  return { readyReopen, handledReopen }
}

export function useLinkRecordLinks(recordId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (items: PickerItem[]) =>
      Promise.all(
        items.map((item) =>
          notebookDataClient.rpc('create_record_link', {
            p_source_record_id: recordId,
            p_target_kind: pickerRecordKind(item.kind),
            p_target_identifier: item.identifier,
            p_link_type: pickerLinkType(item.kind),
            p_target_record_id: item.id,
          }),
        ),
      ),
    onSuccess: (_result, items) => {
      void queryClient.invalidateQueries({
        queryKey: notebookQueryKeys.links(recordId),
      })

      void queryClient.invalidateQueries({
        queryKey: ['ui-port', 'experiment-links', recordId],
      })
      toast(
        items.length === 1
          ? t('notebook.notebookPage.recordLinked')
          : t('notebook.notebookPage.countRecordsLinked', {
              count: items.length,
            }),
      )
    },
    onError: () =>
      toast(t('notebook.notebookPage.couldNotLink'), {
        description: t('notebook.notebookPage.theRecordMayAlreadyDescription'),
      }),
  })
}

export function pickerRecordKind(kind: PickerItem['kind']): string {
  if (kind === 'Sample') return 'sample'

  if (kind === 'Material') return 'material'

  if (kind === 'Experiment') return 'experiment'

  return 'dataset'
}

export function pickerLinkType(kind: PickerItem['kind']): string {
  if (kind === 'Sample') return 'sample'

  if (kind === 'Material') return 'material'

  return 'general'
}

export function useFrozenReport({
  lockedAt,
  reviewActivity,
  embedded,
}: {
  lockedAt: string | null
  reviewActivity: string
  embedded: boolean
}) {
  return useReportFrozen(
    lockedAt ? true : reviewActivity === 'submitted' ? 'review' : false,
    embedded,
  )
}

export function useHeaderConnectivity() {
  const online = useIsOnline()
  const submitVariant = useRecordSubmitVariant()

  return { online, submitVariant }
}
