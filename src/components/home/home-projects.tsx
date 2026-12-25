import { Link } from '@tanstack/react-router'

import { experimentStatus } from '#/components/experiments/experiments-data'
import { EmptyState } from '#/components/ui/empty-state'
import { Row, RowList } from '#/components/ui/row'
import { SectionHeading } from '#/components/ui/section-heading'
import { Dot } from '#/components/ui/status'
import {
  dayInstant,
  homeDueText,
  homeIsoDay,
  timelineAt,
  timelineWeeks,
  timelineWindow,
} from '#/lib/home-plan'
import type {
  HomeExperiment,
  HomeMilestone,
  ProjectLane,
  TimelineWindow,
} from '#/lib/home-plan'
import { formatDay } from '#/lib/format-date'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

const RUNS_SHOWN = 5

/** Milestones closer together than this many percent leave no room for a name. */
const NAME_ROOM = 12

interface Timeline {
  window: TimelineWindow
  weeks: number[]
  today: string
  timeZone: string
  userId: string
}

export function HomeProjects({
  lanes,
  now,
  timeZone,
  userId,
}: {
  lanes: readonly ProjectLane[]
  now: Date
  timeZone: string
  userId: string
}) {
  const today = homeIsoDay(now, timeZone)
  const window = timelineWindow(today)

  const timeline: Timeline = {
    window,
    weeks: timelineWeeks(window),
    today,
    timeZone,
    userId,
  }

  if (lanes.length === 0)
    return (
      <EmptyState
        icon="calendar"
        title={t('projects.home.timeline.empty')}
        description={t('projects.home.timeline.emptyBody')}
      />
    )

  return (
    <div className="@container px-4 py-4 md:px-6">
      <div className="hidden overflow-hidden rounded-md border border-border @3xl:block">
        <TimelineScale timeline={timeline} />
        {lanes.map((lane) => (
          <TimelineLane key={lane.project.id} lane={lane} timeline={timeline} />
        ))}
      </div>
      <div className="flex flex-col gap-5 @3xl:hidden">
        {lanes.map((lane) => (
          <ProjectList key={lane.project.id} lane={lane} timeline={timeline} />
        ))}
      </div>
    </div>
  )
}

const LANE = 'grid grid-cols-[240px_minmax(0,1fr)]'

const todayAt = ({ window, today }: Timeline) =>
  `${timelineAt(window, dayInstant(today).getTime())}%`

function TimelineScale({ timeline }: { timeline: Timeline }) {
  return (
    <div className={cn(LANE, 'h-7 border-b border-border bg-surface-muted')}>
      <span />
      <div className="relative">
        {timeline.weeks.map((week) => (
          <span
            key={week}
            className="num absolute top-1.5 pl-1 text-caption text-fg-muted"
            style={{ left: `${timelineAt(timeline.window, week)}%` }}
          >
            {formatDay(new Date(week))}
          </span>
        ))}
        <span
          className="absolute top-1 -translate-x-1/2 rounded-sm bg-danger-text px-1.5 text-caption text-surface"
          style={{ left: todayAt(timeline) }}
        >
          {t('projects.home.sections.today')}
        </span>
      </div>
    </div>
  )
}

function laneSummary(lane: ProjectLane) {
  return [
    t('projects.home.timeline.open', { count: lane.running }),
    lane.inReview
      ? t('projects.home.timeline.inReview', { count: lane.inReview })
      : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

function MoreRuns({ lane, shown }: { lane: ProjectLane; shown: number }) {
  const more = lane.runs.length - shown

  if (more <= 0) return null

  return (
    <Link
      to="/projects/$projectId/experiments"
      params={{ projectId: lane.project.id }}
      className="text-caption"
    >
      {t('projects.home.timeline.more', { count: more })}
    </Link>
  )
}

function TimelineLane({
  lane,
  timeline,
}: {
  lane: ProjectLane
  timeline: Timeline
}) {
  const runs = lane.runs.slice(0, RUNS_SHOWN)

  return (
    <section
      aria-label={lane.project.title}
      className={cn(LANE, 'border-b border-border-subtle last:border-b-0')}
    >
      <div className="flex min-w-0 flex-col items-start px-3 py-2">
        <Link
          to="/projects/$projectId"
          params={{ projectId: lane.project.id }}
          className="line-clamp-2 font-medium text-fg hover:text-link"
        >
          {lane.project.title}
        </Link>
        <span className="text-label text-fg-muted">{laneSummary(lane)}</span>
        <MoreRuns lane={lane} shown={runs.length} />
      </div>
      <div className="relative overflow-hidden border-l border-border-subtle py-1.5">
        {timeline.weeks.map((week) => (
          <span
            key={week}
            aria-hidden
            className="absolute inset-y-0 w-px bg-border-subtle"
            style={{ left: `${timelineAt(timeline.window, week)}%` }}
          />
        ))}
        <span
          aria-hidden
          className="absolute inset-y-0 w-0.5 bg-danger-text"
          style={{ left: todayAt(timeline) }}
        />
        <TimelineMilestones milestones={lane.milestones} timeline={timeline} />
        {runs.map((run) => (
          <TimelineRun key={run.id} run={run} timeline={timeline} />
        ))}
      </div>
    </section>
  )
}

function Diamond({ done, late }: { done: boolean; late: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'size-2.5 shrink-0 rotate-45',
        done ? 'bg-success' : late ? 'bg-danger' : 'bg-link',
      )}
    />
  )
}

function TimelineMilestones({
  milestones,
  timeline,
}: {
  milestones: readonly HomeMilestone[]
  timeline: Timeline
}) {
  if (milestones.length === 0) return null

  // Close together, they take two lines so each name has room.
  const lines = milestones.length > 3 ? 2 : 1

  const at = (m: HomeMilestone) =>
    timelineAt(timeline.window, Date.parse(m.dueAt))

  return (
    <div className={cn('relative', lines === 2 ? 'h-[42px]' : 'h-6')}>
      {milestones.map((milestone, index) => {
        const next = milestones.at(index + lines)
        const left = at(milestone)
        const room = (next ? at(next) : 100) - left
        const day = homeIsoDay(new Date(milestone.dueAt), timeline.timeZone)
        const late = !milestone.done && day < timeline.today

        const name = `${milestone.title} · ${
          milestone.done
            ? t('projects.home.timeline.done')
            : homeDueText(day, timeline.today)
        }`

        return (
          <Link
            key={milestone.id}
            to="/projects/$projectId/milestones"
            params={{ projectId: milestone.projectId }}
            title={name}
            aria-label={name}
            className="absolute flex h-4 items-center gap-1.5 text-caption text-fg no-underline hover:text-link"
            style={{
              left: `max(calc(${left}% - 5px), 4px)`,
              maxWidth: `max(calc(${room}% - 8px), 12px)`,
              top: 4 + (index % lines) * 18,
            }}
          >
            <Diamond done={milestone.done} late={late} />
            {room > NAME_ROOM ? (
              <span className="truncate bg-surface">{milestone.title}</span>
            ) : null}
          </Link>
        )
      })}
    </div>
  )
}

function TimelineRun({
  run,
  timeline,
}: {
  run: HomeExperiment
  timeline: Timeline
}) {
  const plannedEnd = run.plannedEnd ?? timeline.today
  const left = timelineAt(timeline.window, Date.parse(run.createdAt))

  const right = timelineAt(timeline.window, dayInstant(plannedEnd).getTime())

  const late = plannedEnd < timeline.today

  return (
    <Link
      to="/records/$recordId"
      params={{ recordId: run.id }}
      className="group/run relative flex h-[26px] items-center text-caption text-fg no-underline hover:no-underline"
    >
      <span
        aria-hidden
        className={cn(
          'absolute h-[22px] rounded-sm border',
          late
            ? 'border-danger bg-danger-wash'
            : run.createdBy === timeline.userId
              ? 'border-border-strong bg-selection'
              : 'border-border bg-surface-muted',
        )}
        style={{ left: `${left}%`, width: `${Math.max(right - left, 1)}%` }}
      />
      <span
        className="absolute truncate pl-1.5 group-hover/run:text-link"
        style={{ left: `${Math.min(left, 70)}%`, right: 4 }}
      >
        <span className="mono text-fg-muted">{run.identifier}</span> {run.title}
        <span className={late ? 'text-danger-text' : 'text-fg-muted'}>
          {' · '}
          {homeDueText(plannedEnd, timeline.today)}
        </span>
      </span>
    </Link>
  )
}

const LIST_MILESTONES = 2
const LIST_RUNS = 3

function ProjectList({
  lane,
  timeline,
}: {
  lane: ProjectLane
  timeline: Timeline
}) {
  const open = lane.milestones.filter((milestone) => !milestone.done)
  const runs = lane.runs.slice(0, LIST_RUNS)

  return (
    <section aria-label={lane.project.title} className="flex flex-col gap-1">
      <SectionHeading description={laneSummary(lane)}>
        <Link
          to="/projects/$projectId"
          params={{ projectId: lane.project.id }}
          className="text-fg hover:text-link"
        >
          {lane.project.title}
        </Link>
      </SectionHeading>
      <RowList className="-mx-2">
        {open.slice(0, LIST_MILESTONES).map((milestone) => {
          const day = homeIsoDay(new Date(milestone.dueAt), timeline.timeZone)
          const late = day < timeline.today

          return (
            <Row
              key={milestone.id}
              to={`/projects/${milestone.projectId}/milestones`}
              leading={<Diamond done={false} late={late} />}
              title={milestone.title}
              meta={<Due day={day} today={timeline.today} />}
            />
          )
        })}
        {runs.map((run) => (
          <Row
            key={run.id}
            to={`/records/${run.id}`}
            leading={<Dot tone={experimentStatus(run.status).tone} />}
            title={`${run.identifier} ${run.title}`}
            meta={
              run.plannedEnd ? (
                <Due day={run.plannedEnd} today={timeline.today} />
              ) : null
            }
          />
        ))}
      </RowList>
      <MoreRuns lane={lane} shown={runs.length} />
    </section>
  )
}

function Due({ day, today }: { day: string; today: string }) {
  return (
    <span className={cn(day < today && 'text-danger-text')}>
      {homeDueText(day, today)}
    </span>
  )
}
