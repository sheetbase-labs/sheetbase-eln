import { mapTimelineEvents } from '#/components/audit/record-history-events'
import { withoutTwins } from '#/components/audit/history-phrases'
import type { TimelineEventWire } from '#/lib/sign-002'
import { formatDate } from '#/lib/format-date'
import { t } from '#/copy'

export const RECENT_ACTIVITY_LIMIT = 5

function dayKey(iso: string): string {
  return iso.slice(0, 10)
}

export function activityDayLabel(iso: string, now = new Date()): string {
  const day = new Date(iso)

  const start = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

  const days = Math.round((start(now) - start(day)) / 86_400_000)

  if (days === 0) return t('notebook.recordPage.today')

  if (days === 1) return t('notebook.recordPage.yesterday')

  return formatDate(day, { year: day.getFullYear() !== now.getFullYear() })
}

export interface ActivityEntry {
  id: string

  at: string
  title: string
  target?: string
  actor?: string

  when: string
}

export interface ActivityDay {
  day: string
  label: string
  items: ActivityEntry[]
}

export function groupActivityByDay(
  entries: readonly ActivityEntry[],
  limit = RECENT_ACTIVITY_LIMIT,
): ActivityDay[] {
  const groups: ActivityDay[] = []

  for (const entry of entries.slice(0, limit)) {
    const key = dayKey(entry.at)
    const last = groups.at(-1)

    if (last?.day === key) last.items.push(entry)
    else
      groups.push({
        day: key,
        label: activityDayLabel(entry.at),
        items: [entry],
      })
  }

  return groups
}

export interface RecentActivity {
  groups: ActivityDay[]
  total: number
}

export function recentActivityGroups(
  events: readonly TimelineEventWire[],
  nameOf: (userId: string) => string | undefined,
  limit = RECENT_ACTIVITY_LIMIT,
): RecentActivity {
  const newest = withoutTwins(events).sort((a, b) => b.ts.localeCompare(a.ts))
  const mapped = mapTimelineEvents(newest, undefined, undefined, nameOf)

  const ts = new Map(
    newest.map((event) => [`${event.type}-${event.id}`, event.ts]),
  )

  const entries = mapped.map<ActivityEntry>((event) => ({
    id: event.id,
    at: ts.get(event.id) ?? '',
    title: event.title,
    target: event.target,
    actor: event.actor?.name,
    when: event.timestamp,
  }))

  return { groups: groupActivityByDay(entries, limit), total: mapped.length }
}

export interface ActivityRun {
  key: string

  /** Newest first, as in the day it came from. Always at least one. */
  entries: ActivityEntry[]
}

/**
 * Consecutive entries that say the same thing by the same person fold into
 * one run, so "Updated project" three times in a row reads as one line. Every
 * entry stays in `entries`, so the run can open to the full trail.
 */
export function mergeActivityRuns(
  items: readonly ActivityEntry[],
): ActivityRun[] {
  const runs: ActivityRun[] = []

  for (const entry of items) {
    const last = runs.at(-1)
    const head = last?.entries[0]

    if (
      last &&
      head &&
      head.title === entry.title &&
      head.target === entry.target &&
      head.actor === entry.actor
    )
      last.entries.push(entry)
    else runs.push({ key: entry.id, entries: [entry] })
  }

  return runs
}
