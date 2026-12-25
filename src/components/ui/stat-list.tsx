import { cn } from '#/lib/utils'

const COLUMNS = {
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
} as const

const TONE = {
  ok: 'text-success-text',
  warn: 'text-warning-text',
  bad: 'text-danger-text',
} as const

/**
 * Figures with their label above them, in a grid: QC numbers, run totals,
 * fit statistics. For labels beside values use `DescriptionList`.
 */
export function StatList({
  columns = 4,
  className,
  children,
}: {
  columns?: keyof typeof COLUMNS
  className?: string
  children: React.ReactNode
}) {
  return (
    <dl className={cn('m-0 grid gap-x-6 gap-y-3', COLUMNS[columns], className)}>
      {children}
    </dl>
  )
}

/** One figure in a `StatList`. `mono` sets the value in tabular figures. */
export function Stat({
  label,
  value,
  detail,
  tone,
  mono = false,
  size = 'body',
  className,
}: {
  label: React.ReactNode
  value: React.ReactNode
  detail?: React.ReactNode
  tone?: keyof typeof TONE
  mono?: boolean
  size?: 'body' | 'section' | 'title'
  className?: string
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-label text-fg-muted">{label}</dt>
      <dd
        className={cn(
          'm-0 tabular-nums',
          size === 'body'
            ? 'text-body'
            : size === 'section'
              ? 'text-section'
              : 'text-title',
          mono && 'font-mono',
          tone ? TONE[tone] : 'text-fg',
        )}
      >
        {value}
        {detail ? (
          <span className="block font-sans text-caption font-normal normal-nums text-fg-muted">
            {detail}
          </span>
        ) : null}
      </dd>
    </div>
  )
}
