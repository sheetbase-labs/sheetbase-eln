import { addDays } from './calendar'
import type { CalendarBooking, CalendarInstrument } from './calendar'
import type { DataClient } from './data-client'
import { homeMaterialExpiryLabel } from './home-data'
import { datasetPath, datasetValuePath, reagentPath } from './navigation'
import { statusCategory } from './record-workflows'
import { customStatusCategory } from './workflow-words'
import type { WorkItem } from './work-items/data'
import { dateTimeFormat } from '#/lib/intl-cache'
import { formatDay, formatTime } from '#/lib/format-date'
import { t } from '#/copy'

const DAY_MS = 86_400_000

/** How many days the day planner shows, today included. */
export const HOME_PLAN_DAYS = 14

export function homeIsoDay(date: Date, timeZone: string): string {
  const parts = dateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)

  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? ''

  return `${part('year')}-${part('month')}-${part('day')}`
}

/** Midday, so a day written on its own lands on that day in every zone shown. */
export function dayInstant(day: string): Date {
  return new Date(`${day}T12:00:00.000Z`)
}

export function shiftDay(day: string, by: number): string {
  return addDays(dayInstant(day), by).toISOString().slice(0, 10)
}

export function daysBetween(from: string, to: string): number {
  return Math.round(
    (dayInstant(to).getTime() - dayInstant(from).getTime()) / DAY_MS,
  )
}

export function homeDueText(day: string, today: string): string {
  const ahead = daysBetween(today, day)

  if (ahead < 0) return t('projects.home.due.late', { count: -ahead })

  if (ahead === 0) return t('projects.home.due.today')

  if (ahead === 1) return t('projects.home.due.tomorrow')

  return t('projects.home.due.on', { date: formatDay(dayInstant(day)) })
}

export interface HomeExperiment {
  id: string
  identifier: string
  title: string
  status: string
  projectId: string | null
  plannedEnd: string | null
  createdAt: string
  createdBy: string
}

const categoryOf = (experiment: Pick<HomeExperiment, 'status'>) =>
  customStatusCategory(experiment.status, 'experiment') ??
  statusCategory('experiment', experiment.status)

const inReview = (experiment: Pick<HomeExperiment, 'status'>) =>
  categoryOf(experiment) === 'in_review'

const isOpen = (experiment: Pick<HomeExperiment, 'status'>) =>
  !['done', 'cancelled'].includes(categoryOf(experiment) ?? 'active')

export async function fetchHomeExperiments(
  client: DataClient,
  workspaceId: string,
): Promise<HomeExperiment[]> {
  const rows = await client.list<{
    id: string
    identifier: string
    title: string
    status: string
    project_id: string | null
    planned_end: string | null
    created_at: string
    created_by_user_id: string
  }>(
    'records',
    `?workspace_id=eq.${encodeURIComponent(workspaceId)}` +
      '&kind=eq.experiment&archived_at=is.null&deleted_at=is.null' +
      '&status=not.in.(approved,completed,signed,cancelled,rejected)' +
      '&select=id,identifier,title,status,project_id,planned_end,created_at,created_by_user_id' +
      '&order=planned_end.asc.nullslast,id.asc&limit=1000',
  )

  return rows
    .map((row) => ({
      id: row.id,
      identifier: row.identifier,
      title: row.title,
      status: row.status,
      projectId: row.project_id,
      plannedEnd: row.planned_end,
      createdAt: row.created_at,
      createdBy: row.created_by_user_id,
    }))
    .filter(isOpen)
}

export interface HomeMilestone {
  id: string
  title: string
  projectId: string
  done: boolean
  dueAt: string
}

export async function fetchHomeMilestones(
  client: DataClient,
  since: string,
): Promise<HomeMilestone[]> {
  const rows = await client.list<{
    id: string
    title: string
    project_id: string
    status: string
    due_at: string
  }>(
    'study_tasks',
    '?task_type=eq.milestone&project_id=not.is.null&due_at=not.is.null' +
      `&status=neq.cancelled&or=(status.neq.completed,due_at.gte.${encodeURIComponent(since)})` +
      '&select=id,title,project_id,status,due_at&order=due_at.asc,id.asc&limit=500',
  )

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    projectId: row.project_id,
    done: row.status === 'completed',
    dueAt: row.due_at,
  }))
}

export interface HomeProject {
  id: string
  title: string
}

export function fetchHomeProjects(
  client: DataClient,
  workspaceId: string,
): Promise<HomeProject[]> {
  return client.list<HomeProject>(
    'projects',
    `?workspace_id=eq.${encodeURIComponent(workspaceId)}&archived_at=is.null&select=id,title&order=title.asc`,
  )
}

/** The bookings a person takes part in, whoever made them. */
export async function fetchMyBookingIds(
  client: DataClient,
  userId: string,
  bookingIds: readonly string[],
): Promise<string[]> {
  if (bookingIds.length === 0) return []

  const rows = await client.list<{ booking_id: string }>(
    'calendar_booking_participants',
    `?user_id=eq.${encodeURIComponent(userId)}&booking_id=in.(${bookingIds.map(encodeURIComponent).join(',')})&select=booking_id`,
  )

  return rows.map((row) => row.booking_id)
}

export interface HomeReview {
  id: string
  revisionId: string
  identifier: string
  title: string
  submittedByName: string | null
  dueAt: string | null
}

export interface HomeDatasetIssue {
  id: string
  identifier: string
  rowId: string | null
  fieldId: string | null
  label: string
  detail: string
}

export type HomeMaterial = Pick<
  WorkItem,
  'recordId' | 'identifier' | 'title' | 'dueAt' | 'reason'
>

export interface HomeWork {
  reviews: readonly HomeReview[]
  datasetIssues: readonly HomeDatasetIssue[]
  materials: readonly HomeMaterial[]
  experiments: readonly HomeExperiment[]
  milestones: readonly HomeMilestone[]
  projects: readonly HomeProject[]
  userId: string
  now: Date
  timeZone: string
}

export type HomeTaskKind =
  'review' | 'dataset' | 'material' | 'experiment' | 'milestone'

export interface HomeTask {
  key: string
  kind: HomeTaskKind
  identifier: string | null
  title: string
  meta: string
  to: string
  /** The day it is due, or null when nobody set one. */
  day: string | null
  late: boolean
  /** The status of an experiment, for its dot. */
  status?: string
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const joined = (...parts: (string | null | undefined)[]) =>
  parts.filter(Boolean).join(' · ')

/** Everything that wants something from this person, in one shape for each view. */
export function homeTasks(work: HomeWork): HomeTask[] {
  const { now, timeZone } = work
  const today = homeIsoDay(now, timeZone)
  const dayOf = (instant: string) => homeIsoDay(new Date(instant), timeZone)

  const projectTitles = new Map(
    work.projects.map((project) => [project.id, project.title]),
  )

  return [
    ...work.reviews.map((review): HomeTask => {
      const day = review.dueAt ? dayOf(review.dueAt) : null

      return {
        key: `review:${review.id}`,
        kind: 'review',
        identifier: review.identifier,
        title: review.title,
        meta: joined(review.submittedByName, day && homeDueText(day, today)),
        to: `/review/${encodeURIComponent(review.revisionId)}`,
        day,
        late: day !== null && day < today,
      }
    }),
    ...work.datasetIssues.map((issue): HomeTask => ({
      key: `dataset:${issue.id}`,
      kind: 'dataset',
      identifier: issue.identifier,
      title: issue.label,
      meta: issue.detail,
      to:
        issue.rowId && issue.fieldId
          ? datasetValuePath(issue.id, issue.rowId, issue.fieldId)
          : datasetPath(issue.id),
      day: null,
      late: false,
    })),
    ...work.materials.map((material): HomeTask => {
      const day = material.dueAt ? dayOf(material.dueAt) : null

      return {
        key: `material:${material.recordId ?? material.identifier ?? material.title}`,
        kind: 'material',
        identifier: material.identifier,
        title: material.title,
        meta: sentence(homeMaterialExpiryLabel(material, now, timeZone)),
        to: material.recordId ? reagentPath(material.recordId) : '/materials',
        day,
        late: day !== null && day < today,
      }
    }),
    ...work.milestones
      .filter((milestone) => !milestone.done)
      .map((milestone): HomeTask => {
        const day = dayOf(milestone.dueAt)

        return {
          key: `milestone:${milestone.id}`,
          kind: 'milestone',
          identifier: null,
          title: milestone.title,
          meta: joined(
            homeDueText(day, today),
            projectTitles.get(milestone.projectId),
          ),
          to: `/projects/${milestone.projectId}/milestones`,
          day,
          late: day < today,
        }
      }),
    ...work.experiments.flatMap((experiment): HomeTask[] => {
      if (
        experiment.createdBy !== work.userId ||
        !experiment.plannedEnd ||
        inReview(experiment) ||
        // Archived projects are not listed, and their work is on hold.
        (experiment.projectId !== null &&
          !projectTitles.has(experiment.projectId))
      )
        return []

      return [
        {
          key: `experiment:${experiment.id}`,
          kind: 'experiment',
          identifier: experiment.identifier,
          title: experiment.title,
          meta: joined(
            homeDueText(experiment.plannedEnd, today),
            experiment.projectId && projectTitles.get(experiment.projectId),
          ),
          to: `/records/${experiment.id}`,
          day: experiment.plannedEnd,
          late: experiment.plannedEnd < today,
          status: experiment.status,
        },
      ]
    }),
  ]
}

/** What to do on a day. Today also carries what is late and what has no date. */
export function tasksOn(
  tasks: readonly HomeTask[],
  day: string,
  today: string,
): HomeTask[] {
  return tasks.filter((task) =>
    day === today ? task.day === null || task.day <= today : task.day === day,
  )
}

export function minuteOfDay(instant: Date, timeZone: string): number {
  const parts = dateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant)

  const part = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0)

  return part('hour') * 60 + part('minute')
}

export interface PlacedBooking {
  booking: CalendarBooking
  /** Minutes into the day, cut to the day being shown. */
  from: number
  to: number
  lane: number
  lanes: number
}

/** Lays a day's bookings side by side where they overlap, full width where they don't. */
export function placeBookings(
  bookings: readonly CalendarBooking[],
  day: string,
  timeZone: string,
): PlacedBooking[] {
  const timed = bookings
    .filter((booking) => !booking.allDay)
    .flatMap((booking) => {
      const start = new Date(booking.startsAt)
      const end = new Date(booking.endsAt)
      const startDay = homeIsoDay(start, timeZone)
      const endDay = homeIsoDay(end, timeZone)
      const from = startDay < day ? 0 : minuteOfDay(start, timeZone)
      const to = endDay > day ? 24 * 60 : minuteOfDay(end, timeZone)

      return startDay <= day && endDay >= day && to > from
        ? [{ booking, from, to }]
        : []
    })
    .sort((a, b) => a.from - b.from || b.to - a.to)

  const placed: PlacedBooking[] = []
  let cluster: Omit<PlacedBooking, 'lanes'>[] = []
  let laneEnds: number[] = []

  const close = () => {
    placed.push(...cluster.map((item) => ({ ...item, lanes: laneEnds.length })))
    cluster = []
    laneEnds = []
  }

  for (const item of timed) {
    if (laneEnds.length > 0 && laneEnds.every((end) => end <= item.from))
      close()

    const free = laneEnds.findIndex((end) => end <= item.from)
    const lane = free === -1 ? laneEnds.length : free

    laneEnds[lane] = item.to
    cluster.push({ ...item, lane })
  }

  close()

  return placed
}

export function bookingsOn(
  bookings: readonly CalendarBooking[],
  day: string,
  timeZone: string,
): CalendarBooking[] {
  return bookings.filter((booking) => {
    // A booking that ends at midnight belongs to the day before.
    const last = new Date(Date.parse(booking.endsAt) - 1)

    return (
      homeIsoDay(new Date(booking.startsAt), timeZone) <= day &&
      homeIsoDay(last, timeZone) >= day
    )
  })
}

/** The timeline runs from two weeks back to five weeks ahead. */
const TIMELINE_BACK = 14
const TIMELINE_AHEAD = 35

export interface TimelineWindow {
  start: number
  end: number
}

export function timelineWindow(today: string): TimelineWindow {
  return {
    start: dayInstant(shiftDay(today, -TIMELINE_BACK)).getTime(),
    end: dayInstant(shiftDay(today, TIMELINE_AHEAD)).getTime(),
  }
}

/** Where an instant falls across the timeline, from 0 to 100. */
export function timelineAt(window: TimelineWindow, time: number): number {
  const share = (time - window.start) / (window.end - window.start)

  return Math.min(100, Math.max(0, share * 100))
}

export function timelineWeeks(window: TimelineWindow): number[] {
  const toMonday = (8 - new Date(window.start).getUTCDay()) % 7
  const weeks: number[] = []

  for (
    let week = window.start + toMonday * DAY_MS;
    week < window.end - 2 * DAY_MS;
    week += 7 * DAY_MS
  )
    weeks.push(week)

  return weeks
}

export interface ProjectLane {
  project: HomeProject
  /** Dated, unfinished experiments, soonest first. */
  runs: HomeExperiment[]
  running: number
  inReview: number
  milestones: HomeMilestone[]
}

/** One lane per project with dated work, the person's own projects first. */
export function projectLanes(
  work: Pick<
    HomeWork,
    'experiments' | 'milestones' | 'projects' | 'userId' | 'now' | 'timeZone'
  >,
): ProjectLane[] {
  const window = timelineWindow(homeIsoDay(work.now, work.timeZone))

  const mine = (lane: ProjectLane) =>
    lane.runs.filter((run) => run.createdBy === work.userId).length

  return work.projects
    .map((project): ProjectLane => {
      const own = work.experiments.filter(
        (experiment) => experiment.projectId === project.id,
      )

      const running = own.filter((experiment) => !inReview(experiment))

      return {
        project,
        runs: running
          .filter((experiment) => experiment.plannedEnd !== null)
          .sort((a, b) =>
            (a.plannedEnd ?? '').localeCompare(b.plannedEnd ?? ''),
          ),
        running: running.length,
        inReview: own.length - running.length,
        milestones: work.milestones.filter((milestone) => {
          const due = Date.parse(milestone.dueAt)

          return (
            milestone.projectId === project.id &&
            due < window.end &&
            (due > window.start || !milestone.done)
          )
        }),
      }
    })
    .filter((lane) => lane.runs.length > 0 || lane.milestones.length > 0)
    .sort(
      (a, b) =>
        mine(b) - mine(a) ||
        b.milestones.length - a.milestones.length ||
        b.runs.length - a.runs.length ||
        a.project.title.localeCompare(b.project.title),
    )
}

export interface FreeInstrument {
  id: string
  displayId: string | null
  name: string

  label: string
}

export function freeInstruments(
  instruments: readonly CalendarInstrument[],
  bookings: readonly CalendarBooking[],
  now: Date,
  timeZone: string,
  limit = 4,
): FreeInstrument[] {
  const nowMs = now.getTime()
  const today = homeIsoDay(now, timeZone)

  const active = bookings.filter(
    (booking) =>
      booking.status !== 'cancelled' &&
      booking.cancelledAt === null &&
      Date.parse(booking.endsAt) > nowMs,
  )

  const free: FreeInstrument[] = []

  for (const instrument of instruments) {
    if (instrument.retiredAt !== null || instrument.outOfService) continue

    const own = active
      .filter((booking) => booking.resourceId === instrument.id)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))

    const next = own.at(0)

    if (next && Date.parse(next.startsAt) <= nowMs) continue

    free.push({
      id: instrument.id,
      displayId: instrument.displayId,
      name: instrument.name,
      label:
        next && homeIsoDay(new Date(next.startsAt), timeZone) === today
          ? t('projects.home.free.until', {
              time: formatTime(next.startsAt, { timeZone }),
            })
          : t('projects.home.free.allDay'),
    })

    if (free.length === limit) break
  }

  return free
}
