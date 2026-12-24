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
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { t } from '#/copy'
import { downloadTextFile } from '#/lib/download'
import { formatDay } from '#/lib/format-date'
import { ObjectLink } from '#/components/ui/object-link'
import type { LabMove, MovedExample } from '#/lib/move-in/client'
import { formatCount } from '#/lib/move-in/format'
import { kindName, reportText, took } from '#/lib/move-in/report'

export function DoneStats({ move }: { move: LabMove }) {
  return (
    <StatList columns={4}>
      <Stat
        label={t('moveIn.done.broughtIn')}
        value={formatCount(move.status === 'undone' ? 0 : move.done)}
        tone="ok"
        size="title"
      />
      <Stat
        label={t('moveIn.done.leftOut')}
        value={formatCount(move.leftOut)}
        size="title"
      />
      {move.failedCount > 0 ? (
        <Stat
          label={t('moveIn.done.failed')}
          value={formatCount(move.failedCount)}
          size="title"
        />
      ) : null}
      <Stat
        label={t('moveIn.done.took')}
        value={took(move) ?? '—'}
        size="title"
      />
      {move.status === 'done' ? (
        <Stat
          label={t('moveIn.done.undoPossible')}
          value={t('moveIn.done.untilEdited')}
          detail={t('moveIn.done.undoDetail')}
          size="title"
        />
      ) : null}
    </StatList>
  )
}

export function KindProgress({ move }: { move: LabMove }) {
  return (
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
      {move.counts.length === 0 ? <Skeleton className="h-6 w-full" /> : null}
    </div>
  )
}

export function FailureTable({
  move,
  onTryAgain,
}: {
  move: LabMove
  onTryAgain: () => void
}) {
  if (move.failed.length === 0) return null

  return (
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
            {move.failed.map((f) => (
              <TableRow key={`${f.kind}-${f.fileId}-${f.row}-${f.key}`}>
                <TableCell>{kindName(f.kind)}</TableCell>
                <TableCell>
                  {f.name ??
                    f.oldId ??
                    t('moveIn.done.row', { row: f.row ?? '' })}
                </TableCell>
                <TableCell className="whitespace-normal">{f.error}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableBox>
      {move.status === 'done' ? (
        <div>
          <Button onClick={onTryAgain}>{t('moveIn.done.tryAgain')}</Button>
        </div>
      ) : null}
    </div>
  )
}

/** One item the move really brought in, as its record shows it. */
export function ShownOnRecords({
  move,
  example,
}: {
  move: LabMove
  example: MovedExample | null | undefined
}) {
  if (!example) return null

  const firstMade = [
    example.firstMadeOn ? formatDay(example.firstMadeOn) : null,
    example.firstMadeBy
      ? t('moveIn.done.firstMadeBy', { name: example.firstMadeBy })
      : null,
  ].flatMap((part) => (part ? [part] : []))

  const items: Array<[string, React.ReactNode]> = [
    [
      t('moveIn.done.showId'),
      <>
        <ObjectLink
          kind={example.recordKind}
          id={example.recordId}
          identifier={example.identifier}
        />
        {example.oldId
          ? ` · ${t('moveIn.done.oldId', { id: example.oldId })}`
          : ''}
      </>,
    ],
    [
      t('moveIn.done.showCreated'),
      `${move.createdAt ? formatDay(move.createdAt) : ''}, ${t('moveIn.done.exampleCreated', { source: move.source })}`,
    ],
  ]

  if (firstMade.length > 0)
    items.push([
      t('moveIn.done.showFirst'),
      t('moveIn.done.firstMade', {
        details: firstMade.join(' '),
        source: move.source,
      }),
    ])

  return (
    <div className="flex flex-col gap-3">
      <SectionHeading>{t('moveIn.done.showTitle')}</SectionHeading>
      <DescriptionList labelWidth={140} items={items} />
    </div>
  )
}

export function RunActions({
  move,
  onStop,
  onResume,
  onUndo,
}: {
  move: LabMove
  onStop: () => void
  onResume: () => void
  onUndo: () => void
}) {
  return (
    <>
      {move.status === 'running' ? (
        <Button onClick={() => onStop()}>{t('moveIn.run.stop')}</Button>
      ) : null}
      {move.status === 'stopped' ? (
        <Button variant="primary" onClick={() => onResume()}>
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
                  onClick={() => onUndo()}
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
}

export function RunNotices({
  move,
  unreachable,
}: {
  move: LabMove
  unreachable: boolean
}) {
  return (
    <>
      {move.status === 'running' ? (
        <Notice tone="info">{t('moveIn.run.notice')}</Notice>
      ) : null}
      {move.status === 'undoing' ? (
        <Notice tone="info">{t('moveIn.run.undoingNotice')}</Notice>
      ) : null}
      {move.status === 'stopped' ? (
        <Notice tone="warn">{t('moveIn.run.stoppedNotice')}</Notice>
      ) : null}
      {unreachable ? (
        <Notice tone="warn">{t('moveIn.run.unreachable')}</Notice>
      ) : null}

      {move.status === 'undone' ? (
        <Notice tone="info">
          {t('moveIn.done.undoneSummary', {
            count: formatCount(move.undone),
            kept: formatCount(move.kept),
          })}
        </Notice>
      ) : null}
    </>
  )
}
