import { formatDate } from '#/lib/format-date'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

const DAY = 24 * 60 * 60 * 1000

function daysUntil(due: string, today: string): number {
  return Math.round(
    (Date.parse(`${due.slice(0, 10)}T00:00:00Z`) -
      Date.parse(`${today.slice(0, 10)}T00:00:00Z`)) /
      DAY,
  )
}

export function DueChip({
  due,
  now,
  done = false,
  className,
}: {
  /** No date reads as a dash. */
  due: string | null | undefined
  now: Date

  done?: boolean
  className?: string
}) {
  if (!due) return <span className="text-fg-muted">—</span>

  const days = daysUntil(due, now.toISOString())
  const date = formatDate(due)

  // Only what is late, due today or due tomorrow is worth words; further out
  // the column reads as dates, the same as every other date in a list.
  if (done || days > 1) {
    return <span className={cn('text-fg-muted', className)}>{date}</span>
  }

  const label =
    days < 0
      ? t('common.due.late', { count: -days })
      : days === 0
        ? t('common.due.today')
        : days === 1
          ? t('common.due.tomorrow')
          : t('common.due.inDays', { count: days })

  return (
    <span
      title={date}
      data-due={days < 0 ? 'late' : 'soon'}
      className={cn(
        'inline-flex h-5 max-w-full items-center truncate rounded-[4px]',

        days < 0
          ? '-ml-1.5 bg-warning-wash px-1.5 text-label text-warning-text'
          : days <= 1
            ? '-ml-1.5 bg-surface-hover px-1.5 text-label text-fg'
            : 'text-fg-muted',
        className,
      )}
    >
      {label}
    </span>
  )
}
