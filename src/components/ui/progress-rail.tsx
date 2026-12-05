import { cn } from '#/lib/utils'

export interface RailSegment {
  key: string
  state: 'done' | 'now' | 'todo'

  title?: string
}

export function ProgressRail({
  segments,
  className,
}: {
  segments: readonly RailSegment[]
  className?: string
}) {
  if (segments.length < 2) return null

  return (
    <div
      aria-hidden
      className={cn('flex gap-1', className)}
      data-testid="step-rail"
    >
      {segments.map((segment) => (
        <span
          key={segment.key}
          title={segment.title}
          data-state={segment.state}
          className={cn(
            'h-1 min-w-0 flex-1 rounded-[1px] transition-colors duration-300 ease-out',
            segment.state === 'done'
              ? 'bg-success'
              : segment.state === 'now'
                ? 'bg-link'
                : 'bg-border',
          )}
        />
      ))}
    </div>
  )
}
