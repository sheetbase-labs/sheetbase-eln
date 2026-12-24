import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { SettingsHeader } from '#/components/settings/settings-page'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
  ConfirmDialogTrigger,
} from '#/components/ui/confirm-dialog'
import { Skeleton } from '#/components/ui/skeleton'
import { Stepper } from '#/components/ui/stepper'
import { toast } from '#/components/ui/sonner'
import { createDataClient } from '#/lib/data-client'
import { downloadTextFile } from '#/lib/download'
import { formatCount } from '#/lib/move-in/format'
import {
  DoneStats,
  FailureTable,
  KindProgress,
  ShownOnRecords,
} from './move-run-parts'
import { reportText } from '#/lib/move-in/report'
import { t } from '#/copy'
import {
  getLabMove,
  isMoveBusy,
  moveQueryKeys,
  resumeLabMove,
  stopLabMove,
  undoLabMove,
} from '#/lib/move-in/client'
import type { LabMove, MoveStatus } from '#/lib/move-in/client'
import { MOVE_STEPS } from '#/lib/move-in/draft'
import type { JsonObject } from '#/lib/workspace-admin'

const client = createDataClient()

const POLL_MS = 2_000

const messageOf = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause)

function title(status: MoveStatus): string {
  if (status === 'done') return t('moveIn.doneTitle')

  if (status === 'undone') return t('moveIn.undoneTitle')

  if (status === 'undoing') return t('moveIn.undoingTitle')

  if (status === 'stopped') return t('moveIn.stoppedTitle')

  return t('moveIn.movingTitle')
}

export function MoveRunPage({ moveId }: { moveId: string }) {
  const queryClient = useQueryClient()
  const key = moveQueryKeys.move(moveId)

  const query = useQuery({
    queryKey: key,
    queryFn: () => getLabMove(client, moveId),
    refetchInterval: (q) =>
      q.state.data && isMoveBusy(q.state.data) ? POLL_MS : false,
  })

  const move = query.data

  /** Show the new status at once; the database confirms it on the next read. */
  const show = (status: MoveStatus) =>
    queryClient.setQueryData<LabMove>(key, (m) => (m ? { ...m, status } : m))

  const act = (
    run: (id: string) => Promise<JsonObject>,
    shown: MoveStatus,
  ) => ({
    mutationFn: async () => {
      const before = queryClient.getQueryData<LabMove>(key)

      show(shown)

      try {
        await run(moveId)
      } catch (cause) {
        if (before) queryClient.setQueryData(key, before)
        throw cause
      }
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: key }),
    onError: (cause: unknown) => toast.error(messageOf(cause)),
  })

  const stop = useMutation(act((id) => stopLabMove(client, id), 'stopped'))
  const resume = useMutation(act((id) => resumeLabMove(client, id), 'running'))
  const undo = useMutation(act((id) => undoLabMove(client, id), 'undoing'))

  if (query.isError && !move) {
    return (
      <>
        <SettingsHeader title={t('moveIn.title')} />
        <div className="px-4 py-6 md:px-6">
          <Notice tone="bad">{t('moveIn.run.notFound')}</Notice>
        </div>
      </>
    )
  }

  if (!move) {
    return (
      <>
        <SettingsHeader title={t('moveIn.movingTitle')} />
        <div className="flex flex-col gap-3 px-4 py-6 md:px-6">
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-full" />
        </div>
      </>
    )
  }

  const finished = move.status === 'done' || move.status === 'undone'

  const actions = (
    <>
      {move.status === 'running' ? (
        <Button onClick={() => stop.mutate()}>{t('moveIn.run.stop')}</Button>
      ) : null}
      {move.status === 'stopped' ? (
        <Button variant="primary" onClick={() => resume.mutate()}>
          {t('moveIn.run.resume')}
        </Button>
      ) : null}
      {move.status === 'done' ? (
        <>
          <Button
            onClick={() =>
              downloadTextFile('move-in-report.txt', reportText(move))
            }
          >
            {t('moveIn.done.report')}
          </Button>
          <ConfirmDialog>
            <ConfirmDialogTrigger>
              <Button>{t('moveIn.done.undo')}</Button>
            </ConfirmDialogTrigger>
            <ConfirmDialogContent>
              <ConfirmDialogHeader>
                <ConfirmDialogTitle>
                  {t('moveIn.done.undoTitle')}
                </ConfirmDialogTitle>
                <ConfirmDialogDescription>
                  {t('moveIn.done.undoBody')}
                </ConfirmDialogDescription>
              </ConfirmDialogHeader>
              <ConfirmDialogFooter>
                <ConfirmDialogCancel>{t('moveIn.back')}</ConfirmDialogCancel>
                <ConfirmDialogAction
                  variant="danger-fill"
                  onClick={() => undo.mutate()}
                >
                  {t('moveIn.done.undoConfirm')}
                </ConfirmDialogAction>
              </ConfirmDialogFooter>
            </ConfirmDialogContent>
          </ConfirmDialog>
        </>
      ) : null}
    </>
  )

  return (
    <>
      <SettingsHeader title={title(move.status)} actions={actions}>
        {t('moveIn.fromNoPerson', { source: move.source })}
      </SettingsHeader>

      <div className="flex flex-col gap-6 px-4 py-6 md:px-6">
        <Stepper
          label={t('moveIn.title')}
          current={finished ? MOVE_STEPS.length + 1 : MOVE_STEPS.length}
          steps={MOVE_STEPS.map((s) => t(`moveIn.steps.${s}`))}
        />

        {move.status === 'running' ? (
          <Notice tone="info">{t('moveIn.run.notice')}</Notice>
        ) : null}
        {move.status === 'undoing' ? (
          <Notice tone="info">{t('moveIn.run.undoingNotice')}</Notice>
        ) : null}
        {move.status === 'stopped' ? (
          <Notice tone="warn">{t('moveIn.run.stoppedNotice')}</Notice>
        ) : null}
        {query.isError ? (
          <Notice tone="warn">{t('moveIn.run.unreachable')}</Notice>
        ) : null}

        {finished ? <DoneStats move={move} /> : null}

        {move.status === 'undone' ? (
          <Notice tone="info">
            {t('moveIn.done.undoneSummary', {
              count: formatCount(move.undone),
              kept: formatCount(move.kept),
            })}
          </Notice>
        ) : null}

        <KindProgress move={move} />

        <FailureTable move={move} onTryAgain={() => resume.mutate()} />

        {move.status === 'done' ? <ShownOnRecords move={move} /> : null}
      </div>
    </>
  )
}
