import { t } from '#/copy'
import { BoardStatus } from '#/features/pipelines/board/board'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableRow,
} from '#/components/ui/table'
import { SectionHeading } from '#/components/ui/section-heading'
import {
  dayAndTime,
  nextStarts,
  readsOnlyChanged,
} from '#/lib/pipelines/starts-view'
import type { StartRules } from '#/lib/pipelines/start-rules'
import type { PipelineScheduleWire } from '#/lib/pipelines/types'

export function NextStarts({
  schedules,
  rules,
  now,
  timeZone,
}: {
  schedules: PipelineScheduleWire[]
  rules: StartRules
  now: Date
  timeZone: string
}) {
  const next = nextStarts(schedules, rules, now, 3)
  const hasSnapshot = schedules.some((s) => s.enabled && s.kind === 'event')

  return (
    <section>
      <div className="h3row">
        <SectionHeading as="h3" level="small">
          {t('features.pipelineStarts.next.title')}
        </SectionHeading>
        <span className="muted" style={{ fontSize: 11 }}>
          {timeZone}
        </span>
      </div>
      {next.length === 0 ? (
        <div className="muted" style={{ fontSize: 12 }}>
          {t('features.pipelineStarts.next.none')}
        </div>
      ) : (
        <TableBox>
          <Table caption={t('features.pipelineStarts.next.title')}>
            <TableBody>
              {next.map((start) => {
                const schedule = schedules.find(
                  (s) => s.id === start.scheduleId,
                )

                return (
                  <TableRow
                    key={`${start.scheduleId}-${start.at.toISOString()}`}
                  >
                    <TableCell>{dayAndTime(start.at, timeZone)}</TableCell>
                    <TableCell className="whitespace-normal">
                      {t('features.pipelineStarts.composer.schedule')}
                      <div className="muted" style={{ fontSize: 11 }}>
                        {start.state === 'outside'
                          ? t('features.pipelineStarts.next.outsideWhy')
                          : start.onlyIfChanged ||
                              (schedule && readsOnlyChanged(schedule))
                            ? t('features.pipelineStarts.next.onlyIfChanged')
                            : t('features.pipelineStarts.next.anyTime')}
                      </div>
                    </TableCell>
                    <TableCell align="right">
                      <BoardStatus
                        tone={start.state === 'planned' ? 'none' : 'draft'}
                      >
                        {start.state === 'planned'
                          ? t('features.pipelineStarts.next.planned')
                          : t('features.pipelineStarts.next.outside')}
                      </BoardStatus>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </TableBox>
      )}
      {hasSnapshot ? (
        <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
          {t('features.pipelineStarts.next.snapshotsHint')}
        </div>
      ) : null}
    </section>
  )
}
