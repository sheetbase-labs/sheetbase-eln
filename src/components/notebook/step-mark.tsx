import { Icon } from '#/components/icons'
import { cn } from '#/lib/utils'

/** A step's round mark: its number, or a white tick on green once done. */
export function StepMark({
  number,
  done,
  current = false,
  label,
}: {
  number: React.ReactNode
  done: boolean
  current?: boolean

  /** Said by a screen reader. Leave out where a button around it says it. */
  label?: string
}) {
  return (
    <span
      {...(label ? { role: 'img', 'aria-label': label } : null)}
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-full border text-caption font-semibold tabular-nums',
        done
          ? 'border-success bg-success text-success-foreground'
          : current
            ? 'border-fg text-fg'
            : 'border-border-strong bg-surface text-fg-muted',
      )}
    >
      {done ? <Icon name="check" size={14} strokeWidth={3} /> : number}
    </span>
  )
}
