import { useQuery } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Notice } from '#/components/ui/alert'
import { ObjectLink } from '#/components/ui/object-link'
import { LoadingBlock } from '#/components/ui/page-skeleton'
import { Row, RowList } from '#/components/ui/row'
import { t } from '#/copy'
import {
  backgroundTaskKeys,
  failureReason,
  fetchBackgroundTask,
  taskTitle,
} from '#/lib/background-tasks/client'
import type { BackgroundTask } from '#/lib/background-tasks/client'
import type { DataClient } from '#/lib/data-client'
import { downloadTextFile } from '#/lib/download'
import { formatCount } from '#/lib/format-numbers'

const SHOWN = 100

const csvCell = (value: string) => `"${value.replaceAll('"', '""')}"`

export function FailedTasksDialog({
  task,
  client,
  onOpenChange,
  onRetry,
}: {
  task: BackgroundTask | null
  client: DataClient
  onOpenChange: (open: boolean) => void
  onRetry: (task: BackgroundTask) => void
}) {
  const detail = useQuery({
    queryKey: backgroundTaskKeys.detail(task?.id ?? ''),
    queryFn: () => fetchBackgroundTask(client, task?.id ?? ''),
    enabled: task !== null,
  })

  const failures = detail.data?.failures ?? []
  const retryable = failures.filter((failure) => failure.canRetry).length

  return (
    <Dialog open={task !== null} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(560px,calc(100vw-32px))]">
        <DialogHeader
          title={t('backgroundTasks.failed.title', {
            count: task?.failed ?? 0,
          })}
          description={
            task
              ? t('backgroundTasks.failed.description', {
                  title: taskTitle(task),
                  done: formatCount(task.done),
                })
              : undefined
          }
        />
        <DialogBody>
          {detail.isPending ? (
            <LoadingBlock label={t('backgroundTasks.failed.loading')} />
          ) : (
            <>
              <RowList divided density="card">
                {failures.slice(0, SHOWN).map((failure) => (
                  <Row
                    key={failure.recordId}
                    title={
                      <ObjectLink
                        kind={failure.recordKind ?? 'record'}
                        id={failure.recordId}
                        identifier={failure.identifier}
                      />
                    }
                    meta={failureReason(failure)}
                    trailing={
                      failure.canRetry ? (
                        <span className="text-caption text-fg-muted">
                          {t('backgroundTasks.failed.canTryAgain')}
                        </span>
                      ) : (
                        <ObjectLink
                          kind={failure.recordKind ?? 'record'}
                          id={failure.recordId}
                          identifier={failure.identifier}
                          mono={false}
                          className="text-caption"
                        >
                          {t('backgroundTasks.failed.open')}
                        </ObjectLink>
                      )
                    }
                  />
                ))}
              </RowList>
              {failures.length > SHOWN ? (
                <Notice tone="info">
                  {t('backgroundTasks.failed.more', {
                    shown: SHOWN,
                    count: formatCount(failures.length),
                  })}
                </Notice>
              ) : null}
            </>
          )}
        </DialogBody>
        <DialogFooter>
          <Button
            disabled={failures.length === 0}
            onClick={() =>
              downloadTextFile(
                t('backgroundTasks.failed.fileName'),
                [
                  t('backgroundTasks.failed.csvHead'),
                  ...failures.map(
                    (failure) =>
                      `${csvCell(failure.identifier ?? failure.recordId)},${csvCell(failureReason(failure))}`,
                  ),
                ].join('\n'),
                'text/csv',
              )
            }
          >
            {t('backgroundTasks.failed.download')}
          </Button>
          {retryable > 0 && task ? (
            <Button onClick={() => onRetry(task)}>
              {t('backgroundTasks.failed.tryAgain', { count: retryable })}
            </Button>
          ) : null}
          <DialogClose render={<Button variant="primary" />}>
            {t('backgroundTasks.failed.done')}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
