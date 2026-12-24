import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { StopTaskDialog } from '#/components/background-tasks/stop-task-dialog'
import { FailedTasksDialog } from '#/components/background-tasks/failed-tasks-dialog'
import { Button } from '#/components/ui/button'
import { Progress } from '#/components/ui/progress'
import { Row, RowList } from '#/components/ui/row'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import {
  backgroundTaskKeys,
  isOpen,
  retryBackgroundTask,
  startBackgroundExport,
  stopBackgroundTask,
  taskLine,
  taskTitle,
  undoBackgroundTask,
} from '#/lib/background-tasks/client'
import type { BackgroundTask } from '#/lib/background-tasks/client'
import type { DataClient } from '#/lib/data-client'
import { formatCount } from '#/lib/format-numbers'
import { isMoveBusy, moveProgress } from '#/lib/move-in/client'
import type { LabMove } from '#/lib/move-in/client'

/**
 * The "Background work" part of the bell panel: what is running (with its
 * bar), and for two days after, one line for what happened. A bar shows only
 * while something runs; colour is kept for what failed.
 */
export function BackgroundWork({
  tasks,
  client,
  startedAt,
  moves = [],
  now = new Date(),
}: {
  tasks: readonly BackgroundTask[]
  /** Lab move-ins that are running or stopped; they keep their own runner. */
  moves?: readonly LabMove[]
  client: DataClient
  startedAt: ReadonlyMap<string, number>
  now?: Date
}) {
  const queryClient = useQueryClient()
  const [stopping, setStopping] = useState<BackgroundTask | null>(null)
  const [failed, setFailed] = useState<BackgroundTask | null>(null)

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: backgroundTaskKeys.all })

  const fail = (message: string) => (error: Error) =>
    toast.error(message, {
      description: error.message,
    })

  const exportAgain = useMutation({
    mutationFn: (task: BackgroundTask) =>
      startBackgroundExport(client, String(task.params.project_id)),
    onSuccess: refresh,
    onError: fail(t('backgroundTasks.toast.couldNotStart')),
  })

  const stop = useMutation({
    mutationFn: (task: BackgroundTask) => stopBackgroundTask(client, task.id),
    onSuccess: refresh,
    onError: fail(t('backgroundTasks.toast.couldNotStart')),
  })

  const undo = useMutation({
    mutationFn: (task: BackgroundTask) => undoBackgroundTask(client, task.id),
    onSuccess: () => {
      toast(t('backgroundTasks.toast.undoStarted'))
      void refresh()
    },
    onError: fail(t('backgroundTasks.toast.couldNotUndo')),
  })

  const retry = useMutation({
    mutationFn: (task: BackgroundTask) => retryBackgroundTask(client, task.id),
    onSuccess: () => {
      toast(t('backgroundTasks.toast.retryStarted'))
      setFailed(null)
      void refresh()
    },
    onError: fail(t('backgroundTasks.toast.couldNotStart')),
  })

  const stopAndUndo = async (task: BackgroundTask) => {
    try {
      await stopBackgroundTask(client, task.id)
      await waitUntilStopped(client, task.id)
      await undoBackgroundTask(client, task.id)
      toast(t('backgroundTasks.toast.undoStarted'))
    } catch (error) {
      fail(t('backgroundTasks.toast.couldNotUndo'))(
        error instanceof Error ? error : new Error(),
      )
    } finally {
      void refresh()
    }
  }

  return (
    <section aria-label={t('backgroundTasks.section.title')}>
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <span className="text-heading">
          {t('backgroundTasks.section.title')}
        </span>
        <span className="text-caption text-fg-muted">
          {t('backgroundTasks.section.onlyYours')}
        </span>
      </div>
      {tasks.length === 0 && moves.length === 0 ? (
        <p className="m-0 px-3 pb-3 text-body text-fg-muted">
          {t('backgroundTasks.section.empty')}
        </p>
      ) : (
        <RowList divided>
          {tasks.map((task) => (
            <div key={task.id} data-testid="background-task">
              <Row
                title={<span className="text-body">{taskTitle(task)}</span>}
                meta={
                  <span
                    className={
                      task.failed > 0 && !isOpen(task)
                        ? 'text-warning-text'
                        : undefined
                    }
                  >
                    {taskLine(task, now, startedAt.get(task.id))}
                  </span>
                }
                trailing={
                  <TaskAction
                    task={task}
                    onStop={() =>
                      task.kind === 'export_project'
                        ? stop.mutate(task)
                        : setStopping(task)
                    }
                    onUndo={() => undo.mutate(task)}
                    onFailed={() => setFailed(task)}
                    onExportAgain={() => exportAgain.mutate(task)}
                  />
                }
              />
              {isOpen(task) ? (
                <div className="px-2 pb-2">
                  <Progress
                    label={taskTitle(task)}
                    value={task.done + task.failed}
                    max={Math.max(task.total, 1)}
                    tone={task.failed > 0 ? 'warning' : 'accent'}
                  />
                </div>
              ) : null}
            </div>
          ))}
        </RowList>
      )}
      {moves.length > 0 ? (
        <RowList divided>
          {moves.map((move) => (
            <MoveRow key={move.id} move={move} />
          ))}
        </RowList>
      ) : null}
      <StopTaskDialog
        task={stopping}
        onOpenChange={(open) => {
          if (!open) setStopping(null)
        }}
        onStop={(task) => stop.mutate(task)}
        onStopAndUndo={(task) => void stopAndUndo(task)}
      />
      <FailedTasksDialog
        task={failed}
        client={client}
        onOpenChange={(open) => {
          if (!open) setFailed(null)
        }}
        onRetry={(task) => retry.mutate(task)}
      />
    </section>
  )
}

/**
 * A lab move-in. It has its own runner and its own page; the bell only shows
 * how far it is and links there.
 */
function MoveRow({ move }: { move: LabMove }) {
  const progress = moveProgress(move)

  const line = isMoveBusy(move)
    ? t(
        move.status === 'undoing'
          ? 'backgroundTasks.move.undoing'
          : 'backgroundTasks.move.running',
        {
          done: formatCount(progress.done),
          total: formatCount(progress.total),
        },
      )
    : t('backgroundTasks.move.stopped', {
        done: formatCount(progress.done),
        total: formatCount(progress.total),
      })

  return (
    <div data-testid="background-move">
      <Row
        title={
          <span className="text-body">
            {t('backgroundTasks.move.title', {
              source: move.source || t('backgroundTasks.move.fallbackSource'),
            })}
          </span>
        }
        meta={<span>{line}</span>}
        trailing={
          <Button
            variant="quiet"
            size="sm"
            nativeButton={false}
            render={
              <Link
                to="/settings/lab/move-in/$moveId"
                params={{ moveId: move.id }}
              />
            }
          >
            {t('backgroundTasks.move.open')}
          </Button>
        }
      />
      {isMoveBusy(move) ? (
        <div className="px-2 pb-2">
          <Progress
            label={t('backgroundTasks.move.title', { source: move.source })}
            value={progress.done}
            max={Math.max(progress.total, 1)}
            tone={move.failedCount > 0 ? 'warning' : 'accent'}
          />
        </div>
      ) : null}
    </div>
  )
}

function TaskAction({
  task,
  onStop,
  onUndo,
  onFailed,
  onExportAgain,
}: {
  task: BackgroundTask
  onStop: () => void
  onUndo: () => void
  onFailed: () => void
  onExportAgain: () => void
}) {
  if (task.state === 'queued' || task.state === 'running') {
    return (
      <Button variant="quiet" size="sm" onClick={onStop}>
        {t('backgroundTasks.actions.stop')}
      </Button>
    )
  }

  if (task.kind === 'export_project' && !isOpen(task)) {
    if (task.result?.expired) {
      return (
        <Button variant="quiet" size="sm" onClick={onExportAgain}>
          {t('backgroundTasks.actions.exportAgain')}
        </Button>
      )
    }

    return task.result?.ready ? (
      <Button
        variant="quiet"
        size="sm"
        nativeButton={false}
        render={
          <a
            href={`/api/background-tasks/${task.id}/file`}
            aria-label={t('backgroundTasks.actions.download')}
          />
        }
      >
        {t('backgroundTasks.actions.download')}
      </Button>
    ) : null
  }

  if (task.failed > 0 && !isOpen(task)) {
    return (
      <Button variant="quiet" size="sm" onClick={onFailed}>
        {t('backgroundTasks.actions.seeFailed')}
      </Button>
    )
  }

  if (
    !isOpen(task) &&
    !task.undone &&
    task.kind !== 'revert' &&
    task.kind !== 'export_project' &&
    task.kind !== 'move_location' &&
    task.done > 0
  ) {
    return (
      <Button variant="quiet" size="sm" onClick={onUndo}>
        {t('backgroundTasks.actions.undo')}
      </Button>
    )
  }

  return null
}

async function waitUntilStopped(
  client: DataClient,
  taskId: string,
): Promise<void> {
  const { fetchBackgroundTask } = await import('#/lib/background-tasks/client')

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const detail = await fetchBackgroundTask(client, taskId)

    if (detail.state === 'stopped' || detail.state === 'done') return
    await new Promise((resolve) => setTimeout(resolve, 500))
  }

  throw new Error(
    'The task is still finishing its batch. Try Undo in a moment.',
  )
}
