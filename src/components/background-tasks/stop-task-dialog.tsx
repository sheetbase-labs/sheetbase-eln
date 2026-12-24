import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
} from '#/components/ui/confirm-dialog'
import { t } from '#/copy'
import { formatCount } from '#/lib/format-numbers'
import { taskTitle } from '#/lib/background-tasks/client'
import type { BackgroundTask } from '#/lib/background-tasks/client'

export function StopTaskDialog({
  task,
  onOpenChange,
  onStop,
  onStopAndUndo,
}: {
  task: BackgroundTask | null
  onOpenChange: (open: boolean) => void
  onStop: (task: BackgroundTask) => void
  onStopAndUndo: (task: BackgroundTask) => void
}) {
  const done = task?.done ?? 0

  return (
    <ConfirmDialog open={task !== null} onOpenChange={onOpenChange}>
      <ConfirmDialogContent className="w-[min(480px,calc(100vw-32px))]">
        <ConfirmDialogHeader>
          <ConfirmDialogTitle>
            {t('backgroundTasks.stop.title', {
              title: task ? taskTitle(task).toLowerCase() : '',
            })}
          </ConfirmDialogTitle>
          <ConfirmDialogDescription>
            {task && done > 0
              ? t('backgroundTasks.stop.body', {
                  done: formatCount(done),
                  total: formatCount(task.total),
                  left: formatCount(Math.max(0, task.total - done)),
                })
              : t('backgroundTasks.stop.bodyNone')}
          </ConfirmDialogDescription>
        </ConfirmDialogHeader>
        <ConfirmDialogFooter>
          <ConfirmDialogCancel>
            {t('backgroundTasks.stop.keep')}
          </ConfirmDialogCancel>
          {task && done > 0 ? (
            <ConfirmDialogAction
              variant="danger-fill"
              onClick={() => onStopAndUndo(task)}
            >
              {t('backgroundTasks.stop.stopAndUndo', {
                done: formatCount(done),
              })}
            </ConfirmDialogAction>
          ) : null}
          <ConfirmDialogAction onClick={() => task && onStop(task)}>
            {t('backgroundTasks.stop.stop')}
          </ConfirmDialogAction>
        </ConfirmDialogFooter>
      </ConfirmDialogContent>
    </ConfirmDialog>
  )
}
