import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import { createDataClient } from '#/lib/data-client'
import {
  addLabMoveItems,
  createLabMove,
  labMoveAlreadyIn,
  moveQueryKeys,
  startLabMove,
} from '#/lib/move-in/client'
import {
  needsProject,
  needsRoom,
  resetDraft,
  runCheck,
  setCheck,
} from '#/lib/move-in/draft'
import type { MoveDraft, MoveStep } from '#/lib/move-in/draft'
import { formatCount } from '#/lib/move-in/format'
import { MOVE_ITEM_LIMIT } from '#/lib/move-in/kinds'
import { uploadMoveFiles } from '#/lib/move-in/upload'

const client = createDataClient()

const messageOf = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause)

/**
 * The check runs on the whole set of files, so it runs again whenever
 * anything it depends on changes while the Check step is open.
 */
export function useCheckRun(step: MoveStep, draft: MoveDraft): string | null {
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (step !== 'check' || draft.check) return

    const run = { cancelled: false }

    setError(null)
    void (async () => {
      try {
        const known = await labMoveAlreadyIn(
          client,
          draft.source.trim() || t('moveIn.title'),
          [
            ...new Set([
              ...draft.files.map((f) => f.kind),
              ...draft.attachments.map((a) => a.kind),
            ]),
          ],
        )

        if (!run.cancelled) setCheck(runCheck(draft, known))
      } catch (cause) {
        if (!run.cancelled) setError(messageOf(cause))
      }
    })()

    return () => {
      run.cancelled = true
    }
  }, [step, draft])

  return error
}

/** Save the checked items as a move and hand it to the background run. */
export function useStartMove(draft: MoveDraft) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async () => {
      const check = draft.check

      if (!check) throw new Error(t('moveIn.start.nothing'))

      const id = await createLabMove(client, {
        source: draft.source.trim() || t('moveIn.title'),
        projectId: draft.projectId,
        storageRoomId: draft.storageRoomId,
        leftOut: check.leftOut,
        alreadyIn: check.alreadyIn,
      })

      const files =
        check.files.length > 0 && draft.projectId
          ? await uploadMoveFiles(
              check.files,
              draft.attachments,
              draft.projectId,
              {
                authorize: t('moveIn.start.uploadRefused'),
                upload: t('moveIn.start.uploadFailed'),
              },
            )
          : []

      await addLabMoveItems(client, id, [...check.items, ...files])
      await startLabMove(client, id)

      return id
    },
    onSuccess: (id) => {
      resetDraft()
      void navigate({
        to: '/settings/lab/move-in/$moveId',
        params: { moveId: id },
      })
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: moveQueryKeys.list }),
    onError: (cause) =>
      toast.error(t('moveIn.start.failed', { reason: messageOf(cause) })),
  })
}

export type PrimaryAction = {
  label: string
  disabled: boolean
  onClick: () => void
}

type PrimaryInput = {
  draft: MoveDraft
  total: number
  loading: boolean
  missingName: boolean
  pending: boolean
  go: (step: MoveStep) => void
  start: () => void
}

function checkAction(input: PrimaryInput): PrimaryAction {
  const check = input.draft.check
  const ready = (check?.items.length ?? 0) + (check?.files.length ?? 0)

  return {
    label: input.pending
      ? t('moveIn.start.saving')
      : t('moveIn.next.check', { count: formatCount(ready) }),
    disabled:
      !check ||
      check.tooMany ||
      check.needYou > 0 ||
      ready === 0 ||
      input.pending,
    onClick: input.start,
  }
}

/** The one main button of a step, or none on the last. */
export function primaryAction(
  step: MoveStep,
  input: PrimaryInput,
): PrimaryAction | null {
  const { draft } = input

  if (step === 'files')
    return {
      label: t('moveIn.next.files'),
      disabled:
        (draft.files.length === 0 && draft.attachments.length === 0) ||
        input.total > MOVE_ITEM_LIMIT ||
        input.loading ||
        (needsRoom(draft.files) && !draft.storageRoomId) ||
        (needsProject(draft.files, draft.attachments) && !draft.projectId),
      onClick: () => input.go('columns'),
    }

  if (step === 'columns')
    return {
      label: t('moveIn.next.columns'),
      disabled: input.missingName,
      onClick: () => input.go('values'),
    }

  if (step === 'values')
    return {
      label: t('moveIn.next.values'),
      disabled: false,
      onClick: () => input.go('check'),
    }

  if (step === 'check') return checkAction(input)

  return null
}
