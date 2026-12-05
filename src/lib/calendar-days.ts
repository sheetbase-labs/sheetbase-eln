import { getDisplayTimeZone } from './display-time-zone'
import { dateTimeFormat } from '#/lib/intl-cache'

const DAY_MS = 86_400_000

const BARE_DATE = /^\d{4}-\d{2}-\d{2}$/

function bareCalendarDay(value: string): number | undefined {
  return BARE_DATE.test(value)
    ? Math.round(Date.parse(value) / DAY_MS)
    : undefined
}

export function calendarDay(value: string | Date): number | null {
  if (!(value instanceof Date)) {
    const bare = bareCalendarDay(value)

    if (bare !== undefined) return bare
  }

  const instant = value instanceof Date ? value.getTime() : Date.parse(value)

  if (Number.isNaN(instant)) return null

  const parts = dateTimeFormat('en-GB', {
    timeZone: getDisplayTimeZone(),
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(new Date(instant))

  const part = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value)

  return Math.round(
    Date.UTC(part('year'), part('month') - 1, part('day')) / DAY_MS,
  )
}

export function daysUntilDate(due: string | Date, now: Date): number | null {
  const dueDay = calendarDay(due)
  const today = calendarDay(now)

  if (dueDay === null || today === null) return null

  return dueDay - today
}
