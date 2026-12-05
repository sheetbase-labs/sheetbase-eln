import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'

import { cn } from '#/lib/utils'
import { t } from '#/copy'

export type Crumb = {
  label: React.ReactNode

  link?: LinkProps

  mono?: boolean
}

function trailKeys(trail: readonly Crumb[]): string[] {
  const seen = new Map<string, number>()

  return trail.map((crumb) => {
    const base = crumb.link
      ? String(crumb.link.to)
      : JSON.stringify(crumb.label)

    const occurrence = seen.get(base) ?? 0

    seen.set(base, occurrence + 1)

    return `${base}#${occurrence}`
  })
}

export function Breadcrumb({
  trail,
  className,
}: {
  trail: readonly Crumb[]
  className?: string
}) {
  const keys = trailKeys(trail)

  return (
    <nav
      aria-label={t('settings.uiKit.breadcrumb.breadcrumbAria')}
      className={cn('min-w-0 text-[13px] leading-5 text-fg-muted', className)}
    >
      <ol className="m-0 flex list-none flex-wrap items-center gap-x-1.5 gap-y-0.5 p-0">
        {trail.map((crumb, index) => (
          <li
            key={keys[index]}
            className="flex min-w-0 items-center gap-1.5"
            aria-current={
              index === trail.length - 1 && !crumb.link ? 'page' : undefined
            }
          >
            {index > 0 ? (
              <span aria-hidden="true" className="text-fg-faint">
                ›
              </span>
            ) : null}
            {crumb.link ? (
              <Link
                {...crumb.link}
                className={cn('text-link', crumb.mono && 'mono')}

                activeOptions={{ exact: true }}
              >
                {crumb.label}
              </Link>
            ) : (
              <span className={cn('text-fg', crumb.mono && 'mono')}>
                {crumb.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}
