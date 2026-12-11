import { Icon } from '#/components/icons'
import { t } from '#/copy'
import { cn } from '#/lib/utils'
import { now as appNow } from '#/lib/clock'
import { formatDate, formatDay, formatRange } from '#/lib/format-date'
import {
  LABEL_ROW,
  MILESTONE_SCALES,
  labelRows,
  phaseBands,
  timelineTicks,
  timelineWindow,
} from './milestone-timeline-data'
import type {
  MilestoneScale,
  PlanDependency,
  PlanMilestone,
  PlanPhase,
} from './milestone-timeline-data'

const RISK_FILL: Record<PlanMilestone['risk'], string> = {
  done: 'bg-success',
  late: 'bg-danger',
  at_risk: 'bg-warning',
  on_track: 'bg-link',
  unknown: 'bg-border-strong',
}

const RISK_KEY = {
  done: 'done',
  late: 'late',
  at_risk: 'atRisk',
  on_track: 'onTrack',
  unknown: 'unknown',
} as const

const riskLabel = (risk: PlanMilestone['risk']) =>
  t(`projects.milestoneTimeline.risk.${RISK_KEY[risk]}`)

const BAND_HEIGHT = 66
const HEADER_HEIGHT = 24

const BAND_CENTRE = 22

function TimelineHeader({
  milestones,
  scale,
  onScaleChange,
}: {
  milestones: PlanMilestone[]
  scale: MilestoneScale
  onScaleChange: (scale: MilestoneScale) => void
}) {
  const finished = milestones.filter((m) => m.status === 'completed').length

  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
      <div
        role="radiogroup"
        aria-label={t('projects.milestoneTimeline.scaleLabel')}
        className="inline-flex rounded-md border border-border bg-surface p-0.5"
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          const index = MILESTONE_SCALES.findIndex((s) => s.value === scale)

          const next =
            MILESTONE_SCALES[
              (index + (event.key === 'ArrowRight' ? 1 : -1) + 2) %
                MILESTONE_SCALES.length
            ]

          onScaleChange(next.value)
        }}
      >
        {MILESTONE_SCALES.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={option.value === scale}
            tabIndex={option.value === scale ? 0 : -1}
            onClick={() => onScaleChange(option.value)}
            className={cn(
              'h-6 cursor-pointer rounded border-0 bg-transparent px-2.5 text-label font-medium',
              option.value === scale
                ? 'bg-surface-hover text-fg'
                : 'text-fg-muted hover:text-fg',
            )}
          >
            {t(`projects.milestoneTimeline.scales.${option.value}`)}
          </button>
        ))}
      </div>
      <p className="m-0 text-label text-fg-muted">
        {t('projects.milestoneTimeline.summary', {
          finished,
          total: milestones.length,
          late: milestones.filter((m) => m.risk === 'late').length,
          atRisk: milestones.filter((m) => m.risk === 'at_risk').length,
        })}
      </p>
    </div>
  )
}

export function MilestoneTimeline({
  milestones,
  phases,
  dependencies,
  scale,
  onScaleChange,
  selectedId,
  onSelect,
  now = appNow().getTime(),
  laneName,
}: {
  milestones: PlanMilestone[]
  phases: PlanPhase[]
  dependencies: PlanDependency[]
  scale: MilestoneScale
  onScaleChange: (scale: MilestoneScale) => void
  selectedId: string | null
  onSelect: (id: string) => void
  now?: number
  /** What to call the lane of milestones that are in no phase. */
  laneName?: string
}) {
  const dated = milestones.filter((m) => m.dueAt)

  if (dated.length === 0) return null

  const { start, end } = timelineWindow(
    dated.map((m) => Date.parse(m.dueAt!)),
    now,
    scale,
  )

  const width = end - start || 1
  const at = (time: number) => ((time - start) / width) * 100
  const ticks = timelineTicks(start, end, scale)
  const bands = phaseBands(milestones, phases, laneName)
  const rowOf = new Map<string, number>()
  bands.forEach((band, index) => {
    band.milestones.forEach((m) => rowOf.set(m.id, index))
  })
  const visible = new Set(milestones.map((m) => m.id))

  const edges = dependencies.filter(
    (d) => visible.has(d.predecessorId) && visible.has(d.successorId),
  )

  const todayLabel = formatDay(new Date(now))

  return (
    <section
      aria-label={t('projects.milestoneTimeline.label')}
      className="mb-3 max-md:hidden"
    >
      <TimelineHeader
        milestones={milestones}
        scale={scale}
        onScaleChange={onScaleChange}
      />

      <div className="relative overflow-hidden rounded-md border border-border bg-surface-muted/40">
        <div className="absolute top-0 bottom-0 right-3 left-[140px]">
          <div className="absolute inset-0">
            {ticks.map((tick) => (
              <span
                key={tick.at}
                className="absolute top-0 bottom-0 border-l border-border-subtle"
                style={{ left: `${at(tick.at)}%` }}
              >
                <span className="absolute top-1 left-1 text-caption whitespace-nowrap text-fg-muted">
                  {tick.label}
                </span>
              </span>
            ))}
          </div>
          {/* Path data takes numbers, not percentages: x is a 0-100 share of
              the scale (the box stretches it), y is in pixels. */}
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            viewBox={`0 0 100 ${HEADER_HEIGHT + bands.length * BAND_HEIGHT}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {edges.map((edge) => {
              const from = dated.find((m) => m.id === edge.predecessorId)
              const to = dated.find((m) => m.id === edge.successorId)

              if (!from || !to) return null
              const x1 = at(Date.parse(from.dueAt!))
              const x2 = at(Date.parse(to.dueAt!))

              const y1 =
                (rowOf.get(from.id) ?? 0) * BAND_HEIGHT +
                HEADER_HEIGHT +
                BAND_CENTRE

              const y2 =
                (rowOf.get(to.id) ?? 0) * BAND_HEIGHT +
                HEADER_HEIGHT +
                BAND_CENTRE

              const mid = (x1 + x2) / 2

              return (
                <path
                  key={edge.id}
                  data-dependency={edge.id}
                  d={`M ${x1} ${y1} H ${mid} V ${y2} H ${x2}`}
                  fill="none"
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                  className="stroke-border-strong"
                />
              )
            })}
          </svg>
          <div
            data-today=""
            className="absolute top-0 bottom-0 border-l border-dashed border-fg-muted"
            style={{ left: `${at(now)}%` }}
          >
            <span className="absolute top-1 ml-1 rounded-[3px] bg-inverse px-1 text-caption whitespace-nowrap text-inverse-foreground">
              {t('projects.milestoneTimeline.today', { date: todayLabel })}
            </span>
          </div>
        </div>

        <div
          className="grid grid-cols-[140px_minmax(0,1fr)] items-center border-b border-border-subtle"
          style={{ height: HEADER_HEIGHT }}
        >
          <div className="px-3 text-caption text-fg-muted">
            {t('projects.milestoneTimeline.phase')}
          </div>
        </div>
        {bands.map((band) => {
          const rows = labelRows(
            band.milestones.flatMap((m) =>
              m.dueAt ? [{ id: m.id, percent: at(Date.parse(m.dueAt)) }] : [],
            ),
          )

          return (
            <div
              key={band.id}
              style={{ height: BAND_HEIGHT }}
              className="grid grid-cols-[140px_minmax(0,1fr)] items-center border-b border-border-subtle last:border-b-0"
            >
              <div className="min-w-0 px-3">
                <div className="truncate text-label font-medium">
                  {band.name}
                </div>
                <div className="truncate text-caption text-fg-muted">
                  {band.start
                    ? formatRange(new Date(band.start), new Date(band.end))
                    : t('projects.milestoneTimeline.noDates')}
                </div>
              </div>
              <div className="relative mr-3 h-full">
                {band.start ? (
                  <span
                    aria-hidden="true"
                    data-band={band.id}
                    className={cn(
                      'absolute h-2 -translate-y-1/2 rounded-full',
                      band.end < now
                        ? band.milestones.every((m) => m.status === 'completed')
                          ? 'bg-success-wash'
                          : 'bg-danger-wash'
                        : band.start <= now && now <= band.end
                          ? 'bg-selection'
                          : 'bg-surface-hover',
                    )}
                    style={{
                      top: BAND_CENTRE,
                      left: `${at(band.start)}%`,
                      width: `${Math.max(at(band.end) - at(band.start), 1)}%`,
                    }}
                  />
                ) : null}
                {band.milestones.map((milestone) =>
                  milestone.dueAt && rows.has(milestone.id) ? (
                    <span
                      key={`${milestone.id}-label`}
                      aria-hidden="true"
                      className="pointer-events-none absolute max-w-[140px] -translate-x-1/2 truncate text-caption text-fg-muted"
                      style={{
                        top:
                          BAND_CENTRE +
                          12 +
                          (rows.get(milestone.id) ?? 0) * LABEL_ROW,
                        left: `${at(Date.parse(milestone.dueAt))}%`,
                      }}
                    >
                      {milestone.title}
                    </span>
                  ) : null,
                )}
                {band.milestones.map((milestone) => {
                  if (!milestone.dueAt) return null
                  const label = milestone.title

                  return (
                    <button
                      key={milestone.id}
                      type="button"
                      title={t('projects.milestoneTimeline.markerTitle', {
                        title: label,
                        date: formatDate(milestone.dueAt),
                        risk: riskLabel(milestone.risk),
                      })}
                      aria-label={t('projects.milestoneTimeline.markerLabel', {
                        title: label,
                        date: formatDate(milestone.dueAt),
                        risk: riskLabel(milestone.risk),
                      })}
                      aria-pressed={milestone.id === selectedId}
                      onClick={() => onSelect(milestone.id)}
                      className={cn(
                        'absolute size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 cursor-pointer border-0 p-0',
                        RISK_FILL[milestone.risk],
                        milestone.clientVisible && 'ring-2 ring-focus',
                        milestone.id === selectedId && 'ring-2 ring-fg',
                      )}
                      style={{
                        top: BAND_CENTRE,
                        left: `${at(Date.parse(milestone.dueAt))}%`,
                      }}
                    />
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      <p className="mt-2 mb-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-fg-muted">
        <span className="flex items-center gap-1">
          <span className="size-2 rotate-45 bg-link" />{' '}
          {t('projects.milestoneTimeline.legend.onTrack')}
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2 rotate-45 bg-warning" />{' '}
          {t('projects.milestoneTimeline.legend.atRisk')}
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2 rotate-45 bg-danger" />{' '}
          {t('projects.milestoneTimeline.legend.late')}
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2 rotate-45 bg-success" />{' '}
          {t('projects.milestoneTimeline.legend.done')}
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2 rotate-45 bg-border-strong" />{' '}
          {t('projects.milestoneTimeline.legend.unknown')}
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2 rounded-full ring-2 ring-focus" />{' '}
          {t('projects.milestoneTimeline.legend.clientVisible')}
        </span>
        <span className="flex items-center gap-1">
          <Icon name="info" size={12} />{' '}
          {t('projects.milestoneTimeline.legend.dependsOn')}
        </span>
      </p>
    </section>
  )
}
