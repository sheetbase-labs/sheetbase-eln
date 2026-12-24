import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'

import { Notice } from '#/components/ui/alert'

import { SettingsHeader } from '#/components/settings/settings-page'
import { Button } from '#/components/ui/button'
import { Stepper } from '#/components/ui/stepper'
import { createDataClient } from '#/lib/data-client'
import { t } from '#/copy'
import { REQUIRED_TARGETS, MOVE_ITEM_LIMIT } from '#/lib/move-in/kinds'
import {
  addLabMoveItems,
  createLabMove,
  labMoveAlreadyIn,
  openLabMoves,
  startLabMove,
} from '#/lib/move-in/client'
import {
  MOVE_STEPS,
  draftItemCount,
  needsProject,
  needsRoom,
  resetDraft,
  runCheck,
  setCheck,
  updateDraft,
  useDraft,
  valueRows,
} from '#/lib/move-in/draft'
import type { MoveStep } from '#/lib/move-in/draft'
import { formatCount } from '#/lib/move-in/format'
import { toast } from '#/components/ui/sonner'
import { CheckStep } from './check-step'
import { ColumnsStep } from './columns-step'
import { FilesStep } from './files-step'
import { guessChoices, useMoveOptions } from './move-options'
import { ValuesStep } from './values-step'

const client = createDataClient()

const messageOf = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause)

export function MoveInPage({ workspaceId }: { workspaceId: string }) {
  const draft = useDraft()
  const navigate = useNavigate()
  const options = useMoveOptions(workspaceId)
  const [step, setStep] = useState<MoveStep>('files')
  const [checkError, setCheckError] = useState<string | null>(null)
  const index = MOVE_STEPS.indexOf(step)

  const open = useQuery({
    queryKey: ['lab-moves', 'open'],
    queryFn: () => openLabMoves(client),
  })

  const rows = useMemo(() => valueRows(draft.files), [draft.files])
  const total = draftItemCount(draft.files)

  // The check runs on the whole set of files, so it runs again whenever
  // anything it depends on changes while the Check step is open.
  useEffect(() => {
    if (step !== 'check' || draft.check) return
    let cancelled = false

    setCheckError(null)
    void (async () => {
      try {
        const known = await labMoveAlreadyIn(
          client,
          draft.source.trim() || t('moveIn.title'),
          [...new Set(draft.files.map((f) => f.kind))],
        )

        if (!cancelled) setCheck(runCheck(draft, known))
      } catch (cause) {
        if (!cancelled) setCheckError(messageOf(cause))
      }
    })()

    return () => {
      cancelled = true
    }
  }, [step, draft])

  const start = useMutation({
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

      await addLabMoveItems(client, id, check.items)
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
    onError: (cause) =>
      toast.error(t('moveIn.start.failed', { reason: messageOf(cause) })),
  })

  const missingName = draft.files.some((file) =>
    REQUIRED_TARGETS[file.kind].every(
      (target) => !file.columns.some((c) => c.target === target),
    ),
  )

  const go = (next: MoveStep) => {
    if (next === 'values') {
      // A first guess for every value that has no choice yet.
      updateDraft((d) => {
        const guesses = guessChoices(rows, options, (target) =>
          d.files.some(
            (f) =>
              (target === 'firstMadeBy' && f.kind === 'people') ||
              (target === 'project' && f.kind === 'projects'),
          ),
        )

        const choices = new Map(d.choices)

        for (const [key, choice] of guesses)
          if (!choices.has(key)) choices.set(key, choice)

        return { ...d, choices }
      })
    }

    setStep(next)
  }

  const check = draft.check
  const readyCount = check?.items.length ?? 0

  const primary: Record<
    MoveStep,
    { label: string; disabled: boolean; onClick: () => void } | null
  > = {
    files: {
      label: t('moveIn.next.files'),
      disabled:
        draft.files.length === 0 ||
        total > MOVE_ITEM_LIMIT ||
        options.loading ||
        (needsRoom(draft.files) && !draft.storageRoomId) ||
        (needsProject(draft.files) && !draft.projectId),
      onClick: () => go('columns'),
    },
    columns: {
      label: t('moveIn.next.columns'),
      disabled: missingName,
      onClick: () => go('values'),
    },
    values: {
      label: t('moveIn.next.values'),
      disabled: false,
      onClick: () => go('check'),
    },
    check: {
      label: start.isPending
        ? t('moveIn.start.saving')
        : t('moveIn.next.check', { count: formatCount(readyCount) }),
      disabled:
        !check ||
        check.tooMany ||
        check.needYou > 0 ||
        readyCount === 0 ||
        start.isPending,
      onClick: () => start.mutate(),
    },
    move: null,
  }

  const action = primary[step]

  return (
    <>
      <SettingsHeader
        title={t('moveIn.title')}
        actions={
          <>
            {index > 0 ? (
              <Button
                variant="secondary"
                disabled={start.isPending}
                onClick={() => setStep(MOVE_STEPS[index - 1])}
              >
                {t('moveIn.back')}
              </Button>
            ) : null}
            {action ? (
              <Button
                variant="primary"
                disabled={action.disabled}
                onClick={action.onClick}
              >
                {action.label}
              </Button>
            ) : null}
          </>
        }
      >
        {draft.source
          ? t('moveIn.fromNoPerson', { source: draft.source })
          : null}
      </SettingsHeader>
      {open.data?.map((move) => (
        <div key={move.id} className="px-4 pt-5 md:px-6">
          <Notice
            tone="warn"
            action={
              <Button
                size="sm"
                nativeButton={false}
                render={
                  <Link
                    to="/settings/lab/move-in/$moveId"
                    params={{ moveId: move.id }}
                  />
                }
              >
                {t('moveIn.rerun.openAction')}
              </Button>
            }
          >
            {t('moveIn.rerun.open')}: {move.source}
          </Notice>
        </div>
      ))}
      <div className="px-4 pt-5 md:px-6">
        <Stepper
          label={t('moveIn.title')}
          current={index + 1}
          steps={MOVE_STEPS.map((s) => t(`moveIn.steps.${s}`))}
        />
      </div>
      {step === 'files' ? (
        <FilesStep draft={draft} check={check} options={options} />
      ) : null}
      {step === 'columns' ? <ColumnsStep draft={draft} /> : null}
      {step === 'values' ? (
        <ValuesStep draft={draft} rows={rows} options={options} />
      ) : null}
      {step === 'check' ? (
        <CheckStep draft={draft} check={check} error={checkError} />
      ) : null}
    </>
  )
}
