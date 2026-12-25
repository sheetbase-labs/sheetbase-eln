import { cn } from '#/lib/utils'

const ring = 'border-[1.6px] border-current bg-transparent'

const half =
  'border-[1.6px] border-current bg-[conic-gradient(currentColor_0_50%,transparent_0)]'

const threeQuarters =
  'border-[1.6px] border-current bg-[conic-gradient(currentColor_0_75%,transparent_0)]'

const solid = 'border-[1.6px] border-current bg-current'

const tones = {
  draft: `text-neutral-dot ${ring}`,
  progress: `text-link ${half}`,
  review: `text-review ${threeQuarters}`,
  warn: `text-warning ${ring} border-dashed`,
  ok: `text-success ${solid}`,
  bad: `text-danger ${solid}`,
  stored: `text-fg-muted ${solid}`,
  none: `text-neutral-dot ${ring} border-dotted`,
  // Kind markers (inbox rows, analysis), not states: they sit outside the ladder.
  analysis: `text-analysis ${solid}`,
  lab: `text-lab ${solid}`,
} as const

/**
 * The one meaning of each dot. Every kind maps its own states onto these
 * tones, and Help draws this same list, so a dot never changes meaning
 * between pages.
 */
export const STATUS_LADDER: readonly {
  tone: Tone
  name: string
  meaning: string
}[] = [
  { tone: 'draft', name: 'Not started', meaning: 'Draft, planned, queued' },
  { tone: 'progress', name: 'Active', meaning: 'Being worked on or running' },
  { tone: 'review', name: 'Waiting', meaning: 'Waiting on someone else' },
  { tone: 'warn', name: 'Needs attention', meaning: 'On hold, returned, due' },
  { tone: 'ok', name: 'Done', meaning: 'Approved, complete, healthy' },
  { tone: 'bad', name: 'Problem', meaning: 'Failed, rejected, overdue' },
  { tone: 'stored', name: 'Ended', meaning: 'Closed, archived, at rest' },
  { tone: 'none', name: 'No state', meaning: 'Nothing to report' },
]

export type Tone = keyof typeof tones

export function Dot({ tone, className }: { tone: Tone; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block size-[10px] shrink-0 rounded-full',
        tones[tone],
        className,
      )}
    />
  )
}

export function Status({
  tone,
  children,
  className,
  ...props
}: React.ComponentProps<'span'> & {
  tone: Tone
  children: React.ReactNode
}) {
  return (
    <span
      {...props}
      data-slot="status"
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap',
        className,
      )}
    >
      <Dot tone={tone} />
      {children}
    </span>
  )
}

const GLYPH_COLOUR: Record<Tone, string> = {
  draft: 'var(--color-neutral-dot)',
  progress: 'var(--color-link)',
  review: 'var(--color-review)',
  warn: 'var(--color-warning)',
  ok: 'var(--color-success)',
  bad: 'var(--color-danger)',
  stored: 'var(--color-fg-muted)',
  none: 'var(--color-neutral-dot)',
  analysis: 'var(--color-analysis)',
  lab: 'var(--color-lab)',
}

/** The same dot as `Dot`, drawn inside an SVG diagram. */
export function DotGlyph({
  tone,
  cx,
  cy,
  r = 5,
}: {
  tone: Tone
  cx: number
  cy: number
  r?: number
}) {
  const colour = GLYPH_COLOUR[tone]
  const inner = r - 0.8

  const fill =
    tone === 'ok' ||
    tone === 'bad' ||
    tone === 'stored' ||
    tone === 'analysis' ||
    tone === 'lab'
      ? colour
      : tone === 'progress' || tone === 'review'
        ? 'pie'
        : 'none'

  const sweep = tone === 'review' ? 0.75 : 0.5

  const angle = sweep * Math.PI * 2
  const x = cx + inner * Math.sin(angle)
  const y = cy - inner * Math.cos(angle)
  const large = sweep > 0.5 ? 1 : 0

  return (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r={inner}
        fill={fill === 'pie' ? 'none' : fill}
        stroke={colour}
        strokeWidth="1.6"
        strokeDasharray={
          tone === 'warn' ? '2.2 1.6' : tone === 'none' ? '0.6 1.8' : undefined
        }
      />
      {fill === 'pie' ? (
        <path
          d={`M${cx} ${cy} L${cx} ${cy - inner} A${inner} ${inner} 0 ${large} 1 ${x} ${y} Z`}
          fill={colour}
        />
      ) : null}
    </g>
  )
}
