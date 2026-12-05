import { Progress as ProgressPrimitive } from '@base-ui/react/progress'
import { cn } from '#/lib/utils'

export type ProgressTone =
  'neutral' | 'accent' | 'success' | 'warning' | 'danger'

const FILL: Record<ProgressTone, string> = {
  neutral: 'bg-fg-muted',
  accent: 'bg-chart-1',
  success: 'bg-success',
  warning: 'bg-warning-text',
  danger: 'bg-danger-text',
}

const TRACK = {
  sm: 'h-1.5 rounded-full',
  md: 'h-2.5 rounded-sm',
} as const

export interface ProgressSegment {
  readonly value: number

  readonly className: string
}

type ProgressCommonProps = {
  readonly label: string
  readonly size?: keyof typeof TRACK
  readonly className?: string
}

type SingleValueProps = {
  readonly value: number | null

  readonly max?: number
  readonly tone?: ProgressTone

  readonly valueText?: string
  readonly segments?: never
}

type SegmentedProps = {
  readonly segments: readonly ProgressSegment[]
  readonly value?: never
  readonly max?: never
  readonly tone?: never
  readonly valueText?: never
}

export type ProgressProps = ProgressCommonProps &
  (SingleValueProps | SegmentedProps)

export function Progress(props: ProgressProps) {
  const { label, size = 'sm', className } = props
  const track = cn('w-full overflow-hidden bg-skeleton', TRACK[size])
  const max = Math.max(props.max ?? 100, 1)
  const valueText = props.segments ? undefined : props.valueText
  const renderValueText = valueText ? () => valueText : undefined

  if (props.segments) {
    return (
      <div
        role="img"
        aria-label={label}
        data-slot="progress"
        className={cn(track, 'flex', className)}
      >
        {props.segments.map((segment, index) => (
          <div
            key={index}
            data-slot="progress-segment"
            style={{ width: `${clampPercent(segment.value)}%` }}
            className={segment.className}
          />
        ))}
      </div>
    )
  }

  return (
    <ProgressPrimitive.Root
      value={drawable(props.value)}
      min={0}

      max={max}
      getAriaValueText={renderValueText}
      aria-label={label}
      data-slot="progress"
      className={cn(track, className)}
    >
      <ProgressPrimitive.Track className="h-full w-full">
        <ProgressPrimitive.Indicator
          data-slot="progress-indicator"
          className={cn('h-full', FILL[props.tone ?? 'neutral'])}
        />
      </ProgressPrimitive.Track>
    </ProgressPrimitive.Root>
  )
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value))
}

function drawable(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null
  const rounded = Number(value.toFixed(3))

  return Object.is(rounded, -0) ? 0 : rounded
}
