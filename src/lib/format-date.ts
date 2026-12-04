import { t } from '#/copy'
import { now as appNow } from './clock'
import { formatInstant } from './display-time-zone'

type DateInput = string | number | Date | null | undefined

export interface DateOptions {
  time?: boolean

  year?: boolean

  weekday?: boolean

  timeZone?: string

  zone?: boolean
}

function toIso(value: string | number | Date): string {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Milliseconds are the number alternative of the declared union.
  if (typeof value === 'number') value = new Date(value)

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- The declared parameter union is exactly string | Date; typeof takes the string alternative so a Date keeps its own toISOString instant.
  if (typeof value === 'string')
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00Z` : value

  return Number.isNaN(value.getTime()) ? '' : value.toISOString()
}

export function formatDate(
  value: DateInput,
  options: DateOptions = {},
): string {
  if (value === null || value === undefined || value === '') return '—'
  const iso = toIso(value)

  if (!iso) return '—'
  const { time = false, year = true, weekday = false, timeZone, zone } = options

  const format: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
  }

  if (year) format.year = 'numeric'

  if (weekday) format.weekday = 'short'

  if (time) {
    format.hour = '2-digit'
    format.minute = '2-digit'
  }

  if (timeZone) format.timeZone = timeZone

  return formatInstant(iso, { ...format, zone }).replace('Sept', 'Sep')
}

export function formatDay(
  value: DateInput,
  options: Omit<DateOptions, 'year'> = {},
): string {
  return formatDate(value, { ...options, year: false })
}

export function formatMonth(
  value: DateInput,
  options: { year?: boolean; timeZone?: string } = {},
): string {
  if (value === null || value === undefined || value === '') return '—'
  const iso = toIso(value)

  if (!iso) return '—'

  const format: Intl.DateTimeFormatOptions = { month: 'short' }

  if (options.year) format.year = 'numeric'

  if (options.timeZone) format.timeZone = options.timeZone

  return formatInstant(iso, format).replace('Sept', 'Sep')
}

export function formatTime(
  value: DateInput,
  options: { seconds?: boolean; timeZone?: string; zone?: boolean } = {},
): string {
  if (value === null || value === undefined || value === '') return '—'
  const iso = toIso(value)

  if (!iso) return '—'

  const format: Intl.DateTimeFormatOptions = {
    hour: '2-digit',
    minute: '2-digit',
  }

  if (options.seconds) format.second = '2-digit'

  if (options.timeZone) format.timeZone = options.timeZone

  return formatInstant(iso, { ...format, zone: options.zone })
}

export function formatRange(
  start: DateInput,
  end: DateInput,
  options: { time?: boolean; timesOnly?: boolean; timeZone?: string } = {},
): string {
  if (!start) return '—'

  if (!end) return formatDate(start, { time: options.time, year: false })
  const { timeZone } = options

  if (options.timesOnly)
    return `${formatTime(start, { timeZone })}–${formatTime(end, { timeZone })}`

  const startDay = formatDay(start, { timeZone })
  const endDay = formatDay(end, { timeZone })

  if (options.time) {
    return startDay === endDay
      ? `${startDay}, ${formatTime(start, { timeZone })}–${formatTime(end, { timeZone })}`
      : `${startDay}, ${formatTime(start, { timeZone })} – ${endDay}, ${formatTime(end, { timeZone })}`
  }

  return startDay === endDay ? startDay : `${startDay} – ${endDay}`
}

export function formatAgo(
  value: DateInput,
  now: Date | number = appNow(),
): string {
  if (value === null || value === undefined || value === '') return '—'
  const iso = toIso(value)
  const then = Date.parse(iso)

  if (Number.isNaN(then)) return '—'
  const nowMs = now instanceof Date ? now.getTime() : now
  const diff = Math.round((nowMs - then) / 1000)
  const future = diff < 0
  const seconds = Math.abs(diff)

  if (seconds < 60)
    return future ? t('common.when.anyMoment') : t('common.when.justNow')
  const minutes = Math.round(seconds / 60)
  const hours = Math.round(minutes / 60)
  const days = Math.round(hours / 24)
  const weeks = Math.round(days / 7)

  let amount: string

  if (minutes < 60) amount = t('common.when.minutes', { count: minutes })
  else if (hours < 24) amount = t('common.when.hours', { count: hours })
  else if (days < 7) amount = t('common.when.days', { count: days })
  else if (weeks < 5) amount = t('common.when.weeks', { count: weeks })
  else return formatDate(iso)

  return future
    ? t('common.when.in', { amount })
    : t('common.when.ago', { amount })
}

export function formatLongDay(
  value: DateInput,
  options: { timeZone?: string } = {},
): string {
  if (value === null || value === undefined || value === '') return '—'
  const iso = toIso(value)

  if (!iso) return '—'

  const format: Intl.DateTimeFormatOptions = {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }

  if (options.timeZone) format.timeZone = options.timeZone

  return formatInstant(iso, format)
}

export function formatWeekday(
  value: DateInput,
  options: { long?: boolean; day?: boolean; timeZone?: string } = {},
): string {
  if (value === null || value === undefined || value === '') return '—'
  const iso = toIso(value)

  if (!iso) return '—'

  const format: Intl.DateTimeFormatOptions = {
    weekday: options.long ? 'long' : 'short',
  }

  if (options.day) format.day = 'numeric'

  if (options.timeZone) format.timeZone = options.timeZone

  return formatInstant(iso, format)
}
