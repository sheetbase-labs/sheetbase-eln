import { useQuery } from '@tanstack/react-query'

import { SettingsHeader } from '#/components/settings/settings-page'
import { createDataClient } from '#/lib/data-client'
import { RecordUnavailable } from '#/components/ui/record-unavailable'
import { Skeleton } from '#/components/ui/skeleton'
import { Stepper } from '#/components/ui/stepper'
import {
  DoneStats,
  FailureTable,
  KindProgress,
  RunActions,
  RunNotices,
  ShownOnRecords,
} from './move-run-parts'
import { useMoveActions } from './use-move-actions'
import { t } from '#/copy'
import {
  getLabMove,
  isMoveBusy,
  movedExample,
  moveQueryKeys,
} from '#/lib/move-in/client'
import type { MoveStatus } from '#/lib/move-in/client'
import { MOVE_STEPS } from '#/lib/move-in/draft'

const client = createDataClient()

const POLL_MS = 2_000

function title(status: MoveStatus): string {
  if (status === 'done') return t('moveIn.doneTitle')

  if (status === 'undone') return t('moveIn.undoneTitle')

  if (status === 'undoing') return t('moveIn.undoingTitle')

  if (status === 'stopped') return t('moveIn.stoppedTitle')

  return t('moveIn.movingTitle')
}

export function MoveRunPage({ moveId }: { moveId: string }) {
  const key = moveQueryKeys.move(moveId)

  const query = useQuery({
    queryKey: key,
    queryFn: () => getLabMove(client, moveId),
    refetchInterval: (q) =>
      q.state.data && isMoveBusy(q.state.data) ? POLL_MS : false,
  })

  const move = query.data

  const example = useQuery({
    queryKey: moveQueryKeys.example(moveId),
    queryFn: () => movedExample(client, moveId),
    enabled: move?.status === 'done',
  })

  const { stop, resume, undo } = useMoveActions(moveId)

  if (query.isError && !move) {
    return (
      <>
        <SettingsHeader title={t('moveIn.title')} />
        <RecordUnavailable
          query={query}
          what={t('settings.uiKit.recordUnavailable.move')}
          back={{ to: '/settings/lab/move-in', label: t('moveIn.title') }}
        />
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

  return (
    <>
      <SettingsHeader
        title={title(move.status)}
        actions={
          <RunActions
            move={move}
            onStop={() => stop.mutate()}
            onResume={() => resume.mutate()}
            onUndo={() => undo.mutate()}
          />
        }
      >
        {t('moveIn.fromNoPerson', { source: move.source })}
      </SettingsHeader>

      <div className="flex flex-col gap-6 px-4 py-6 md:px-6">
        <Stepper
          label={t('moveIn.title')}
          current={finished ? MOVE_STEPS.length + 1 : MOVE_STEPS.length}
          steps={MOVE_STEPS.map((s) => t(`moveIn.steps.${s}`))}
        />

        <RunNotices move={move} unreachable={query.isError} />

        {finished ? <DoneStats move={move} /> : null}

        <KindProgress move={move} />

        <FailureTable move={move} onTryAgain={() => resume.mutate()} />

        {move.status === 'done' ? (
          <ShownOnRecords move={move} example={example.data} />
        ) : null}
      </div>
    </>
  )
}
