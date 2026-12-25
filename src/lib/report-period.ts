import { dateTimeFormat } from './intl-cache'

export type ReportPeriod =
  | 'this_month'
  | 'last_month'
  | 'last_7_days'
  | 'last_30_days'
  | 'previous_week'
  | 'previous_month'
  | 'custom'

export const SCHEDULED_PERIODS = [
  'previous_week',
  'previous_month',
  'last_7_days',
  'last_30_days',
] as const

export type ScheduledPeriod = (typeof SCHEDULED_PERIODS)[number]

export interface DateRange {
  from: Date
  to: Date
}

interface LocalDay {
  year: number
  month: number
  day: number
}

function localDay(instant: Date, timeZone: string): LocalDay {
  const parts = dateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant)

  const pick = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0)

  return { year: pick('year'), month: pick('month'), day: pick('day') }
}

function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = dateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant)

  const pick = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0)

  const asUtc = Date.UTC(
    pick('year'),
    pick('month') - 1,
    pick('day'),
    pick('hour'),
    pick('minute'),
    pick('second'),
  )

  return asUtc - Math.floor(instant.getTime() / 1000) * 1000
}

export function startOfDay(day: LocalDay, timeZone: string): Date {
  const guess = Date.UTC(day.year, day.month - 1, day.day)
  const first = guess - zoneOffsetMs(new Date(guess), timeZone)

  return new Date(guess - zoneOffsetMs(new Date(first), timeZone))
}

function addDays(day: LocalDay, days: number): LocalDay {
  const moved = new Date(Date.UTC(day.year, day.month - 1, day.day + days))

  return {
    year: moved.getUTCFullYear(),
    month: moved.getUTCMonth() + 1,
    day: moved.getUTCDate(),
  }
}

function weekdayIndex(day: LocalDay): number {
  const dow = new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay()

  return (dow + 6) % 7
}

export function resolvePeriod(
  period: Exclude<ReportPeriod, 'custom'>,
  now: Date,
  timeZone: string,
): DateRange {
  const today = localDay(now, timeZone)
  const tomorrow = startOfDay(addDays(today, 1), timeZone)

  switch (period) {
    case 'this_month':
      return {
        from: startOfDay({ ...today, day: 1 }, timeZone),
        to: tomorrow,
      }
    case 'last_month':
    case 'previous_month': {
      const first = { year: today.year, month: today.month, day: 1 }

      const prev =
        today.month === 1
          ? { year: today.year - 1, month: 12, day: 1 }
          : { year: today.year, month: today.month - 1, day: 1 }

      return {
        from: startOfDay(prev, timeZone),
        to: startOfDay(first, timeZone),
      }
    }

    case 'last_7_days':
      return {
        from: startOfDay(addDays(today, -7), timeZone),
        to: startOfDay(today, timeZone),
      }
    case 'last_30_days':
      return {
        from: startOfDay(addDays(today, -30), timeZone),
        to: startOfDay(today, timeZone),
      }
    case 'previous_week': {
      const monday = addDays(today, -weekdayIndex(today))

      return {
        from: startOfDay(addDays(monday, -7), timeZone),
        to: startOfDay(monday, timeZone),
      }
    }
  }
}

/** The whole month that holds an instant, as local days. */
export function monthDays(instant: Date, timeZone: string) {
  const { year, month } = localDay(instant, timeZone)
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const prefix = `${year}-${String(month).padStart(2, '0')}`

  return { from: `${prefix}-01`, to: `${prefix}-${last}` }
}

export interface PeriodStart {
  period: ReportPeriod
  from?: string
  to?: string
}

/** Where a usage report opens: the latest month with something in it. */
export function latestMonthWithUse(
  latest: Date | null,
  now: Date,
  timeZone: string,
): PeriodStart {
  if (!latest) return { period: 'last_month' }

  if (latest >= resolvePeriod('this_month', now, timeZone).from)
    return { period: 'this_month' }

  if (latest >= resolvePeriod('last_month', now, timeZone).from)
    return { period: 'last_month' }

  return { period: 'custom', ...monthDays(latest, timeZone) }
}

export function dayStart(value: string, timeZone: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)

  if (!match) return null

  return startOfDay(
    { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) },
    timeZone,
  )
}

export function dayEnd(value: string, timeZone: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)

  if (!match) return null

  return startOfDay(
    addDays(
      {
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3]),
      },
      1,
    ),
    timeZone,
  )
}

export function isoDay(instant: Date, timeZone: string): string {
  const d = localDay(instant, timeZone)

  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`
}

export function monthKey(instant: Date | string, timeZone: string): string {
  const d = localDay(new Date(instant.valueOf()), timeZone)

  return `${d.year}-${String(d.month).padStart(2, '0')}`
}

export function weekdaysIn(range: DateRange, timeZone: string): number {
  let day = localDay(range.from, timeZone)
  const last = localDay(new Date(range.to.getTime() - 1), timeZone)
  const end = Date.UTC(last.year, last.month - 1, last.day)
  let count = 0

  for (let guard = 0; guard < 4000; guard++) {
    if (Date.UTC(day.year, day.month - 1, day.day) > end) break

    if (weekdayIndex(day) < 5) count += 1
    day = addDays(day, 1)
  }

  return count
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency,
    }).format(amount)
  } catch {
    return `${amount.toFixed(2)} ${currency}`
  }
}

export type MoneyTotals = Record<string, number>

export function addMoney(
  totals: MoneyTotals,
  amount: number,
  currency: string,
): void {
  totals[currency] = Math.round(((totals[currency] ?? 0) + amount) * 100) / 100
}

export function formatTotals(totals: MoneyTotals): string {
  return Object.keys(totals)
    .sort()
    .map((currency) => formatMoney(totals[currency] ?? 0, currency))
    .join(' · ')
}

export function formatHours(hours: number): string {
  return hours.toLocaleString('en-GB', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  })
}

export function formatShare(share: number): string {
  return `${Math.round(share * 100)}%`
}

export function formatRange(range: DateRange, timeZone: string): string {
  const day = (instant: Date) =>
    dateTimeFormat('en-GB', {
      timeZone,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
      .format(instant)
      .replace('Sept', 'Sep')

  const last = new Date(range.to.getTime() - 1)
  const from = day(range.from)
  const to = day(last)

  return from === to ? from : `${from} to ${to}`
}

export function formatMonthKey(key: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(key)

  if (!match) return key

  return dateTimeFormat('en-GB', {
    timeZone: 'UTC',
    month: 'short',
    year: 'numeric',
  })
    .format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)))
    .replace('Sept', 'Sep')
}
