import { cn } from '#/lib/utils'

/**
 * A thin ring that turns around its parent, for "something is running behind
 * this control". The parent must be `relative`; the ring fills it.
 */
export function ProgressRing({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      data-slot="progress-ring"
      className={cn(
        'pointer-events-none absolute inset-0.5 size-[calc(100%-4px)] animate-spin text-chart-1 motion-reduce:animate-none',
        className,
      )}
    >
      <circle
        cx="12"
        cy="12"
        r="10.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeDasharray="22 44"
      />
    </svg>
  )
}
