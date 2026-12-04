import { formatInstant } from './display-time-zone'

const DAY = { year: 'numeric', month: 'numeric', day: 'numeric' } as const

function dayOf(date: Date): string {
  return formatInstant(date.toISOString(), DAY)
}

export function formatListDate(
  iso: string | null | undefined,
  now: Date,
): string {
  if (!iso) return '—'
  const at = new Date(iso)

  if (Number.isNaN(at.getTime())) return '—'

  if (dayOf(at) === dayOf(now))
    return formatInstant(iso, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })

  if (dayOf(at) === dayOf(new Date(now.getTime() - 24 * 60 * 60 * 1000)))
    return 'Yesterday'

  const sameYear =
    formatInstant(iso, { year: 'numeric' }) ===
    formatInstant(now.toISOString(), { year: 'numeric' })

  const parts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }

  if (!sameYear) parts.year = 'numeric'

  return formatInstant(iso, parts).replace('Sept', 'Sep')
}
