export const DESIGN_CLOCK = new Date('2026-09-25T09:40:00+01:00')

const DAY = 86_400_000

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

/** The database numbers reports by the year they are made in, which is the year the seed runs. */
export function seededReportId(number: number, now: Date = new Date()): string {
  return `RPT-${now.getUTCFullYear()}-${String(number).padStart(4, '0')}`
}

export function designShiftDays(clock: Date, now: Date = new Date()): number {
  const days = Math.floor((now.getTime() - clock.getTime()) / DAY)

  return Math.max(0, days)
}

function shiftOf(now: Date): number {
  return process.env.SHEETBASE_NOW ? 0 : designShiftDays(DESIGN_CLOCK, now)
}

const moved = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY)

/**
 * The clock sweep moves date columns up to today, but it can't see a date
 * written inside a sentence or a file name. Wrap such text in this: ISO dates
 * and "29 Sep" come out as the day the sweep will put beside them.
 */
export function asShown(text: string, now: Date = new Date()): string {
  const days = shiftOf(now)

  if (days === 0) return text

  return text
    .replace(/2026-\d{2}-\d{2}/g, (day) =>
      moved(day, days).toISOString().slice(0, 10),
    )
    .replace(
      new RegExp(`\\b(\\d{1,2}) (${MONTHS.join('|')})\\b`, 'g'),
      (_, day: string, month: string) => {
        const number = String(MONTHS.indexOf(month) + 1).padStart(2, '0')
        const date = moved(`2026-${number}-${day.padStart(2, '0')}`, days)

        return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`
      },
    )
}

/** The full name of the month a design day falls in once it is swept. */
export function monthShown(day: string, now: Date = new Date()): string {
  return moved(day, shiftOf(now)).toLocaleDateString('en-GB', {
    month: 'long',
    timeZone: 'UTC',
  })
}
