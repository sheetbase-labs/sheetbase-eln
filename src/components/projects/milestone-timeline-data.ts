import { t } from '#/copy'
import type { MilestoneRiskState, StudyTaskStatus } from '#/lib/planner'
import { formatDay, formatMonth } from '#/lib/format-date'

export type MilestoneScale = 'month' | 'week'

export const MILESTONE_SCALES: { value: MilestoneScale }[] = [
  { value: 'month' },
  { value: 'week' },
]

export interface PlanMilestone {
  id: string
  title: string
  dueAt: string | null
  status: StudyTaskStatus

  risk: MilestoneRiskState | 'unknown'
  clientVisible: boolean
  workstreamId: string | null
}

export interface PlanPhase {
  id: string
  name: string
}

export interface PlanDependency {
  id: string
  predecessorId: string
  successorId: string
}

const DAY = 24 * 60 * 60 * 1000

export function startOfWeek(time: number): number {
  const date = new Date(time)
  date.setHours(0, 0, 0, 0)
  const day = (date.getDay() + 6) % 7
  date.setDate(date.getDate() - day)

  return date.getTime()
}

export interface TimelineWindow {
  start: number
  end: number
}

export function timelineWindow(
  dates: number[],
  now: number,
  scale: MilestoneScale,
): TimelineWindow {
  const times = [...dates, now]
  const min = Math.min(...times)
  const max = Math.max(...times)

  if (scale === 'week') {
    const start = startOfWeek(min)

    return { start, end: startOfWeek(max) + 7 * DAY }
  }

  const start = new Date(min)
  start.setDate(1)
  start.setHours(0, 0, 0, 0)
  const end = new Date(max)
  end.setMonth(end.getMonth() + 1, 1)
  end.setHours(0, 0, 0, 0)

  return { start: start.getTime(), end: end.getTime() }
}

export interface TimelineTick {
  at: number
  label: string
}

export function timelineTicks(
  start: number,
  end: number,
  scale: MilestoneScale,
): TimelineTick[] {
  const ticks: TimelineTick[] = []
  const cursor = new Date(start)

  if (scale === 'week') {
    while (cursor.getTime() < end) {
      ticks.push({
        at: cursor.getTime(),
        label: formatDay(cursor),
      })
      cursor.setDate(cursor.getDate() + 7)
    }

    return ticks
  }

  cursor.setDate(1)

  while (cursor.getTime() < end) {
    ticks.push({
      at: cursor.getTime(),
      label: formatMonth(cursor),
    })
    cursor.setMonth(cursor.getMonth() + 1)
  }

  return ticks
}

export interface PhaseBand {
  id: string
  name: string
  milestones: PlanMilestone[]
  start: number
  end: number
}

export function phaseBands(
  milestones: PlanMilestone[],
  phases: PlanPhase[],
  /** The lane for milestones in no phase; a plan with no phases at all, such as a study's, names it. */
  unphasedName: string = t('projects.milestoneTimeline.unphased'),
): PhaseBand[] {
  const bands: PhaseBand[] = []
  const byPhase = new Map<string | null, PlanMilestone[]>()

  for (const milestone of milestones) {
    const bucket = byPhase.get(milestone.workstreamId)

    if (bucket) bucket.push(milestone)
    else byPhase.set(milestone.workstreamId, [milestone])
  }

  for (const phase of phases) {
    const inPhase = byPhase.get(phase.id)

    if (!inPhase?.length) continue
    bands.push({ id: phase.id, name: phase.name, ...span(inPhase) })
  }

  const unphased = byPhase.get(null)

  if (unphased?.length) {
    bands.push({
      id: 'unphased',
      name: unphasedName,
      ...span(unphased),
    })
  }

  return bands
}

interface PhaseSpan {
  milestones: PlanMilestone[]
  start: number
  end: number
}

function span(milestones: PlanMilestone[]): PhaseSpan {
  const dated = milestones.filter((m) => m.dueAt)
  const times = dated.map((m) => Date.parse(m.dueAt!))

  return {
    milestones,
    start: times.length ? Math.min(...times) : 0,
    end: times.length ? Math.max(...times) : 0,
  }
}

export const LABEL_ROW = 16
const LABEL_ROWS = 2

const LABEL_SPAN_PERCENT = 20

/** How wide a label may be: a little under its share, so neighbours never touch. */
export const LABEL_WIDTH = `${LABEL_SPAN_PERCENT - 1}%`

/** Where a label sits: on its marker, or just inside the edge it would cross. */
export function labelCentre(percent: number): number {
  const half = LABEL_SPAN_PERCENT / 2

  return Math.min(Math.max(percent, half), 100 - half)
}

/**
 * Gives each milestone label a row so labels never overprint. A label that has
 * no free row is left out: its marker still shows the title on hover and the
 * list below names every milestone.
 */
export function labelRows(
  positions: { id: string; percent: number }[],
): Map<string, number> {
  const rows = new Map<string, number>()
  const lastEnd: number[] = Array.from({ length: LABEL_ROWS }, () => -Infinity)

  for (const item of [...positions].sort((a, b) => a.percent - b.percent)) {
    const centre = labelCentre(item.percent)

    const row = lastEnd.findIndex(
      (end) => centre - LABEL_SPAN_PERCENT / 2 >= end,
    )

    if (row === -1) continue
    rows.set(item.id, row)
    lastEnd[row] = centre + LABEL_SPAN_PERCENT / 2
  }

  return rows
}
