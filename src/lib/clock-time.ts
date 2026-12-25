import type { ClockFormat } from './display-clock'

/** Every half hour of a day, as stored: `00:00` to `23:30`. */
export const HALF_HOURS: readonly string[] = Array.from(
  { length: 48 },
  (_, index) =>
    `${String(Math.floor(index / 2)).padStart(2, '0')}:${index % 2 ? '30' : '00'}`,
)

/** `09:30` as this lab writes it: `09:30`, or `9:30 am` on a 12-hour clock. */
export function showClockTime(time: string, clock: ClockFormat): string {
  const match = /^(\d{2}):(\d{2})/.exec(time)

  if (!match) return ''

  if (clock === '24h') return `${match[1]}:${match[2]}`
  const hour = Number(match[1])

  return `${hour % 12 || 12}:${match[2]} ${hour < 12 ? 'am' : 'pm'}`
}

/**
 * Reads what a person types for a time: `9`, `930`, `9.30`, `09:30`, `9:30pm`.
 * Null when it is not a time of day.
 */
export function readClockTime(text: string): string | null {
  const match = /^(\d{1,2})(?:[:. ]?(\d{2}))?\s*(?:([ap])\.?(?:m\.?)?)?$/i.exec(
    text.trim(),
  )

  if (!match) return null
  const half = match[3]?.toLowerCase()
  let hour = Number(match[1])
  const minute = Number(match[2] || '0')

  if (minute > 59 || hour > 23) return null

  if (half) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (half === 'p' ? 12 : 0)
  }

  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

/** The half hour a time falls in, for finding it in a list of half hours. */
export function halfHourOf(time: string): string {
  return `${time.slice(0, 3)}${time.slice(3) < '30' ? '00' : '30'}`
}
