import { cn } from '#/lib/utils'

const LEVEL = {
  /** A page or document section: "Milestones", "Key results". */
  section: 'text-section text-fg',
  /** A card, block, chart frame or panel group title. */
  group: 'text-heading text-fg',
  /** A small heading over a list or a group of fields. */
  small: 'text-label font-semibold text-fg',
} as const

export type SectionHeadingLevel = keyof typeof LEVEL

/**
 * Every heading inside a page that is not the page title. Pick the level by
 * what it names, never by the size you want; spacing goes on the parent.
 * Settings sections use `Section`, side panel groups `InspectorSection`.
 */
export function SectionHeading({
  as: Tag = 'h2',
  level = 'section',
  count,
  action,
  description,
  id,
  className,
  children,
}: {
  as?: 'h2' | 'h3' | 'h4'
  level?: SectionHeadingLevel
  count?: React.ReactNode
  action?: React.ReactNode
  description?: React.ReactNode
  id?: string
  className?: string
  children: React.ReactNode
}) {
  const heading = (
    <Tag
      id={id}
      data-section-heading={level}
      className={cn('m-0 min-w-0', LEVEL[level], !action && className)}
    >
      {children}
      {count != null ? (
        <span className="num ml-1.5 font-sans text-label font-normal text-fg-muted">
          {count}
        </span>
      ) : null}
    </Tag>
  )

  if (!action && !description) return heading

  return (
    <div className={cn('flex min-w-0 flex-col gap-0.5', className)}>
      <div className="flex min-w-0 items-center justify-between gap-2">
        {heading}
        {action ? (
          <div className="flex shrink-0 items-center gap-2">{action}</div>
        ) : null}
      </div>
      {description ? (
        <p className="m-0 text-caption text-fg-muted">{description}</p>
      ) : null}
    </div>
  )
}
