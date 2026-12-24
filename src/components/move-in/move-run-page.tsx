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
import { DescriptionList } from '#/components/ui/layout'
import { Progress } from '#/components/ui/progress'
import { SectionHeading } from '#/components/ui/section-heading'
import { Skeleton } from '#/components/ui/skeleton'
import { Stat, StatList } from '#/components/ui/stat-list'
import { Stepper } from '#/components/ui/stepper'
import { toast } from '#/components/ui/sonner'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { createDataClient } from '#/lib/data-client'
import { downloadTextFile } from '#/lib/download'
import { formatDay } from '#/lib/format-date'
import { formatCount } from '#/lib/move-in/format'
import { t } from '#/copy'
import {
  getLabMove,
  isMoveBusy,
  moveProgress,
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

function kindName(kind: string): string {
  switch (kind) {
    case 'people':
      return t('moveIn.run.kinds.people')
    case 'storage':
      return t('moveIn.run.kinds.storage')
    case 'projects':
      return t('moveIn.run.kinds.projects')
    case 'registry':
      return t('moveIn.run.kinds.registry')
    case 'samples':
      return t('moveIn.run.kinds.samples')
    case 'materials':
      return t('moveIn.run.kinds.materials')
    default:
      return kind
  }
}

function took(move: LabMove): string | null {
  if (!move.startedAt || !move.finishedAt) return null

  const seconds = Math.max(
    1,
    Math.round(
      (Date.parse(move.finishedAt) - Date.parse(move.startedAt)) / 1000,
    ),
  )

  return seconds < 90
    ? t('moveIn.done.seconds', { count: seconds })
    : t('moveIn.done.minutes', { count: Math.round(seconds / 60) })
}

export function reportText(move: LabMove): string {
  const lines = [
    `${t('moveIn.title')}: ${move.source}`,
    ...move.counts.map(
      (c) => `${kindName(c.kind)}: ${c.done} / ${c.total} (${c.failed} failed)`,
    ),
    '',
    ...move.failed.map(
      (f) =>
        `${kindName(f.kind)}\t${f.row ?? ''}\t${f.oldId ?? ''}\t${f.name ?? ''}\t${f.error ?? ''}`,
    ),
  ]

  return lines.join('\n')
}

function title(status: MoveStatus): string {
  if (status === 'done') return t('moveIn.doneTitle')

  if (status === 'undone') return t('moveIn.undoneTitle')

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
  const undo = useMutation(act((id) => undoLabMove(client, id), 'undone'))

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

  const { total } = moveProgress(move)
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
        {move.status === 'stopped' ? (
          <Notice tone="warn">{t('moveIn.run.stoppedNotice')}</Notice>
        ) : null}
        {query.isError ? (
          <Notice tone="warn">{t('moveIn.run.unreachable')}</Notice>
        ) : null}

        {finished ? (
          <StatList columns={4}>
            <Stat
              label={t('moveIn.done.broughtIn')}
              value={formatCount(move.status === 'undone' ? 0 : move.done)}
              tone="ok"
              size="title"
            />
            <Stat
              label={t('moveIn.done.failed')}
              value={formatCount(move.failedCount)}
              size="title"
            />
            <Stat
              label={t('moveIn.done.took')}
              value={took(move) ?? '—'}
              size="title"
            />
            <Stat
              label={t('moveIn.done.undoPossible')}
              value={t('moveIn.done.untilEdited')}
              detail={t('moveIn.done.undoDetail')}
              size="title"
            />
          </StatList>
        ) : null}

        {move.status === 'undone' ? (
          <Notice tone="info">
            {t('moveIn.done.undoneSummary', {
              count: formatCount(move.undone),
              kept: formatCount(move.kept),
            })}
          </Notice>
        ) : null}

        <div className="flex flex-col gap-4" data-testid="move-progress">
          {move.counts.map((c) => (
            <div key={c.kind} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2 text-body">
                <span>{kindName(c.kind)}</span>
                <span className="num text-label text-fg-muted">
                  {t('moveIn.run.progress', {
                    done: formatCount(c.done),
                    total: formatCount(c.total),
                  })}
                </span>
              </div>
              <Progress
                label={t('moveIn.run.progressLabel', {
                  kind: kindName(c.kind),
                  done: formatCount(c.done),
                  total: formatCount(c.total),
                })}
                value={c.done}
                max={Math.max(c.total, 1)}
                tone={
                  c.failed > 0
                    ? 'warning'
                    : c.done >= c.total
                      ? 'success'
                      : 'accent'
                }
              />
            </div>
          ))}
          {total === 0 ? <Skeleton className="h-6 w-full" /> : null}
        </div>

        {move.failed.length > 0 ? (
          <div className="flex flex-col gap-3">
            <SectionHeading description={t('moveIn.done.failuresHint')}>
              {t('moveIn.done.failures')}
            </SectionHeading>
            <TableBox>
              <Table caption={t('moveIn.done.failures')}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('moveIn.done.failKind')}</TableHead>
                    <TableHead>{t('moveIn.done.failItem')}</TableHead>
                    <TableHead>{t('moveIn.done.failReason')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {move.failed.map((f, i) => (
                    <TableRow key={`${f.kind}-${f.row}-${i}`}>
                      <TableCell>{kindName(f.kind)}</TableCell>
                      <TableCell>
                        {f.name ??
                          f.oldId ??
                          t('moveIn.done.row', { row: f.row ?? '' })}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {f.error}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableBox>
            {move.status === 'done' ? (
              <div>
                <Button onClick={() => resume.mutate()}>
                  {t('moveIn.done.tryAgain')}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {move.status === 'done' ? (
          <div className="flex flex-col gap-3">
            <SectionHeading>{t('moveIn.done.showTitle')}</SectionHeading>
            <DescriptionList
              labelWidth={140}
              items={[
                [t('moveIn.done.showId'), t('moveIn.done.exampleId')],
                [
                  t('moveIn.done.showCreated'),
                  `${move.createdAt ? formatDay(move.createdAt) : ''}, ${t('moveIn.done.exampleCreated', { source: move.source })}`,
                ],
                [
                  t('moveIn.done.showFirst'),
                  t('moveIn.done.exampleFirst', { source: move.source }),
                ],
              ]}
            />
          </div>
        ) : null}
      </div>
    </>
  )
}
