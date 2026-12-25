import { HelpText } from './help-text'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { cn } from '#/lib/utils'

export function EmptyState({
  icon,
  media,
  title,
  description,
  action,
  children,
  className,
}: {
  icon?: IconName

  media?: React.ReactNode
  title: React.ReactNode

  description?: React.ReactNode

  action?: React.ReactNode

  children?: React.ReactNode
  className?: string
}) {
  return (
    <div
      data-empty-state
      className={cn(
        'mx-auto flex max-w-[72ch] flex-col items-center gap-2 py-12 text-center',
        className,
      )}
    >
      {media ? (
        media
      ) : icon ? (
        <span className="text-fg-muted">
          <Icon name={icon} size={20} />
        </span>
      ) : null}
      <h2 className="text-section">{title}</h2>
      {description ? (
        <p className="m-0 text-body leading-5 text-fg-muted">
          <HelpText>{description}</HelpText>
        </p>
      ) : null}
      {action || children ? (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {action}
          {children}
        </div>
      ) : null}
    </div>
  )
}
